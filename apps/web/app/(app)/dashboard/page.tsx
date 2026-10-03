import type { Metadata } from 'next';
import * as React from 'react';
import { PendingScreen } from '@/components/layout/page-header';
import { WelcomeGate } from '@/components/dashboard/welcome-gate';

export const metadata: Metadata = { title: 'Placement Dashboard' };

export default function Page() {
  return (
    <>
      <React.Suspense fallback={null}>
        <WelcomeGate />
      </React.Suspense>
      <PendingScreen
        title="Placement Dashboard"
        subtitle="Your season at a glance: what is coming, what needs you, and what to do today."
        step="1.4"
        covers="It will carry Placement Pulse, Upcoming, Today, Attention Required and the application funnel, in the priority order UI 41 sets out."
      />
    </>
  );
}
