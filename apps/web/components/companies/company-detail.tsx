'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Link2, Mail, Pencil, Plus, Trash2 } from 'lucide-react';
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
import { IngestDialog } from '@/components/ingestion/ingest-dialog';
import { ContactDialog, EditCompanyDialog, type ContactEditable } from './company-dialogs';
import { CompanyAbout, CompanySources, type IntelligenceData } from './company-intelligence';
import { RoleFit } from '@/components/fit/role-fit';
import { CompanyEmails } from '@/components/outreach/company-emails';
import { DraftDialog } from '@/components/outreach/draft-dialog';
import { RoleRequirements, type RequirementRow } from './role-requirements';

interface CompanyFull {
  id: string;
  name: string;
  domain: string | null;
  websiteUrl: string | null;
  careersUrl: string | null;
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
    status: string;
    location: string | null;
    description: string | null;
    source: string;
    sourceUrl: string | null;
    closesAt: string | null;
    applications: { id: string; stage: ApplicationStage }[];
    requirements: RequirementRow[];
  }[];
}

/**
 * Company detail (UI §19): header, sourced about, roles with their requirements,
 * the sources behind them, contacts. Each part says where it came from.
 *
 * Why You Fit, Potential Gaps and Your Match arrive with the fit engine (step 3.2);
 * that section is present and says so. Nothing here claims a company is hiring
 * unless the pages read say so, and then with the date they were read (SRS §2.5).
 */
export function CompanyDetail({ id }: { id: string }): React.ReactElement {
  const company = useApiResource<CompanyFull>(`/companies/${id}`);
  const intelligence = useApiResource<IntelligenceData>(`/companies/${id}/intelligence`);
  // Bumped on every reload, so each role's fit is read afresh after a read of the company.
  const [version, setVersion] = React.useState(0);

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
      {(c) => (
        <Body
          company={c}
          intelligence={intelligence.data}
          version={version}
          reload={() => {
            company.reload();
            intelligence.reload();
            setVersion((v) => v + 1);
          }}
        />
      )}
    </DataState>
  );
}

function Body({
  company: c,
  intelligence,
  version,
  reload,
}: {
  company: CompanyFull;
  intelligence: IntelligenceData | null;
  version: number;
  reload: () => void;
}): React.ReactElement {
  const router = useRouter();
  const [editing, setEditing] = React.useState(false);
  const [contact, setContact] = React.useState<{ row: ContactEditable | null } | null>(null);
  const [confirming, setConfirming] = React.useState<string | null>(null);
  const [history, setHistory] = React.useState<{
    message: string;
    path: string;
    after: () => void;
  } | null>(null);
  const [reading, setReading] = React.useState<'COMPANY' | 'POSTING' | null>(null);
  const [drafting, setDrafting] = React.useState<{
    opportunityId?: string;
    roleTitle?: string;
    contactId?: string;
  } | null>(null);

  async function track(opportunityId: string): Promise<void> {
    try {
      await apiSend('POST', '/applications', { opportunityId, channel: 'OFF_CAMPUS' });
      toast.success('Added to your pipeline');
      reload();
    } catch (error) {
      toast.error(error instanceof ApiRequestError ? error.message : 'Could not track that role.');
    }
  }

  /** Deletes through the API and says plainly when the server refuses (e.g. a role with an application). */
  async function remove(path: string, noun: string, after: () => void): Promise<void> {
    try {
      await apiSend('DELETE', path);
      setHistory(null);
      toast.success(`${noun} removed`);
      after();
    } catch (error) {
      // A company with history is not deleted by a stray click: it says what it would take, and
      // goes ahead only when asked again (SRS 12.6).
      if (error instanceof ApiRequestError && error.body?.code === 'HAS_HISTORY') {
        setHistory({ message: error.message, path: `${path}?withHistory=true`, after });
        return;
      }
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
      {history ? (
        <div
          role="alert"
          className="mb-4 flex flex-wrap items-center gap-3 rounded-card border border-tone-danger/25 bg-tone-danger-surface px-4 py-3 text-[13px] text-text"
        >
          <p className="min-w-0 flex-1 basis-64">{history.message}</p>
          <Button
            size="sm"
            variant="danger"
            onClick={() => void remove(history.path, 'Company', history.after)}
          >
            Delete the company and its history
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setHistory(null)}>
            Keep it
          </Button>
        </div>
      ) : null}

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
          <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs">
            {c.websiteUrl ? (
              <a
                href={c.websiteUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-link underline underline-offset-2"
              >
                Website · {c.domain ?? c.websiteUrl}
              </a>
            ) : null}
            {c.careersUrl ? (
              <a
                href={c.careersUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-link underline underline-offset-2"
              >
                Careers
              </a>
            ) : null}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="primary" size="sm" onClick={() => setDrafting({})}>
            <Mail className="size-3.5" aria-hidden />
            Draft an email
          </Button>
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
        <CompanyAbout
          note={c.description}
          noteIsOwn={c.source === 'USER_ENTERED'}
          data={intelligence}
          websiteUrl={c.websiteUrl}
          onRead={() => setReading('COMPANY')}
        />

        <Section
          title="Roles"
          iconName="Briefcase"
          meta={String(c.opportunities.length)}
          action={
            <Button size="sm" variant="ghost" onClick={() => setReading('POSTING')}>
              <Link2 className="size-3.5" aria-hidden />
              Add from a posting
            </Button>
          }
        >
          {c.opportunities.length === 0 ? (
            <EmptyState
              iconName="Briefcase"
              title="No roles tracked here."
              description="Add an application, or read a job posting, and the role shows up here with what it asks for."
            />
          ) : (
            c.opportunities.map((o) => (
              <SectionRow key={o.id} className="flex-wrap items-start">
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-medium text-text">{o.title}</p>
                  <p className="text-xs text-text-secondary">
                    {[
                      o.type.toLowerCase().replace(/_/g, ' '),
                      o.location,
                      o.status === 'CLOSED'
                        ? 'Closed'
                        : o.status === 'OPEN'
                          ? 'Posting is open'
                          : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                {o.applications[0] ? (
                  <Link href={`/applications/${o.applications[0].id}`}>
                    <StatusBadge status={STAGE_LABELS[o.applications[0].stage]} />
                  </Link>
                ) : (
                  <Button size="sm" variant="secondary" onClick={() => void track(o.id)}>
                    Track
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setDrafting({ opportunityId: o.id, roleTitle: o.title })}
                >
                  <Mail className="size-3.5" aria-hidden />
                  Draft email
                </Button>
                {deleteControl({
                  target: `opp-${o.id}`,
                  noun: 'Role',
                  path: `/opportunities/${o.id}`,
                  after: reload,
                })}
                <div className="w-full">
                  <RoleRequirements
                    rows={o.requirements}
                    summary={o.source !== 'USER_ENTERED' ? o.description : null}
                  />
                  <RoleFit
                    key={`${o.id}-${version}`}
                    opportunityId={o.id}
                    requirementCount={o.requirements.length}
                    companyId={c.id}
                    roleTitle={o.title}
                  />
                  {o.sourceUrl ? (
                    <a
                      href={o.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1.5 inline-block text-[11px] text-link underline underline-offset-2"
                    >
                      Read from this posting
                    </a>
                  ) : null}
                </div>
              </SectionRow>
            ))
          )}
        </Section>

        <CompanySources sources={intelligence?.sources ?? []} />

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
                  aria-label={`Draft an email to ${p.name}`}
                  onClick={() => setDrafting({ contactId: p.id })}
                >
                  <Mail className="size-3.5" aria-hidden />
                </Button>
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

        <CompanyEmails
          companyId={c.id}
          dialogOpen={drafting !== null}
          onContinue={() => setDrafting({})}
        />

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
      <DraftDialog
        open={drafting !== null}
        onOpenChange={(o) => !o && setDrafting(null)}
        companyId={c.id}
        companyName={c.name}
        opportunityId={drafting?.opportunityId}
        roleTitle={drafting?.roleTitle}
        defaultContactId={drafting?.contactId}
        contacts={c.contacts}
      />
      <IngestDialog
        open={reading !== null}
        onOpenChange={(o) => !o && setReading(null)}
        initialSource={reading ?? 'COMPANY'}
        target={{ id: c.id, name: c.name, websiteUrl: c.websiteUrl }}
        onFinished={reload}
      />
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
