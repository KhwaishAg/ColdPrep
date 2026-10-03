import type { Metadata } from 'next';
import { PendingScreen } from '@/components/layout/page-header';

export const metadata: Metadata = { title: 'Applications' };

export default function Page() {
  return (
    <PendingScreen
      title="Applications"
      subtitle="Every application you have, on-campus and off, in one list."
      step="1.3"
      covers="The full CRM table plus application detail with an event-backed timeline (SRS 3.6, NFR-015)."
    />
  );
}
