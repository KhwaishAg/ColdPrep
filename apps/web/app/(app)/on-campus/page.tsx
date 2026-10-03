import type { Metadata } from 'next';
import { PendingScreen } from '@/components/layout/page-header';

export const metadata: Metadata = { title: 'On-Campus' };

export default function Page() {
  return (
    <PendingScreen
      title="On-Campus"
      subtitle="Campus drives, eligibility and where you stand in each process."
      step="2.1"
      covers="Drive tracking, eligibility rules that name the rule you failed, and per-stage outcomes (FR-010 to FR-015)."
    />
  );
}
