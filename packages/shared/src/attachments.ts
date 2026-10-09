/**
 * What can go with an email (FR-024, FR-027, SRS 7, SRS 8).
 *
 * Pure rules, shared by the screen, the API and the worker, so the three agree on what
 * is allowed and the confirmation the student gave covers exactly what is sent.
 */

export const ATTACH_MAX_FILES = 3;
export const ATTACH_MAX_TOTAL_BYTES = 10 * 1024 * 1024;
/**
 * Microsoft accepts an attachment in the same call as the message only up to a few MB;
 * more needs a chunked upload that ColdPrep does not do yet. Gmail takes the larger total.
 */
export const ATTACH_MAX_TOTAL_BYTES_OUTLOOK = 3 * 1024 * 1024;

export type AttachmentKind = 'pdf' | 'docx' | 'png' | 'jpeg';

export const ATTACHMENT_KINDS: Record<
  AttachmentKind,
  { mimeType: string; extension: string; label: string }
> = {
  pdf: { mimeType: 'application/pdf', extension: 'pdf', label: 'PDF' },
  docx: {
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    extension: 'docx',
    label: 'Word document',
  },
  png: { mimeType: 'image/png', extension: 'png', label: 'PNG image' },
  jpeg: { mimeType: 'image/jpeg', extension: 'jpg', label: 'JPEG image' },
};

export const ATTACHMENT_TYPES_SENTENCE = 'PDF, Word (.docx), PNG or JPEG';

const PDF = Buffer.from('%PDF-');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff]);
const ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

/**
 * What the file is, by its own leading bytes. The name and the type the browser declared
 * are not trusted, so a renamed program is refused. A zip counts only when it is a Word
 * document, so an archive of anything else cannot be sent as one.
 */
export function detectAttachmentKind(buffer: Buffer): AttachmentKind | null {
  if (buffer.subarray(0, PDF.length).equals(PDF)) return 'pdf';
  if (buffer.subarray(0, PNG.length).equals(PNG)) return 'png';
  if (buffer.subarray(0, JPEG.length).equals(JPEG)) return 'jpeg';
  if (buffer.subarray(0, ZIP.length).equals(ZIP) && buffer.includes('word/document.xml')) {
    return 'docx';
  }
  return null;
}

/**
 * A name that is safe in a header and honest about the content: no folders, no control
 * characters, and an ending that matches what the file really is.
 */
export function attachmentFileName(original: string, kind: AttachmentKind): string {
  const last = original.split(/[\\/]/).pop() ?? '';
  const base = [...last]
    .filter((c) => c.charCodeAt(0) > 31 && c.charCodeAt(0) !== 127 && !'"<>:|?*'.includes(c))
    .join('')
    .trim();
  const stem = base.replace(/\.[^.]*$/, '').trim() || 'attachment';
  const { extension } = ATTACHMENT_KINDS[kind];
  return `${stem.slice(0, 100)}.${extension}`;
}

export interface AttachmentSummary {
  id: string;
  fileName: string;
  sizeBytes: number;
}

/** What is wrong with adding this file to those already there, in a sentence, or null. */
export function attachmentProblem(
  existing: readonly Pick<AttachmentSummary, 'fileName' | 'sizeBytes'>[],
  adding: { fileName: string; sizeBytes: number },
): string | null {
  if (existing.length >= ATTACH_MAX_FILES) {
    return `You can attach up to ${ATTACH_MAX_FILES} files. Remove one to add another.`;
  }
  if (existing.some((a) => a.fileName.toLowerCase() === adding.fileName.toLowerCase())) {
    return `${adding.fileName} is already attached.`;
  }
  const total = existing.reduce((sum, a) => sum + a.sizeBytes, 0) + adding.sizeBytes;
  if (total > ATTACH_MAX_TOTAL_BYTES) {
    return `Attachments can be ${formatBytes(ATTACH_MAX_TOTAL_BYTES)} in total. With this one they would be ${formatBytes(total)}.`;
  }
  return null;
}

/** Why the files already attached cannot be sent from this provider, or null. */
export function attachmentSendProblem(
  attachments: readonly Pick<AttachmentSummary, 'sizeBytes'>[],
  provider: 'GOOGLE' | 'MICROSOFT' | string,
): string | null {
  const total = attachments.reduce((sum, a) => sum + a.sizeBytes, 0);
  if (provider === 'MICROSOFT' && total > ATTACH_MAX_TOTAL_BYTES_OUTLOOK) {
    return `Outlook takes ${formatBytes(ATTACH_MAX_TOTAL_BYTES_OUTLOOK)} of attachments from ColdPrep and these are ${formatBytes(total)}. Remove one, or use Gmail.`;
  }
  return null;
}

/** A stable description of what is attached, so a confirmation can be tied to it. */
export function attachmentSignature(
  attachments: readonly (Pick<AttachmentSummary, 'id' | 'fileName' | 'sizeBytes'> & {
    storageKey?: string;
  })[],
): string {
  return [...attachments]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((a) => `${a.id}:${a.sizeBytes}:${a.fileName}`)
    .join('|');
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// ---- what is inside a file (SRS 7, SRS 8.1: malicious file uploads) -----------------------------------

/**
 * Whether a file of a known kind carries something active, which a recruiter's mail system will
 * quarantine and which has no place in a resume or an attachment: a PDF that runs scripts, opens
 * programs or hides other files in itself, or a Word document with macros or ActiveX controls.
 * The file's leading bytes already say what it is; this looks inside. It is a check for what an
 * honest file never needs, not a scanner, and a scanner (`scan.ts`) still runs where one is
 * installed. Returns the sentence to show, or null.
 */
export function fileRisk(buffer: Buffer, kind: AttachmentKind): string | null {
  if (kind === 'pdf') {
    // Names in a PDF are written `/Name`, followed by a delimiter or a space.
    const text = buffer.toString('latin1');
    if (/\/(JavaScript|JS|Launch|EmbeddedFile|RichMedia|SubmitForm)(?![A-Za-z0-9])/.test(text)) {
      return 'That PDF contains scripts or embedded files. Export it again as a plain PDF from your editor.';
    }
  }
  if (kind === 'docx') {
    if (buffer.includes('vbaProject.bin') || buffer.includes('word/activeX/')) {
      return 'That Word document contains macros or controls. Save a copy without them, or export it as a PDF.';
    }
  }
  return null;
}
