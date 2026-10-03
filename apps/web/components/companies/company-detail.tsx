'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { STAGE_LABELS, type ApplicationStage } from '@coldprep/shared';
import { ApiRequestError, apiSend } from '@/lib/api';
import { useApiResource } from '@/lib/use-api-resource';
import { Section, SectionRow } from '@/components/layout/section';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CompanyAvatar } from '@/components/shared/company-avatar';
import { StatusBadge } from '@/components/shared/status-badge';
import { DataState } from '@/components/shared/data-state';
import { EmptyState } from '@/components/shared/empty-state';
import { SkeletonRows } from '@/components/shared/skeleton';
import { toast } from '@/components/shared/toaster';
import { ContactDialog, EditCompanyDialog, type ContactEditable } from './company-dialogs';

interface CompanyFull {
  id: string;
  name: string;
  domain: string | null;
  websiteUrl: string | null;
  logoUrl: string | null;
  industry: string | null;
  headquarters: string | null;
  sizeLabel: string | null;
  description: string | null;
  source: string;
  isDemo: boolean;
  contacts: {
    id: string;
    name: string;
    role: string | null;
    email: string | null;
    notes: string | null;
  }[];
  opportunities: {
    id: string;
    title: string;
    type: string;
    location: string | null;
    applications: { id: string; stage: ApplicationStage }[];
  }[];
}

/**
 * Company detail (UI §19): header, about, roles, contacts — each editable.
 *
 * The sourced "About", links and requirements fill in with ingestion (step 3.1),
 * and Why You Fit, Potential Gaps and Your Match with the fit engine (step 3.2);
 * those sections are present and say so rather than appearing without warning.
 * Nothing here claims a company is hiring: that needs current retrieved data
 * (SRS §2.5).
 */
export function CompanyDetail({ id }: { id: string }): React.ReactElement {
  const company = useApiResource<CompanyFull>(`/companies/${id}`);

  return (
    <DataState
      status={company.status}
      data={company.data}
      loading={<SkeletonRows rows={4} />}
      empty={{
        iconName: 'Building2',
        title: 'That company is not here.',
        description: 'It may have been removed.',
      }}
      error={{ message: company.error?.message, onRetry: company.reload }}
    >
      {(c) => <Body company={c} reload={company.reload} />}
    </DataState>
  );
}

function Body({
  company: c,
  reload,
}: {
  company: CompanyFull;
  reload: () => void;
}): React.ReactElement {
  const router = useRouter();
  const [editing, setEditing] = React.useState(false);
  const [contact, setContact] = React.useState<{ row: ContactEditable | null } | null>(null);
  const [confirming, setConfirming] = React.useState<string | null>(null);

  /** Deletes through the API and says plainly when the server refuses (e.g. a role with an application). */
  async function remove(path: string, noun: string, after: () => void): Promise<void> {
    try {
      await apiSend('DELETE', path);
      toast.success(`${noun} removed`);
      after();
    } catch (error) {
      toast.error(
        error instanceof ApiRequestError
          ? error.message
          : `Could not remove that ${noun.toLowerCase()}.`,
      );
    } finally {
      setConfirming(null);
    }
  }

  // A render function rather than a component, so it does not remount (and lose
  // the confirm state) on every render.
  const deleteControl = ({
    target,
    noun,
    path,
    after,
  }: {
    target: string;
    noun: string;
    path: string;
    after: () => void;
  }): React.ReactElement =>
    confirming === target ? (
      <Button size="sm" variant="danger" onClick={() => void remove(path, noun, after)}>
        Confirm delete
      </Button>
    ) : (
      <Button
        size="icon"
        variant="ghost"
        aria-label={`Delete ${noun.toLowerCase()}`}
        onClick={() => setConfirming(target)}
      >
        <Trash2 className="size-3.5" aria-hidden />
      </Button>
    );

  return (
    <>
      <div className="mb-5 flex flex-wrap items-start gap-4">
        <CompanyAvatar name={c.name} logoUrl={c.logoUrl} size="lg" />
        <div className="min-w-0 flex-1">
          <h1>
            {c.name}
            {c.isDemo ? (
              <Badge appearance="outline" className="ml-2 align-middle">
                Demo
              </Badge>
            ) : null}
          </h1>
          <p className="mt-0.5 text-[13px] text-text-secondary">
            {[c.industry, c.headquarters, c.sizeLabel].filter(Boolean).join(' · ') ||
              'Add details as you learn them.'}
          </p>
          {c.websiteUrl ? (
            <a
              href={c.websiteUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-primary hover:underline"
            >
              {c.domain ?? c.websiteUrl}
            </a>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
            <Pencil className="size-3.5" aria-hidden />
            Edit
          </Button>
          {deleteControl({
            target: 'company',
            noun: 'Company',
            path: `/companies/${c.id}`,
            after: () => router.push('/companies'),
          })}
        </div>
      </div>

      <div className="flex flex-col gap-4">
        <Section
          title="About"
          iconName="Info"
          description="What you have noted. Sourced company research arrives in step 3.1."
        >
          <div className="px-4 py-3.5">
            {c.description ? (
              <p className="text-[13px] leading-relaxed text-text">{c.description}</p>
            ) : (
              <p className="text-xs text-text-muted">Nothing noted yet.</p>
            )}
          </div>
        </Section>

        <Section title="Roles" iconName="Briefcase" meta={String(c.opportunities.length)}>
          {c.opportunities.length === 0 ? (
            <EmptyState
              iconName="Briefcase"
              title="No roles tracked here."
              description="Add an application and the role shows up here."
            />
          ) : (
            c.opportunities.map((o) => (
              <SectionRow key={o.id}>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium text-text">{o.title}</p>
                  <p className="text-xs text-text-secondary">
                    {[o.type.toLowerCase().replace(/_/g, ' '), o.location]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                {o.applications[0] ? (
                  <Link href={`/applications/${o.applications[0].id}`}>
                    <StatusBadge status={STAGE_LABELS[o.applications[0].stage]} />
                  </Link>
                ) : (
                  <span className="text-xs text-text-muted">Not applied</span>
                )}
                {deleteControl({
                  target: `opp-${o.id}`,
                  noun: 'Role',
                  path: `/opportunities/${o.id}`,
                  after: reload,
                })}
              </SectionRow>
            ))
          )}
        </Section>

        <Section
          title="Contacts"
          iconName="Users"
          meta={String(c.contacts.length)}
          action={
            <Button size="sm" variant="ghost" onClick={() => setContact({ row: null })}>
              <Plus className="size-3.5" aria-hidden />
              Add contact
            </Button>
          }
        >
          {c.contacts.length === 0 ? (
            <EmptyState
              iconName="Users"
              title="No contacts yet."
              description="People you have spoken to or plan to write to will be listed here."
              action={{ label: 'Add a contact', onClick: () => setContact({ row: null }) }}
            />
          ) : (
            c.contacts.map((p) => (
              <SectionRow key={p.id}>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium text-text">{p.name}</p>
                  <p className="text-xs text-text-secondary">
                    {[p.role, p.email].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Edit contact"
                  onClick={() => setContact({ row: p })}
                >
                  <Pencil className="size-3.5" aria-hidden />
                </Button>
                {deleteControl({
                  target: `contact-${p.id}`,
                  noun: 'Contact',
                  path: `/contacts/${p.id}`,
                  after: reload,
                })}
              </SectionRow>
            ))
          )}
        </Section>

        <Section
          title="Why you fit"
          iconName="Target"
          description="Strengths and gaps, with the evidence behind each. Arrives with the fit engine in step 3.2."
        >
          <EmptyState
            iconName="Target"
            title="Fit analysis is not run yet."
            description="When it is, you will see what in your profile matches this role, and where the gaps are."
          />
        </Section>
      </div>

      <EditCompanyDialog open={editing} onOpenChange={setEditing} company={c} onSaved={reload} />
      <ContactDialog
        open={contact !== null}
        onOpenChange={(o) => !o && setContact(null)}
        companyId={c.id}
        editing={contact?.row ?? null}
        onSaved={reload}
      />
    </>
  );
}
