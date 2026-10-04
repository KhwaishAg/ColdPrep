'use client';

import * as React from 'react';
import { z } from 'zod';
import {
  APPLICATION_CHANNELS,
  OPPORTUNITY_TYPES,
  STAGE_LABELS,
  domainSchema,
  humanise,
  type ApplicationStage,
} from '@coldprep/shared';
import { ApiRequestError, apiSend } from '@/lib/api';
import { useEntityForm } from '@/lib/use-entity-form';
import { FormDialog, FormField } from '@/components/shared/form-dialog';
import { Input } from '@/components/ui/input';
import { toast } from '@/components/shared/toaster';
import { IngestDialog } from '@/components/ingestion/ingest-dialog';
import type { CompanyListRow } from './types';

const selectClass =
  'h-11 w-full rounded-control border border-border bg-surface px-3 text-sm text-text focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-ring';

const STARTING_STAGES: ApplicationStage[] = ['DISCOVERED', 'SAVED', 'APPLIED', 'CONTACTED'];

const formSchema = z.object({
  companyName: z.string().trim().min(1, 'Which company?').max(160),
  domain: z.union([domainSchema, z.literal('')]).optional(),
  title: z.string().trim().min(1, 'What is the role called?').max(200),
  type: z.enum(OPPORTUNITY_TYPES),
  channel: z.enum(APPLICATION_CHANNELS),
  stage: z.enum(['DISCOVERED', 'SAVED', 'APPLIED', 'CONTACTED']),
});

/**
 * "Add application" in one dialog (NFR-011: three steps or fewer).
 *
 * Behind the scenes it is up to three calls — find or create the company, create
 * the role, create the application — but the student fills in one form. Company
 * matching is by domain first (the duplicate-prevention key), then by name, so
 * typing "Amazon" twice does not create two Amazons.
 */
export function AddApplicationDialog({
  open,
  onOpenChange,
  companies,
  defaultChannel = 'OFF_CAMPUS',
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companies: CompanyListRow[];
  defaultChannel?: 'ON_CAMPUS' | 'OFF_CAMPUS';
  onCreated: () => void;
}): React.ReactElement | null {
  const [reading, setReading] = React.useState(false);
  return (
    <>
      {open ? (
        <Form
          onOpenChange={onOpenChange}
          companies={companies}
          defaultChannel={defaultChannel}
          onCreated={onCreated}
          onReadPosting={() => {
            onOpenChange(false);
            setReading(true);
          }}
        />
      ) : null}
      <IngestDialog
        open={reading}
        onOpenChange={setReading}
        initialSource="POSTING"
        onFinished={onCreated}
      />
    </>
  );
}

function Form({
  onOpenChange,
  companies,
  defaultChannel,
  onCreated,
  onReadPosting,
}: {
  onOpenChange: (open: boolean) => void;
  companies: CompanyListRow[];
  defaultChannel: 'ON_CAMPUS' | 'OFF_CAMPUS';
  onCreated: () => void;
  onReadPosting: () => void;
}): React.ReactElement {
  const f = useEntityForm({
    schema: formSchema,
    defaults: {
      companyName: '',
      domain: '',
      title: '',
      type: 'INTERNSHIP',
      channel: defaultChannel,
      stage: 'DISCOVERED',
    },
    build: (v) => ({ ...v }),
    onSave: async (value) => {
      const domain = value.domain || undefined;
      const known = companies.find(
        (c) =>
          (domain && c.domain === domain) ||
          c.name.toLowerCase() === value.companyName.toLowerCase(),
      );

      let companyId = known?.id;
      if (!companyId) {
        try {
          const created = await apiSend<{ id: string }>('POST', '/companies', {
            name: value.companyName,
            domain,
          });
          companyId = created.id;
        } catch (error) {
          // Someone typed a domain we already track under another name: use it.
          const existing =
            error instanceof ApiRequestError ? error.body?.details?.existingId?.[0] : undefined;
          if (!existing) throw error;
          companyId = existing;
        }
      }

      const opportunity = await apiSend<{ id: string }>('POST', '/opportunities', {
        companyId,
        title: value.title,
        type: value.type,
      });
      await apiSend('POST', '/applications', {
        opportunityId: opportunity.id,
        channel: value.channel,
        stage: value.stage,
      });
    },
    onDone: () => {
      toast.success('Application added');
      onCreated();
      onOpenChange(false);
    },
  });

  return (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      title="Add an application"
      description="Track it from the first idea to the offer."
      submitLabel="Add application"
      onSubmit={f.submit}
      pending={f.pending}
      error={f.formError}
    >
      <p className="text-xs text-text-secondary">
        Have the posting?{' '}
        <button
          type="button"
          onClick={onReadPosting}
          className="text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          Read it from a link or pasted text instead
        </button>
      </p>

      <FormField label="Company" htmlFor="a-company" error={f.errors.companyName?.message}>
        <Input
          id="a-company"
          list="known-companies"
          autoFocus
          autoComplete="off"
          {...f.register('companyName')}
        />
        <datalist id="known-companies">
          {companies.map((c) => (
            <option key={c.id} value={c.name} />
          ))}
        </datalist>
      </FormField>

      <FormField
        label="Website"
        htmlFor="a-domain"
        hint="Optional. Stops the same company being added twice."
        error={f.errors.domain?.message}
      >
        <Input id="a-domain" placeholder="stripe.com" {...f.register('domain')} />
      </FormField>

      <FormField label="Role" htmlFor="a-title" error={f.errors.title?.message}>
        <Input id="a-title" placeholder="Backend engineering intern" {...f.register('title')} />
      </FormField>

      <div className="grid gap-4 sm:grid-cols-3">
        <FormField label="Type" htmlFor="a-type">
          <select id="a-type" className={selectClass} {...f.register('type')}>
            {OPPORTUNITY_TYPES.map((t) => (
              <option key={t} value={t}>
                {humanise(t)}
              </option>
            ))}
          </select>
        </FormField>
        <FormField label="Channel" htmlFor="a-channel">
          <select id="a-channel" className={selectClass} {...f.register('channel')}>
            <option value="OFF_CAMPUS">Off-campus</option>
            <option value="ON_CAMPUS">On-campus</option>
            <option value="REFERRAL">Referral</option>
          </select>
        </FormField>
        <FormField label="Where it stands" htmlFor="a-stage">
          <select id="a-stage" className={selectClass} {...f.register('stage')}>
            {STARTING_STAGES.map((s) => (
              <option key={s} value={s}>
                {STAGE_LABELS[s].label}
              </option>
            ))}
          </select>
        </FormField>
      </div>
    </FormDialog>
  );
}
