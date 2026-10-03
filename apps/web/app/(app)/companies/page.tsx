import type { Metadata } from 'next';
import { PendingScreen } from '@/components/layout/page-header';

export const metadata: Metadata = { title: 'Companies' };

export default function Page() {
  return (
    <PendingScreen
      title="Companies"
      subtitle="Companies you are tracking, with research and how well you fit."
      step="1.3"
      covers="Company records and detail pages; sourced research arrives in 3.1 and fit analysis in 3.2."
    />
  );
}
