'use client';

import * as React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

/**
 * An accessible modal for add/edit forms (SRS §6.1: "accessible modal/drawer").
 *
 * Radix supplies the focus trap, Escape, focus restore and `aria-modal`, which
 * is what UI §46 asks of dialogs. Overlays sit on the top elevation rung.
 */
export function FormDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  onSubmit,
  submitLabel = 'Save',
  pending = false,
  error,
  wide = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  submitLabel?: string;
  pending?: boolean;
  error?: string | null;
  wide?: boolean;
}): React.ReactElement {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content
          className={cn(
            'fixed top-1/2 left-1/2 z-50 max-h-[90vh] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2',
            'overflow-y-auto rounded-card border border-border bg-surface-overlay shadow-overlay',
            'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95',
            wide ? 'max-w-xl' : 'max-w-md',
          )}
        >
          <form onSubmit={onSubmit}>
            <div className="flex items-start gap-3 border-b border-border px-5 py-4">
              <div className="flex-1">
                <Dialog.Title className="text-[15px] font-semibold text-text">{title}</Dialog.Title>
                {description ? (
                  <Dialog.Description className="mt-0.5 text-xs text-text-secondary">
                    {description}
                  </Dialog.Description>
                ) : (
                  <Dialog.Description className="sr-only">{title}</Dialog.Description>
                )}
              </div>
              <Dialog.Close
                aria-label="Close"
                className="transition-ui flex size-7 items-center justify-center rounded-control text-text-muted hover:bg-surface-hover hover:text-text"
              >
                <X className="size-4" aria-hidden />
              </Dialog.Close>
            </div>

            <div className="flex flex-col gap-4 px-5 py-4">
              {error ? (
                <p
                  role="alert"
                  className="rounded-control border border-tone-danger/25 bg-tone-danger-surface px-3 py-2 text-xs text-tone-danger"
                >
                  {error}
                </p>
              ) : null}
              {children}
            </div>

            <div className="flex justify-end gap-2 border-t border-border px-5 py-3">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" disabled={pending}>
                {pending ? 'Saving...' : submitLabel}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** A labelled control with an error slot, wired for screen readers. */
export function FormField({
  label,
  htmlFor,
  error,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  hint?: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-[13px] font-medium text-text">
        {label}
      </label>
      {children}
      {error ? (
        <p className="text-xs text-tone-danger" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-text-muted">{hint}</p>
      ) : null}
    </div>
  );
}
