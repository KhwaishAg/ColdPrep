import type { Metadata } from 'next';
import { PendingScreen } from '@/components/layout/page-header';

export const metadata: Metadata = { title: 'Weekly Board' };

export default function Page() {
  return (
    <PendingScreen
      title="Weekly Board"
      subtitle="Your week as a board you can drag through."
      step="2.3"
      covers="Backlog, This Week, Today, In Progress and Done, with configurable columns and persisted ordering (FR-050, FR-053)."
    />
  );
}
