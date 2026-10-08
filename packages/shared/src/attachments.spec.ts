import { describe, expect, it } from 'vitest';
import {
  ATTACH_MAX_FILES,
  ATTACH_MAX_TOTAL_BYTES,
  attachmentFileName,
  attachmentProblem,
  attachmentSendProblem,
  attachmentSignature,
  detectAttachmentKind,
  formatBytes,
} from './attachments';

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(8),
]);
const docx = Buffer.concat([
  Buffer.from([0x50, 0x4b, 3, 4]),
  Buffer.from('....word/document.xml....'),
]);

describe('what a file is', () => {
  it('is decided by its leading bytes', () => {
    expect(detectAttachmentKind(Buffer.from('%PDF-1.7 ...'))).toBe('pdf');
    expect(detectAttachmentKind(png)).toBe('png');
    expect(detectAttachmentKind(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0]))).toBe('jpeg');
    expect(detectAttachmentKind(docx)).toBe('docx');
  });

  it('refuses programs, text, scripts and archives that are not Word documents', () => {
    expect(detectAttachmentKind(Buffer.from('MZ\x90\x00'))).toBeNull();
    expect(detectAttachmentKind(Buffer.from('#!/bin/sh\nrm -rf /'))).toBeNull();
    expect(detectAttachmentKind(Buffer.from('<html><script>'))).toBeNull();
    expect(
      detectAttachmentKind(Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.alloc(40)])),
    ).toBeNull();
    expect(detectAttachmentKind(Buffer.alloc(0))).toBeNull();
  });
});

describe('the name a file goes out under', () => {
  it('drops any folder, and ends as the content really is', () => {
    expect(attachmentFileName('../../etc/Asha Resume.exe', 'pdf')).toBe('Asha Resume.pdf');
    expect(attachmentFileName(['C:', 'Users', 'asha', 'cert.docx'].join('\\'), 'png')).toBe(
      'cert.png',
    );
    expect(attachmentFileName('photo', 'jpeg')).toBe('photo.jpg');
  });

  it('removes characters that do not belong in a header', () => {
    expect(attachmentFileName('a"b\r\nc<d>:e|f?g*.pdf', 'pdf')).toBe('abcdefg.pdf');
    expect(attachmentFileName('   .pdf', 'pdf')).toBe('attachment.pdf');
  });
});

describe('what may be added', () => {
  const one = { fileName: 'a.pdf', sizeBytes: 1000 };

  it('allows up to three files and no repeats', () => {
    expect(attachmentProblem([], one)).toBeNull();
    const three = ['a.pdf', 'b.pdf', 'c.pdf'].map((fileName) => ({ fileName, sizeBytes: 1 }));
    expect(attachmentProblem(three, { fileName: 'd.pdf', sizeBytes: 1 })).toMatch(
      new RegExp(`up to ${ATTACH_MAX_FILES} files`),
    );
    expect(attachmentProblem([one], { fileName: 'A.PDF', sizeBytes: 1 })).toMatch(
      /already attached/,
    );
  });

  it('allows ten megabytes in total, and says what it would come to', () => {
    const big = { fileName: 'big.pdf', sizeBytes: 6 * 1024 * 1024 };
    expect(attachmentProblem([big], { fileName: 'ok.pdf', sizeBytes: 4 * 1024 * 1024 })).toBeNull();
    expect(attachmentProblem([big], { fileName: 'no.pdf', sizeBytes: 5 * 1024 * 1024 })).toMatch(
      /10\.0 MB in total.*11\.0 MB/,
    );
    expect(ATTACH_MAX_TOTAL_BYTES).toBe(10 * 1024 * 1024);
  });
});

describe('what a provider will take', () => {
  it('Outlook takes three megabytes from ColdPrep, Gmail the full ten', () => {
    const files = [{ sizeBytes: 4 * 1024 * 1024 }];
    expect(attachmentSendProblem(files, 'GOOGLE')).toBeNull();
    expect(attachmentSendProblem(files, 'MICROSOFT')).toMatch(/Outlook takes 3\.0 MB.*use Gmail/);
    expect(attachmentSendProblem([{ sizeBytes: 1000 }], 'MICROSOFT')).toBeNull();
  });
});

describe('what a confirmation is tied to', () => {
  it('changes when a file is added, removed, swapped or resized, and not with order', () => {
    const a = { id: 'a', fileName: 'a.pdf', sizeBytes: 10 };
    const b = { id: 'b', fileName: 'b.pdf', sizeBytes: 20 };
    const base = attachmentSignature([a, b]);
    expect(attachmentSignature([b, a])).toBe(base);
    expect(attachmentSignature([a])).not.toBe(base);
    expect(attachmentSignature([a, { ...b, id: 'c' }])).not.toBe(base);
    expect(attachmentSignature([a, { ...b, sizeBytes: 21 }])).not.toBe(base);
    expect(attachmentSignature([])).toBe('');
  });

  it('formats sizes plainly', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(5.5 * 1024 * 1024)).toBe('5.5 MB');
  });
});
