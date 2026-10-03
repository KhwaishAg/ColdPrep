import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * The ColdPrep mark.
 *
 * Three ascending bars with the tallest one open at the top — a pipeline that
 * has not finished yet. It is drawn rather than imported so it inherits
 * `currentColor` and needs no asset, and it stays legible at 16px where a more
 * detailed mark would turn to mud.
 *
 * UI 7 asks for a small, minimal logo. Deliberately not a sparkle, a brain or a
 * rocket: UI 1 is explicit that this is not an AI chatbot.
 */
export function ColdPrepMark({ className }: { className?: string }): React.ReactElement {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden
      className={cn('size-5', className)}
      strokeLinecap="round"
    >
      {/* Two completed stages, filled. */}
      <rect x="2.5" y="12" width="3.5" height="5.5" rx="1.25" fill="currentColor" />
      <rect x="8.25" y="8" width="3.5" height="9.5" rx="1.25" fill="currentColor" />
      {/* The stage still in progress, left open. */}
      <path
        d="M14 17.5v-13"
        stroke="currentColor"
        strokeWidth="3.5"
        strokeLinecap="round"
        opacity="0.35"
      />
      <path d="M14 17.5v-5.5" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
    </svg>
  );
}

/** The brand row at the top of the sidebar (UI 7). */
export function BrandRow({ className }: { className?: string }): React.ReactElement {
  return (
    <div className={cn('flex h-bar items-center gap-2 px-4', className)}>
      <ColdPrepMark className="size-[18px] text-primary" />
      <span className="text-[13px] font-semibold tracking-tight text-text">ColdPrep</span>
    </div>
  );
}
