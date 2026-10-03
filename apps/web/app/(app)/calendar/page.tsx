import type { Metadata } from 'next';
import { PendingScreen } from '@/components/layout/page-header';

export const metadata: Metadata = { title: 'Calendar' };

export default function Page() {
  return (
    <PendingScreen
      title="Calendar"
      subtitle="Talks, assessments, interviews and deadlines in one place."
      step="2.2"
      covers="Month, week and agenda views, with Google and Microsoft calendar sync (FR-044, FR-045)."
    />
  );
}
