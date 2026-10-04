'use client';

import * as React from 'react';
import { PageHeader } from '@/components/layout/page-header';
import { Section, SectionStack } from '@/components/layout/section';
import { PendingSection } from '@/components/settings/pending-section';
import { ProviderConnections } from './provider-connections';

/**
 * Integrations (SRS §10): the accounts ColdPrep is connected to. Calendars now;
 * the mailbox joins them in step 4.1. Tokens are encrypted at rest, and
 * disconnecting revokes access and deletes them.
 */
export function IntegrationsPage(): React.ReactElement {
  return (
    <>
      <PageHeader
        title="Integrations"
        subtitle="Connect the calendar you already use. ColdPrep asks for the least it needs, and you can disconnect any time."
      />
      <SectionStack>
        <Section title="Calendars" iconName="CalendarDays">
          <ProviderConnections />
        </Section>
        <PendingSection
          title="Email"
          iconName="Mail"
          step="4.1"
          description="Connect Gmail or Outlook so ColdPrep can send your outreach and match the replies."
          detail="Nothing is ever sent without you confirming it first, and ColdPrep reads only the threads it started."
        />
      </SectionStack>
    </>
  );
}
