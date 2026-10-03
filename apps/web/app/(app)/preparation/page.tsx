import type { Metadata } from 'next';
import { PendingScreen } from '@/components/layout/page-header';

export const metadata: Metadata = { title: 'Preparation Hub' };

export default function Page() {
  return (
    <PendingScreen
      title="Preparation Hub"
      subtitle="What you are preparing, and how far along each topic is."
      step="5.1"
      covers="Plans per company or interview, topic progress driven by real study time, and upcoming interviews by priority (FR-060, FR-061)."
    />
  );
}
