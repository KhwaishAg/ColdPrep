import type { Metadata } from 'next';
import { PendingScreen } from '@/components/layout/page-header';

export const metadata: Metadata = { title: 'Off-Campus' };

export default function Page() {
  return (
    <PendingScreen
      title="Off-Campus"
      subtitle="Companies you are reaching out to, and how each conversation is going."
      step="1.3"
      covers="A pipeline board, companies, contacts and outreach, with drag-and-drop between stages (UI 17, UI 18)."
    />
  );
}
