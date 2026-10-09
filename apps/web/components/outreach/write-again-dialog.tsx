'use client';

import * as React from 'react';
import { FormDialog } from '@/components/shared/form-dialog';
import { GuidanceField } from './guidance-field';
import { forgetForm, loadForm, saveForm } from './unsaved';

/**
 * Asking for a new version (FR-025). The student can say what to change: it is a note for
 * the writer, not a chat. The new version sits beside the old one, which is kept.
 *
 * A note that was typed and not sent is kept in the browser, so closing the dialog or moving to
 * another page does not cost it, and it is there when the dialog opens again.
 */
export function WriteAgainDialog({
  open,
  onOpenChange,
  initialNote,
  memoryKey,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The note this draft was last written with, so it can be kept, changed or cleared. */
  initialNote: string;
  /** Where an unsent note is kept between visits. */
  memoryKey: string;
  onSubmit: (note: string) => void;
}): React.ReactElement {
  const [note, setNote] = React.useState(initialNote);

  // Start from a note that was typed and not sent, or else from the current one.
  const [wasOpen, setWasOpen] = React.useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setNote(loadForm<string>(memoryKey) ?? initialNote);
  }

  function change(value: string): void {
    setNote(value);
    if (value === initialNote) forgetForm(memoryKey);
    else saveForm<string>(memoryKey, value);
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Write a new version"
      description="AI writes it again from your profile, following your note. This version is kept, so you can bring it back."
      submitLabel="Write it again"
      onSubmit={(e) => {
        e.preventDefault();
        forgetForm(memoryKey);
        onOpenChange(false);
        onSubmit(note.trim());
      }}
    >
      <GuidanceField id="write-again-note" value={note} onChange={change} />
    </FormDialog>
  );
}
