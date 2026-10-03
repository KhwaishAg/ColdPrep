import type { Metadata } from 'next';
import { PendingScreen } from '@/components/layout/page-header';

export const metadata: Metadata = { title: 'Integrations' };

export default function Page() {
  return (
    <PendingScreen
      title="Integrations"
      subtitle="Connect the mailbox and calendar you already use."
      step="2.2"
      covers="Gmail, Outlook, Google Calendar and Microsoft Calendar, with tokens encrypted at rest and one-click disconnect (FR-030, FR-044, NFR-006)."
    />
  );
}
