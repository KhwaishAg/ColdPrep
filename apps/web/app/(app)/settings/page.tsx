'use client';

import * as React from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/layout/page-header';
import { SectionStack } from '@/components/layout/section';
import { AccountSection } from '@/components/settings/account-section';
import { SecuritySection } from '@/components/settings/security-section';
import { PrivacySection } from '@/components/settings/privacy-section';
import { PendingSection } from '@/components/settings/pending-section';
import { CalendarSection } from '@/components/settings/calendar-section';
import { EmailSection } from '@/components/settings/email-section';
import { FollowUpsSection } from '@/components/settings/follow-ups-section';
import { NotificationsSection } from '@/components/settings/notifications-section';
import { AiPreferencesSection } from '@/components/settings/ai-preferences-section';

/**
 * Settings (UI §30).
 *
 * UI §30 names eight sections, and all eight are present from this step so the
 * page never grows a new heading the student has not seen before. The ones
 * whose feature has not been built say which step builds them, rather than
 * showing a control that does nothing.
 *
 * Working now: Profile (the account itself), Security, Email Accounts, Calendar, Notifications,
 * AI Preferences and Privacy. Data Export and Delete Account arrive in 6.1.
 */
export default function SettingsPage(): React.ReactElement {
  return (
    <>
      <PageHeader
        title="Settings"
        subtitle="Your account, the services you have connected, and what ColdPrep is allowed to do with your data."
      />

      <SectionStack>
        <AccountSection />
        <SecuritySection />

        <EmailSection />

        <FollowUpsSection />

        <CalendarSection />

        <NotificationsSection />

        <AiPreferencesSection />

        <PrivacySection />

        <PendingSection
          title="Data Export"
          iconName="FileText"
          step="6.1"
          description="Download everything ColdPrep holds about you, in a readable format."
          detail="Applications, companies, emails, preparation and your placement memory."
        />

        <PendingSection
          title="Delete Account"
          iconName="XCircle"
          step="6.1"
          tone="danger"
          description="Delete your account and everything in it."
          detail="This disconnects every integration, revokes stored tokens and removes your data. It cannot be undone."
        />
      </SectionStack>

      <p className="mt-6 text-xs leading-relaxed text-text-muted">
        Building your profile — education, skills, projects and experience — happens on{' '}
        <Link href="/profile" className="text-primary hover:underline">
          your placement profile
        </Link>
        , not here.
      </p>
    </>
  );
}
