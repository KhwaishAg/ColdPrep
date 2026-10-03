'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, CalendarPlus, Pencil, Plus, RefreshCw, Trash2, Undo2 } from 'lucide-react';
import {
  ATTENDANCE_LABELS,
  ATTENDANCE_STATUSES,
  CAMPUS_EVENT_LABELS,
  ELIGIBILITY_VERDICT_LABELS,
  STAGE_LABELS,
  classifyChange,
  humanise,
  isManualRule,
  type ApplicationStage,
  type AttendanceStatus,
  type RuleResult,
  type StatusDescriptor,
} from '@coldprep/shared';
import { cn } from '@/lib/utils';
import { ApiRequestError, apiSend } from '@/lib/api';
import { useApiResource } from '@/lib/use-api-resource';
import { formatDateOnly, formatDateTime } from '@/lib/format';
import { toneClasses } from '@/lib/tones';
import { Section, SectionRow } from '@/components/layout/section';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { CompanyAvatar } from '@/components/shared/company-avatar';
import { DataState } from '@/components/shared/data-state';
import { EmptyState } from '@/components/shared/empty-state';
import { Icon } from '@/components/shared/icon';
import { SkeletonRows } from '@/components/shared/skeleton';
import { StatusBadge, StatusInline } from '@/components/shared/status-badge';
import { toast } from '@/components/shared/toaster';
import { AddStageDialog } from './add-stage-dialog';
import { EditDriveDialog } from './edit-drive-dialog';
import { EventDialog, type EventDialogTarget } from './event-dialog';
import { ProcessStepper } from './process-stepper';
import { RuleDialog, type RuleDialogTarget } from './rule-dialog';
import { selectClass } from './rule-fields';
import { StageDialog } from './stage-dialog';
import type { CampusEventRow, DriveDetail, ProcessStageRow, RuleRow } from './types';

/** Tells every open resource to reload, so the list, counts and dashboard follow a change. */
const announceChange = (): void => {
  window.dispatchEvent(new Event('coldprep:changed'));
};

const RULE_STATUS: Record<RuleResult['status'], StatusDescriptor> = {
  PASS: { label: 'Meets this', icon: 'CheckCircle2', tone: 'success' },
  FAIL: { label: 'Does not meet', icon: 'XCircle', tone: 'danger' },
  NEEDS_CHECK: { label: 'Needs your check', icon: 'HelpCircle', tone: 'warning' },
};

/**
 * On-campus company detail (UI §16): the process stepper, events, eligibility
 * and the preparation panels. Preparation shows what it will hold rather than
 * invented numbers; the bars and checklist are real in step 5.1.
 */
export function DriveDetailPage({ id }: { id: string }): React.ReactElement {
  const detail = useApiResource<DriveDetail>(`/campus/drives/${id}`);
  return (
    <DataState
      status={detail.status}
      data={detail.data}
      loading={<SkeletonRows rows={6} />}
      empty={{
        iconName: 'School',
        title: 'That drive is not here.',
        description: 'It may have been removed.',
      }}
      error={{ message: detail.error?.message, onRetry: detail.reload }}
    >
      {(drive) => <Body drive={drive} />}
    </DataState>
  );
}

function Body({ drive }: { drive: DriveDetail }): React.ReactElement {
  const [editing, setEditing] = React.useState<DriveDetail | null>(null);
  const [eventTarget, setEventTarget] = React.useState<EventDialogTarget | null>(null);
  const [ruleTarget, setRuleTarget] = React.useState<RuleDialogTarget | null>(null);
  const [stage, setStage] = React.useState<ProcessStageRow | null>(null);
  const [addingStage, setAddingStage] = React.useState(false);

  return (
    <>
      <Header drive={drive} onEdit={() => setEditing(drive)} />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <Section
            title="Process"
            iconName="Route"
            description="Select a stage to record how it went."
            action={
              <Button size="sm" variant="secondary" onClick={() => setAddingStage(true)}>
                <Plus className="size-3.5" aria-hidden />
                Add stage
              </Button>
            }
          >
            <ProcessStepper
              stages={drive.stages}
              events={drive.events}
              applicationStage={drive.application?.stage ?? null}
              onOpenStage={setStage}
            />
            {drive.application ? (
              <FinalResult applicationId={drive.application.id} stage={drive.application.stage} />
            ) : null}
          </Section>

          <EventsSection
            drive={drive}
            onAdd={() => setEventTarget({ driveId: drive.id })}
            onEdit={(event) => setEventTarget({ driveId: drive.id, event })}
          />

          <Section title="Preparation" iconName="BookOpen">
            <EmptyState
              iconName="BookOpen"
              size="inline"
              title="Preparation progress is not tracked yet."
              description="Bars for DSA, SQL, OOP and projects, drawn from your real practice, arrive with the preparation hub (step 5.1)."
            />
          </Section>

          <History drive={drive} />
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <EligibilitySection
            drive={drive}
            onAdd={() => setRuleTarget({ driveId: drive.id })}
            onEdit={(rule) => setRuleTarget({ driveId: drive.id, rule })}
          />
          <RegistrationSection drive={drive} />
          <DetailsSection drive={drive} />
          <Section title="Preparation checklist" iconName="CheckSquare">
            <EmptyState
              iconName="CheckSquare"
              size="inline"
              title="No checklist yet."
              description="A checklist for this company, built from its process, arrives with step 5.1."
            />
          </Section>
        </div>
      </div>

      <EditDriveDialog
        drive={editing}
        onOpenChange={(o) => !o && setEditing(null)}
        onSaved={announceChange}
      />
      <EventDialog
        target={eventTarget}
        onOpenChange={(o) => !o && setEventTarget(null)}
        onSaved={announceChange}
      />
      <RuleDialog
        target={ruleTarget}
        onOpenChange={(o) => !o && setRuleTarget(null)}
        onSaved={announceChange}
      />
      <AddStageDialog
        driveId={drive.id}
        open={addingStage}
        onOpenChange={setAddingStage}
        onSaved={announceChange}
      />
      <StageDialog
        stage={stage}
        onOpenChange={(o) => !o && setStage(null)}
        onSaved={announceChange}
      />
    </>
  );
}

// ---- header ------------------------------------------------------------------

function Header({ drive, onEdit }: { drive: DriveDetail; onEdit: () => void }): React.ReactElement {
  const router = useRouter();
  const [confirming, setConfirming] = React.useState(false);
  const verdict = ELIGIBILITY_VERDICT_LABELS[drive.eligibility.verdict];

  async function remove(): Promise<void> {
    try {
      await apiSend('DELETE', `/campus/drives/${drive.id}`);
      toast.success('Drive removed');
      announceChange();
      router.push('/on-campus');
    } catch (error) {
      toast.error(
        error instanceof ApiRequestError ? error.message : 'Could not remove that drive.',
      );
      setConfirming(false);
    }
  }

  return (
    <div className="mb-5 flex flex-col gap-3">
      <Link
        href="/on-campus"
        className="transition-ui inline-flex w-fit items-center gap-1 text-xs text-text-secondary hover:text-text"
      >
        <ArrowLeft className="size-3.5" aria-hidden />
        On-Campus
      </Link>

      <div className="flex flex-wrap items-start gap-4">
        <CompanyAvatar name={drive.company.name} logoUrl={drive.company.logoUrl} size="lg" />
        <div className="min-w-[14rem] flex-1">
          <h1>
            {drive.company.name}
            {drive.isDemo ? (
              <Badge appearance="outline" className="ml-2 align-middle">
                Demo
              </Badge>
            ) : null}
          </h1>
          <p className="mt-0.5 text-[13px] text-text-secondary">
            {drive.role} · {humanise(drive.type)}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <StatusBadge status={verdict} />
            {drive.application ? (
              <StatusBadge status={STAGE_LABELS[drive.application.stage]} />
            ) : null}
          </div>
        </div>

        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <Button
            variant="secondary"
            disabled
            title="Adding to Google or Outlook calendar arrives in step 2.2. Events already appear in ColdPrep's own calendar and your dashboard."
          >
            <CalendarPlus className="size-4" aria-hidden />
            Add to calendar
          </Button>
          <Button variant="secondary" onClick={onEdit}>
            <Pencil className="size-4" aria-hidden />
            Edit
          </Button>
          {confirming ? (
            <Button variant="danger" onClick={() => void remove()}>
              Confirm delete
            </Button>
          ) : (
            <Button
              size="icon"
              variant="ghost"
              aria-label="Delete drive"
              onClick={() => setConfirming(true)}
            >
              <Trash2 className="size-4" aria-hidden />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

// ---- final result -------------------------------------------------------------

const FINAL: { stage: ApplicationStage; label: string }[] = [
  { stage: 'OFFER', label: 'Record offer' },
  { stage: 'REJECTED', label: 'Not selected' },
  { stage: 'WITHDRAWN', label: 'I withdrew' },
];

/**
 * The end of the process. These move the application itself, through the same
 * endpoint as everywhere else, so the funnel and the timeline agree. Undoing a
 * recorded result is a correction and says so before it happens (NFR-015).
 */
function FinalResult({
  applicationId,
  stage,
}: {
  applicationId: string;
  stage: ApplicationStage;
}): React.ReactElement {
  const [asking, setAsking] = React.useState<ApplicationStage | null>(null);
  const [pending, setPending] = React.useState(false);

  async function record(target: ApplicationStage, isCorrection: boolean): Promise<void> {
    setPending(true);
    try {
      await apiSend('POST', `/applications/${applicationId}/events`, {
        toStage: target,
        confirmCorrection: isCorrection,
      });
      toast.success(isCorrection ? 'Correction recorded' : 'Result recorded');
      announceChange();
      setAsking(null);
    } catch (error) {
      toast.error(error instanceof ApiRequestError ? error.message : 'Could not record that.');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-2 border-t border-border px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="eyebrow mr-1">Final result</span>
        {FINAL.map((option) => {
          const kind = classifyChange(stage, option.stage);
          return (
            <Button
              key={option.stage}
              size="sm"
              variant={stage === option.stage ? 'primary' : 'secondary'}
              disabled={kind === 'NONE' || pending}
              aria-pressed={stage === option.stage}
              onClick={() =>
                kind === 'CORRECTION' ? setAsking(option.stage) : void record(option.stage, false)
              }
            >
              {option.label}
            </Button>
          );
        })}
      </div>
      {asking ? (
        <div className="flex flex-wrap items-center gap-2 rounded-control bg-surface-2 px-3 py-2">
          <p className="flex-1 text-xs leading-relaxed text-text-secondary">
            That changes a result you already recorded, so it is kept as a correction. The earlier
            entry stays in the history.
          </p>
          <Button
            size="sm"
            variant="primary"
            disabled={pending}
            onClick={() => void record(asking, true)}
          >
            Record correction
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setAsking(null)}>
            Cancel
          </Button>
        </div>
      ) : null}
    </div>
  );
}

// ---- events ------------------------------------------------------------------

function EventsSection({
  drive,
  onAdd,
  onEdit,
}: {
  drive: DriveDetail;
  onAdd: () => void;
  onEdit: (event: CampusEventRow) => void;
}): React.ReactElement {
  const [confirming, setConfirming] = React.useState<string | null>(null);

  async function patchAttendance(
    event: CampusEventRow,
    attendance: AttendanceStatus,
  ): Promise<void> {
    try {
      await apiSend('PATCH', `/campus/events/${event.id}`, { attendance });
      announceChange();
    } catch (error) {
      toast.error(error instanceof ApiRequestError ? error.message : 'Could not update that.');
    }
  }

  async function remove(event: CampusEventRow): Promise<void> {
    try {
      await apiSend('DELETE', `/campus/events/${event.id}`);
      toast.success('Event removed');
      announceChange();
    } catch (error) {
      toast.error(
        error instanceof ApiRequestError ? error.message : 'Could not remove that event.',
      );
    } finally {
      setConfirming(null);
    }
  }

  return (
    <Section
      title="Events"
      iconName="CalendarClock"
      meta={String(drive.events.length)}
      action={
        <Button size="sm" variant="secondary" onClick={onAdd}>
          <Plus className="size-3.5" aria-hidden />
          Add event
        </Button>
      }
    >
      {drive.events.length === 0 ? (
        <EmptyState
          iconName="CalendarClock"
          size="inline"
          title="No events scheduled."
          description="Add the PPT, assessment and interview dates as the notice announces them. They show up on your dashboard."
          action={{ label: 'Add an event', onClick: onAdd }}
        />
      ) : (
        drive.events.map((event) => {
          const label = CAMPUS_EVENT_LABELS[event.type];
          return (
            <SectionRow key={event.id} className="flex-wrap items-start gap-y-2">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={label} />
                  {event.title !== label.label ? (
                    <span className="text-[13px] font-medium text-text">{event.title}</span>
                  ) : null}
                </div>
                <p className="tabular text-xs text-text-secondary">
                  {formatDateTime(new Date(event.startsAt))}
                  {event.location ? ` · ${event.location}` : ''}
                </p>
                {event.meetingUrl ? (
                  <a
                    href={event.meetingUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-fit text-xs text-primary hover:underline"
                  >
                    Open meeting link
                  </a>
                ) : null}
                {event.instructions ? (
                  <p className="text-xs whitespace-pre-wrap text-text-muted">
                    {event.instructions}
                  </p>
                ) : null}
              </div>
              <div className="flex items-center gap-1">
                <select
                  aria-label={`Attendance for ${event.title}`}
                  value={event.attendance}
                  onChange={(e) => void patchAttendance(event, e.target.value as AttendanceStatus)}
                  className="h-8 rounded-control border border-border bg-surface px-2 text-xs text-text"
                >
                  {ATTENDANCE_STATUSES.filter((a) => a !== 'NOT_APPLICABLE').map((a) => (
                    <option key={a} value={a}>
                      {ATTENDANCE_LABELS[a].label}
                    </option>
                  ))}
                </select>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Edit ${event.title}`}
                  onClick={() => onEdit(event)}
                >
                  <Pencil className="size-3.5" aria-hidden />
                </Button>
                {confirming === event.id ? (
                  <Button size="sm" variant="danger" onClick={() => void remove(event)}>
                    Confirm delete
                  </Button>
                ) : (
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Delete ${event.title}`}
                    onClick={() => setConfirming(event.id)}
                  >
                    <Trash2 className="size-3.5" aria-hidden />
                  </Button>
                )}
              </div>
            </SectionRow>
          );
        })
      )}
    </Section>
  );
}

// ---- eligibility -------------------------------------------------------------

function EligibilitySection({
  drive,
  onAdd,
  onEdit,
}: {
  drive: DriveDetail;
  onAdd: () => void;
  onEdit: (rule: RuleRow) => void;
}): React.ReactElement {
  const [checking, setChecking] = React.useState(false);
  const [confirming, setConfirming] = React.useState<string | null>(null);
  const rulesById = new Map(drive.rules.map((r) => [r.id, r]));
  const verdict = ELIGIBILITY_VERDICT_LABELS[drive.eligibility.verdict];

  async function recheck(): Promise<void> {
    setChecking(true);
    try {
      await apiSend('POST', `/campus/drives/${drive.id}/eligibility`);
      toast.success('Checked against your profile');
      announceChange();
    } catch (error) {
      toast.error(error instanceof ApiRequestError ? error.message : 'Could not check that.');
    } finally {
      setChecking(false);
    }
  }

  async function confirmRule(rule: RuleRow, confirmed: boolean): Promise<void> {
    try {
      await apiSend('POST', `/campus/rules/${rule.id}/confirm`, { confirmed });
      announceChange();
    } catch (error) {
      toast.error(error instanceof ApiRequestError ? error.message : 'Could not save that.');
    }
  }

  async function removeRule(rule: RuleRow): Promise<void> {
    try {
      await apiSend('DELETE', `/campus/rules/${rule.id}`);
      announceChange();
    } catch (error) {
      toast.error(error instanceof ApiRequestError ? error.message : 'Could not remove that rule.');
    } finally {
      setConfirming(null);
    }
  }

  return (
    <Section
      title="Eligibility"
      iconName="ShieldCheck"
      action={
        <Button size="sm" variant="ghost" onClick={() => void recheck()} disabled={checking}>
          <RefreshCw className="size-3.5" aria-hidden />
          Re-check
        </Button>
      }
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
        <StatusBadge status={verdict} />
        <p className="min-w-0 flex-1 text-xs text-text-secondary" aria-live="polite">
          {drive.eligibility.verdict === 'ELIGIBLE'
            ? 'You meet every rule.'
            : (drive.eligibility.decidedBy?.message ??
              'Add the rules from the placement notice to check.')}
        </p>
      </div>

      {drive.eligibility.results.map((result) => {
        const rule = rulesById.get(result.ruleId);
        const status = RULE_STATUS[result.status];
        return (
          <SectionRow key={result.ruleId} className="items-start">
            <Icon
              name={status.icon}
              className={cn('mt-0.5 size-4 shrink-0', toneClasses(status.tone).text)}
            />
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium text-text">{result.label}</p>
              <p className="text-xs leading-relaxed text-text-secondary">
                <span className="font-medium">{status.label}.</span> {result.message}
              </p>
              {rule && isManualRule(rule.type) ? (
                <label className="mt-1.5 flex w-fit cursor-pointer items-center gap-2 text-xs text-text">
                  <input
                    type="checkbox"
                    className="accent-primary"
                    checked={rule.config.confirmed === true}
                    onChange={(e) => void confirmRule(rule, e.target.checked)}
                  />
                  I meet this
                </label>
              ) : null}
              {result.status === 'NEEDS_CHECK' && !(rule && isManualRule(rule.type)) ? (
                <Link
                  href="/profile"
                  className="mt-1 inline-block text-xs text-primary hover:underline"
                >
                  Open your profile
                </Link>
              ) : null}
            </div>
            {rule ? (
              <div className="flex shrink-0 items-center">
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Edit rule ${result.label}`}
                  onClick={() => onEdit(rule)}
                >
                  <Pencil className="size-3.5" aria-hidden />
                </Button>
                {confirming === rule.id ? (
                  <Button size="sm" variant="danger" onClick={() => void removeRule(rule)}>
                    Confirm delete
                  </Button>
                ) : (
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Delete rule ${result.label}`}
                    onClick={() => setConfirming(rule.id)}
                  >
                    <Trash2 className="size-3.5" aria-hidden />
                  </Button>
                )}
              </div>
            ) : null}
          </SectionRow>
        );
      })}

      {drive.rules.length === 0 ? (
        <EmptyState
          iconName="ShieldCheck"
          size="inline"
          title="No rules set."
          description="Add the CGPA, branch, batch and backlog rules from the notice. A drive with none is not counted as eligible."
        />
      ) : null}

      <div className="px-4 py-2.5">
        <Button size="sm" variant="secondary" onClick={onAdd}>
          <Plus className="size-3.5" aria-hidden />
          Add rule
        </Button>
      </div>
    </Section>
  );
}

// ---- registration and details ------------------------------------------------------

function RegistrationSection({ drive }: { drive: DriveDetail }): React.ReactElement {
  async function patch(body: object): Promise<void> {
    try {
      await apiSend('PATCH', `/campus/drives/${drive.id}`, body);
      announceChange();
    } catch (error) {
      toast.error(error instanceof ApiRequestError ? error.message : 'Could not save that.');
    }
  }

  return (
    <Section title="Registration" iconName="ClipboardCheck">
      <SectionRow className="flex-col items-start gap-2">
        <label className="flex cursor-pointer items-center gap-2 text-[13px] text-text">
          <input
            type="checkbox"
            className="accent-primary"
            checked={drive.isRegistered}
            onChange={(e) => void patch({ isRegistered: e.target.checked })}
          />
          I have registered for this drive
        </label>
        {drive.registeredAt ? (
          <p className="tabular text-xs text-text-muted">
            Registered {formatDateTime(new Date(drive.registeredAt))}
          </p>
        ) : null}
        {drive.registrationOpensAt || drive.registrationClosesAt ? (
          <p className="text-xs text-text-secondary">
            Registration{' '}
            {drive.registrationOpensAt ? `opens ${formatDateOnly(drive.registrationOpensAt)}` : ''}
            {drive.registrationOpensAt && drive.registrationClosesAt ? ', ' : ''}
            {drive.registrationClosesAt
              ? `closes ${formatDateOnly(drive.registrationClosesAt)}`
              : ''}
            .
          </p>
        ) : null}
      </SectionRow>
      <SectionRow>
        <label htmlFor="drive-attendance" className="w-24 text-xs text-text-muted">
          Attendance
        </label>
        <select
          id="drive-attendance"
          className={cn(selectClass, 'h-9 text-[13px]')}
          value={drive.attendance}
          onChange={(e) => void patch({ attendance: e.target.value })}
        >
          {ATTENDANCE_STATUSES.map((a) => (
            <option key={a} value={a}>
              {ATTENDANCE_LABELS[a].label}
            </option>
          ))}
        </select>
      </SectionRow>
    </Section>
  );
}

function DetailsSection({ drive }: { drive: DriveDetail }): React.ReactElement {
  const rows: [string, string | null][] = [
    ['Drive date', drive.driveDate ? formatDateOnly(drive.driveDate) : null],
    ['Where', drive.locationText],
    ['Compensation', drive.compensationText],
    ['Bond', drive.bondText],
    ['Reference', drive.reference],
  ];
  return (
    <Section title="Details" iconName="Info">
      {rows.map(([label, value]) => (
        <SectionRow key={label}>
          <span className="w-24 shrink-0 text-xs text-text-muted">{label}</span>
          <span className={cn('text-[13px]', value ? 'text-text' : 'text-text-muted')}>
            {value ?? 'Not set'}
          </span>
        </SectionRow>
      ))}
      {drive.noticeUrl ? (
        <SectionRow>
          <span className="w-24 shrink-0 text-xs text-text-muted">Notice link</span>
          <a
            href={drive.noticeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="min-w-0 truncate text-[13px] text-primary hover:underline"
          >
            {drive.noticeUrl}
          </a>
        </SectionRow>
      ) : null}
      {drive.noticeText ? (
        <details className="border-t border-border-subtle px-4 py-2.5">
          <summary className="cursor-pointer text-xs font-medium text-text-secondary">
            Placement notice
          </summary>
          {/* Pasted text: shown as text only, never interpreted (SRS 8). */}
          <p className="mt-2 text-xs leading-relaxed whitespace-pre-wrap text-text-secondary">
            {drive.noticeText}
          </p>
        </details>
      ) : null}
    </Section>
  );
}

// ---- history -------------------------------------------------------------------

/**
 * Everything that happened to this application, newest first (FR-015). A
 * correction is marked as one, and what it replaced stays visible but dimmed.
 */
function History({ drive }: { drive: DriveDetail }): React.ReactElement {
  const superseded = new Set(drive.history.map((e) => e.correctsEventId).filter(Boolean));
  return (
    <Section title="History" iconName="Clock" meta={String(drive.history.length)}>
      <ol className="px-4 py-3">
        {drive.history.map((event, index) => {
          const isCorrection =
            event.type === 'STAGE_CORRECTED' || /^Corrected /.test(event.summary);
          const isSuperseded = superseded.has(event.id);
          return (
            <li
              key={event.id}
              className={cn('relative flex gap-3 pb-3 last:pb-0', isSuperseded && 'opacity-60')}
            >
              {index < drive.history.length - 1 ? (
                <span aria-hidden className="absolute top-5 bottom-0 left-[9px] w-px bg-border" />
              ) : null}
              <span
                className={cn(
                  'relative z-10 flex size-5 shrink-0 items-center justify-center rounded-full bg-surface ring-1 ring-border',
                  isCorrection ? 'text-tone-warning' : 'text-text-muted',
                )}
              >
                {isCorrection ? (
                  <Undo2 className="size-3" aria-hidden />
                ) : (
                  <Icon name="Circle" className="size-2" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] text-text">
                  {event.summary}
                  {isCorrection ? (
                    <span className="ml-1.5 text-xs font-medium text-tone-warning">Correction</span>
                  ) : null}
                  {isSuperseded ? (
                    <span className="ml-1.5 text-xs text-text-muted">
                      · replaced by a correction
                    </span>
                  ) : null}
                </p>
                <p className="tabular text-[11px] text-text-muted">
                  {formatDateTime(new Date(event.occurredAt))}
                </p>
              </div>
            </li>
          );
        })}
      </ol>
      {drive.history.length === 0 ? (
        <StatusInline
          status={{ label: 'Nothing yet', icon: 'Clock', tone: 'neutral' }}
          className="px-4 py-3"
        />
      ) : null}
    </Section>
  );
}
