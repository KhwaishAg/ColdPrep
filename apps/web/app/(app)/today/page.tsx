import type { Metadata } from 'next';
import { PendingScreen } from '@/components/layout/page-header';

export const metadata: Metadata = { title: 'Today' };

export default function Page() {
  return (
    <PendingScreen
      title="Today"
      subtitle="Everything due today, grouped by how much it actually matters."
      step="2.3"
      covers="It will group tasks into Must Do, Should Do and If I Have Time, with overdue work pulled to the top (FR-052)."
    />
  );
}
