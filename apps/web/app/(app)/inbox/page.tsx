import type { Metadata } from 'next';
import { InboxPage } from '@/components/inbox/inbox-page';

export const metadata: Metadata = { title: 'Placement Inbox' };

export default function Page() {
  return <InboxPage />;
}
