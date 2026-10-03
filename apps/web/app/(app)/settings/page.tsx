import type { Metadata } from 'next';
import { PendingScreen } from '@/components/layout/page-header';

export const metadata: Metadata = { title: 'Settings' };

export default function Page() {
  return (
    <PendingScreen
      title="Settings"
      subtitle="Your profile, connected accounts and how ColdPrep behaves."
      step="1.1"
      covers="Profile and Privacy work from 1.1; email, calendar, notifications and AI preferences fill in through 2.2, 4.1 and 6.1 (UI 30)."
    />
  );
}
