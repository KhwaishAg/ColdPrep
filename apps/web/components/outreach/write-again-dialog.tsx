'use client';

import * as React from 'react';
import { FormDialog } from '@/components/shared/form-dialog';
import { GuidanceField } from './guidance-field';

/**
 * Asking for a new version (FR-025). The student can say what to change: it is a note for
 * the writer, not a chat. The new version sits beside the old one, which is kept.
 */
export function WriteAgainDialog({
  open,
  onOpenChange,
  initialNote,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The note this draft was last written with, so it can be kept, changed or cleared. */
  initialNote: string;
  onSubmit: (note: string) => void;
}): React.ReactElement {
  const [note, setNote] = React.useState(initialNote);

  // Start from the current note each time it opens.
  const [wasOpen, setWasOpen] = React.useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setNote(initialNote);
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
        onOpenChange(false);
        onSubmit(note.trim());
      }}
    >
      <GuidanceField id="write-again-note" value={note} onChange={setNote} />
    </FormDialog>
  );
}
