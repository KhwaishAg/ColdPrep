import * as React from 'react';
import { AppShell } from '@/components/layout/app-shell';

/**
 * Every signed-in screen renders inside the shell (UI 6). The route group keeps
 * the sign-in and onboarding screens from step 1.1 outside it, since neither
 * should show navigation.
 */
export default function AppLayout({ children }: { children: React.ReactNode }): React.ReactElement {
  return <AppShell>{children}</AppShell>;
}
