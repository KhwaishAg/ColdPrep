import type { Metadata } from 'next';
import { PendingScreen } from '@/components/layout/page-header';

export const metadata: Metadata = { title: 'Placement Memory' };

export default function Page() {
  return (
    <PendingScreen
      title="Placement Memory"
      subtitle="What was asked, what went wrong, and what you learned."
      step="5.2"
      covers="Questions, lessons and weaknesses recorded per round, aggregated into patterns across the season (FR-062, FR-063)."
    />
  );
}
