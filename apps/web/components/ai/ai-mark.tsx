import * as React from 'react';
import { Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * UI 39: AI gets a *very* restrained visual identity — a subtle purple accent
 * and a tiny sparkle, and that is all.
 *
 * The constraint is the design. UI 1 is explicit that AI is a capability inside
 * ColdPrep, not the identity of the product, and UI 2 rules out "AI-looking
 * purple gradients everywhere". So there are exactly two AI affordances in the
 * whole app: this mark, and the tinted surface below it. Nothing glows, nothing
 * animates, and no screen says "AI-powered".
 *
 * It still has to be unmissable where it matters: NFR-016 and SRS 11 require
 * generated content to be distinguishable from what the student wrote.
 */
export function AiMark({
  label = 'AI suggestion',
  size = 'sm',
  className,
}: {
  label?: string;
  size?: 'xs' | 'sm';
  className?: string;
}): React.ReactElement {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 font-medium text-tone-ai',
        size === 'xs' ? 'text-[10px]' : 'text-[11px]',
        className,
      )}
    >
      <Sparkles className={size === 'xs' ? 'size-2.5' : 'size-3'} aria-hidden />
      {label}
    </span>
  );
}

/**
 * The container for generated content: `#F5F3FF` in light mode, `#1E1833` in
 * dark, both straight from UI 39.
 *
 * The header row is not optional. Content sitting on a tinted background is a
 * visual hint; a labelled header is the actual statement that a model wrote
 * this, which is what SRS 11 asks the UI to make clear.
 */
export function AiSurface({
  label = 'AI suggestion',
  /** UI 39: what produced it, for the audit trail the student can see. */
  meta,
  action,
  className,
  children,
}: {
  label?: string;
  meta?: string;
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div
      className={cn(
        'overflow-hidden rounded-card bg-ai-surface',
        // A hairline rather than a glowing border (UI 2).
        'ring-1 ring-tone-ai/15 ring-inset',
        className,
      )}
    >
      <div className="flex min-h-9 items-center gap-2 border-b border-tone-ai/10 px-3">
        <AiMark label={label} />
        {meta ? <span className="text-[11px] text-text-muted">{meta}</span> : null}
        {action ? <div className="ml-auto flex items-center gap-1">{action}</div> : null}
      </div>
      <div className="px-3 py-2.5">{children}</div>
    </div>
  );
}

/**
 * NFR-016: a classification or score is a suggestion until the student
 * confirms it. This is the standard pair of controls for that, so every
 * confirmation in the product reads the same way.
 */
export function AiSuggestionActions({
  onConfirm,
  onIgnore,
  confirmLabel = 'Confirm',
  ignoreLabel = 'Ignore',
}: {
  onConfirm?: () => void;
  onIgnore?: () => void;
  confirmLabel?: string;
  ignoreLabel?: string;
}): React.ReactElement {
  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={onIgnore}
        className="transition-ui rounded-chip px-2 py-1 text-[11px] font-medium text-text-secondary hover:text-text"
      >
        {ignoreLabel}
      </button>
      <button
        type="button"
        onClick={onConfirm}
        className="transition-ui rounded-chip bg-tone-ai/10 px-2 py-1 text-[11px] font-semibold text-tone-ai hover:bg-tone-ai/15"
      >
        {confirmLabel}
      </button>
    </div>
  );
}
