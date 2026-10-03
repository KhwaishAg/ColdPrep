'use client';

import * as React from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/layout/page-header';
import { SectionStack } from '@/components/layout/section';
import { AccountSection } from '@/components/settings/account-section';
import { SecuritySection } from '@/components/settings/security-section';
import { PrivacySection } from '@/components/settings/privacy-section';
import { PendingSection } from '@/components/settings/pending-section';

/**
 * Settings (UI §30).
 *
 * UI §30 names eight sections, and all eight are present from this step so the
 * page never grows a new heading the student has not seen before. The ones
 * whose feature has not been built say which step builds them, rather than
 * showing a control that does nothing.
 *
 * Working now: Profile (the account itself) and Privacy. Email Accounts and
 * Calendar arrive with the integrations in 2.2 and 4.1, Notifications in 2.2,
 * AI Preferences in 1.2, and Data Export and Delete Account in 6.1.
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

        <PendingSection
          title="Email Accounts"
          iconName="Mail"
          step="4.1"
          description="Connect Gmail or Outlook so ColdPrep can send your outreach and match the replies."
          detail="Nothing is ever sent without you confirming it first, and ColdPrep reads only the threads it started."
        />

        <PendingSection
          title="Calendar"
          iconName="CalendarDays"
          step="2.2"
          description="Mirror assessments and interviews into Google Calendar or Outlook."
          detail="ColdPrep stays the record of what is happening; the calendar entry is a copy you can see on your phone."
        />

        <PendingSection
          title="Notifications"
          iconName="Bell"
          step="2.2"
          description="Choose what you want reminding about, and how far in advance."
          detail="Reminders for assessments, interviews, offer deadlines and follow-ups that have gone quiet."
        />

        <PendingSection
          title="AI Preferences"
          iconName="Sparkles"
          step="1.2"
          description="How much ColdPrep drafts for you, and what it is allowed to use."
          detail="Generated text only ever draws on the profile you approved. Nothing it writes is sent without your review."
        />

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
        <Link href="/dashboard" className="text-primary hover:underline">
          your placement profile
        </Link>
        , not here.
      </p>
    </>
  );
}
