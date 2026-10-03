import type { Metadata } from 'next';
import { PendingScreen } from '@/components/layout/page-header';

export const metadata: Metadata = { title: 'Placement Analytics' };

export default function Page() {
  return (
    <PendingScreen
      title="Placement Analytics"
      subtitle="Where your applications actually go, and what the numbers say."
      step="2.4"
      covers="Conversion rates, activity trends and observations computed from your own data — never generic statements (FR-070 to FR-074)."
    />
  );
}
