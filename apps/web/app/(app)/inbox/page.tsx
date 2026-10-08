import * as React from 'react';
import type { Metadata } from 'next';
import { InboxPage } from '@/components/inbox/inbox-page';
import { SkeletonRows } from '@/components/shared/skeleton';

export const metadata: Metadata = { title: 'Placement Inbox' };

/** The inbox opens on the tab its link names (`?tab=followups`), which is read in the browser. */
export default function Page() {
  return (
    <React.Suspense fallback={<SkeletonRows rows={4} />}>
      <InboxPage />
    </React.Suspense>
  );
}
