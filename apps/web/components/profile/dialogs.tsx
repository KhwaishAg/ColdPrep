'use client';

import * as React from 'react';
import {
  PROFICIENCY_LABELS,
  PROFICIENCY_LEVELS,
  TARGET_ROLE_CATEGORIES,
  educationSchema,
  experienceSchema,
  humanise,
  projectSchema,
  studentSkillSchema,
  targetRoleSchema,
} from '@coldprep/shared';
import { apiSend } from '@/lib/api';
import { dateOnly, joinList, splitList, useEntityForm } from '@/lib/use-entity-form';
import { FormDialog, FormField } from '@/components/shared/form-dialog';
import { Input, Textarea } from '@/components/ui/input';
import type { EducationRow, ExperienceRow, ProjectRow, SkillRow, TargetRoleRow } from './types';

const selectClass =
  'h-11 w-full rounded-control border border-border bg-surface px-3 text-sm text-text focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-ring';

interface DialogProps<T> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The row being edited; absent when adding. */
  editing?: T | null;
  /** Called after a successful save so the list can reload. */
  onSaved: () => void;
}

/*
 * Each dialog is an outer shell that mounts the form only while open, keyed by
 * the row being edited. That is what makes the defaults reflect the right row
 * every time, without an effect copying props into state.
 */

// ---- project ---------------------------------------------------------------

export function ProjectDialog(props: DialogProps<ProjectRow>): React.ReactElement | null {
  return props.open ? <ProjectForm key={props.editing?.id ?? 'new'} {...props} /> : null;
}

function ProjectForm({
  onOpenChange,
  editing,
  onSaved,
}: DialogProps<ProjectRow>): React.ReactElement {
  const f = useEntityForm({
    schema: projectSchema,
    defaults: {
      name: editing?.name ?? '',
      description: editing?.description ?? '',
      stack: joinList(editing?.stack),
      metrics: (editing?.metrics ?? []).join('\n'),
      repoUrl: editing?.repoUrl ?? '',
      liveUrl: editing?.liveUrl ?? '',
    },
    build: (v) => ({
      name: v.name,
      description: v.description,
      stack: splitList(v.stack),
      metrics: (v.metrics ?? '')
        .split('\n')
        .map((m) => m.trim())
        .filter(Boolean),
      repoUrl: v.repoUrl,
      liveUrl: v.liveUrl,
    }),
    onSave: (value) =>
      editing
        ? apiSend('PUT', `/me/projects/${editing.id}`, value)
        : apiSend('POST', '/me/projects', value),
    onDone: () => {
      onSaved();
      onOpenChange(false);
    },
  });

  return (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      title={editing ? 'Edit project' : 'Add a project'}
      description="Projects are the evidence behind your skills."
      wide
      onSubmit={f.submit}
      pending={f.pending}
      error={f.formError}
    >
      <FormField label="Name" htmlFor="p-name" error={f.errors.name?.message}>
        <Input id="p-name" autoFocus {...f.register('name')} />
      </FormField>
      <FormField label="What it does" htmlFor="p-desc" error={f.errors.description?.message}>
        <Textarea id="p-desc" {...f.register('description')} />
      </FormField>
      <FormField
        label="Built with"
        htmlFor="p-stack"
        hint="Separate with commas."
        error={f.errors.stack?.message}
      >
        <Input id="p-stack" placeholder="Python, PostgreSQL, React" {...f.register('stack')} />
      </FormField>
      <FormField
        label="Results"
        htmlFor="p-metrics"
        hint="One per line. Only real numbers — drafted emails can quote these and nothing else."
        error={f.errors.metrics?.message}
      >
        <Textarea
          id="p-metrics"
          placeholder="Cut triage time by 40% for 200 users"
          {...f.register('metrics')}
        />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Repository" htmlFor="p-repo" error={f.errors.repoUrl?.message}>
          <Input id="p-repo" placeholder="https://github.com/..." {...f.register('repoUrl')} />
        </FormField>
        <FormField label="Live link" htmlFor="p-live" error={f.errors.liveUrl?.message}>
          <Input id="p-live" {...f.register('liveUrl')} />
        </FormField>
      </div>
    </FormDialog>
  );
}

// ---- experience ------------------------------------------------------------

export function ExperienceDialog(props: DialogProps<ExperienceRow>): React.ReactElement | null {
  return props.open ? <ExperienceForm key={props.editing?.id ?? 'new'} {...props} /> : null;
}

function ExperienceForm({
  onOpenChange,
  editing,
  onSaved,
}: DialogProps<ExperienceRow>): React.ReactElement {
  const [isCurrent, setIsCurrent] = React.useState(editing?.isCurrent ?? false);
  const f = useEntityForm({
    schema: experienceSchema,
    defaults: {
      organization: editing?.organization ?? '',
      role: editing?.role ?? '',
      location: editing?.location ?? '',
      description: editing?.description ?? '',
      startDate: dateOnly(editing?.startDate),
      endDate: dateOnly(editing?.endDate),
    },
    build: (v) => ({
      organization: v.organization,
      role: v.role,
      location: v.location,
      description: v.description,
      startDate: v.startDate || undefined,
      endDate: v.endDate || undefined,
      isCurrent,
    }),
    onSave: (value) =>
      editing
        ? apiSend('PUT', `/me/experiences/${editing.id}`, value)
        : apiSend('POST', '/me/experiences', value),
    onDone: () => {
      onSaved();
      onOpenChange(false);
    },
  });

  return (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      title={editing ? 'Edit experience' : 'Add experience'}
      wide
      onSubmit={f.submit}
      pending={f.pending}
      error={f.formError}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Organisation" htmlFor="e-org" error={f.errors.organization?.message}>
          <Input id="e-org" autoFocus {...f.register('organization')} />
        </FormField>
        <FormField label="Role" htmlFor="e-role" error={f.errors.role?.message}>
          <Input id="e-role" {...f.register('role')} />
        </FormField>
      </div>
      <FormField label="Location" htmlFor="e-loc" error={f.errors.location?.message}>
        <Input id="e-loc" {...f.register('location')} />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Started" htmlFor="e-start" error={f.errors.startDate?.message}>
          <Input id="e-start" type="date" {...f.register('startDate')} />
        </FormField>
        <FormField label="Ended" htmlFor="e-end" error={f.errors.endDate?.message}>
          <Input id="e-end" type="date" {...f.register('endDate')} />
        </FormField>
      </div>
      <label className="flex items-center gap-2 text-[13px] text-text">
        <input
          type="checkbox"
          checked={isCurrent}
          onChange={(e) => setIsCurrent(e.target.checked)}
          className="size-4 accent-[var(--primary)]"
        />
        I currently work here
      </label>
      <FormField label="What you did" htmlFor="e-desc" error={f.errors.description?.message}>
        <Textarea id="e-desc" {...f.register('description')} />
      </FormField>
    </FormDialog>
  );
}

// ---- education -------------------------------------------------------------

export function EducationDialog(props: DialogProps<EducationRow>): React.ReactElement | null {
  return props.open ? <EducationForm key={props.editing?.id ?? 'new'} {...props} /> : null;
}

function EducationForm({
  onOpenChange,
  editing,
  onSaved,
}: DialogProps<EducationRow>): React.ReactElement {
  const f = useEntityForm({
    schema: educationSchema,
    defaults: {
      institution: editing?.institution ?? '',
      degree: editing?.degree ?? '',
      branch: editing?.branch ?? '',
      score: editing?.score ?? '',
      startDate: dateOnly(editing?.startDate),
      endDate: dateOnly(editing?.endDate),
    },
    build: (v) => ({
      institution: v.institution,
      degree: v.degree,
      branch: v.branch,
      score: v.score,
      startDate: v.startDate || undefined,
      endDate: v.endDate || undefined,
      isCurrent: editing?.isCurrent ?? false,
    }),
    onSave: (value) =>
      editing
        ? apiSend('PUT', `/me/education/${editing.id}`, value)
        : apiSend('POST', '/me/education', value),
    onDone: () => {
      onSaved();
      onOpenChange(false);
    },
  });

  return (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      title={editing ? 'Edit education' : 'Add education'}
      onSubmit={f.submit}
      pending={f.pending}
      error={f.formError}
    >
      <FormField label="Institution" htmlFor="ed-inst" error={f.errors.institution?.message}>
        <Input id="ed-inst" autoFocus {...f.register('institution')} />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Degree" htmlFor="ed-deg" error={f.errors.degree?.message}>
          <Input id="ed-deg" placeholder="B.Tech" {...f.register('degree')} />
        </FormField>
        <FormField label="Branch" htmlFor="ed-branch" error={f.errors.branch?.message}>
          <Input id="ed-branch" {...f.register('branch')} />
        </FormField>
      </div>
      <FormField
        label="Score"
        htmlFor="ed-score"
        hint="CGPA, percentage — however it is reported."
        error={f.errors.score?.message}
      >
        <Input id="ed-score" {...f.register('score')} />
      </FormField>
    </FormDialog>
  );
}

// ---- target role -----------------------------------------------------------

export function RoleDialog({
  open,
  onOpenChange,
  onSaved,
}: Omit<DialogProps<TargetRoleRow>, 'editing'>): React.ReactElement | null {
  return open ? <RoleForm onOpenChange={onOpenChange} onSaved={onSaved} open /> : null;
}

function RoleForm({
  onOpenChange,
  onSaved,
}: Omit<DialogProps<TargetRoleRow>, 'editing'>): React.ReactElement {
  const f = useEntityForm({
    schema: targetRoleSchema,
    defaults: { title: '', category: 'SOFTWARE' },
    build: (v) => ({ title: v.title, category: v.category }),
    onSave: (value) => apiSend('POST', '/me/target-roles', value),
    onDone: () => {
      onSaved();
      onOpenChange(false);
    },
  });

  return (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      title="Add a target role"
      onSubmit={f.submit}
      pending={f.pending}
      error={f.formError}
    >
      <FormField label="Role" htmlFor="r-title" error={f.errors.title?.message}>
        <Input
          id="r-title"
          autoFocus
          placeholder="Backend engineering intern"
          {...f.register('title')}
        />
      </FormField>
      <FormField label="Area" htmlFor="r-cat" error={f.errors.category?.message}>
        <select id="r-cat" className={selectClass} {...f.register('category')}>
          {TARGET_ROLE_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {humanise(c)}
            </option>
          ))}
        </select>
      </FormField>
    </FormDialog>
  );
}

// ---- skill (FR-003) --------------------------------------------------------

export function SkillDialog({
  projects,
  experiences,
  ...props
}: DialogProps<SkillRow> & {
  projects: ProjectRow[];
  experiences: ExperienceRow[];
}): React.ReactElement | null {
  return props.open ? (
    <SkillForm
      key={props.editing?.id ?? 'new'}
      projects={projects}
      experiences={experiences}
      {...props}
    />
  ) : null;
}

function SkillForm({
  onOpenChange,
  editing,
  onSaved,
  projects,
  experiences,
}: DialogProps<SkillRow> & {
  projects: ProjectRow[];
  experiences: ExperienceRow[];
}): React.ReactElement {
  const [projectIds, setProjectIds] = React.useState<string[]>(
    editing?.evidence.map((e) => e.projectId).filter((id): id is string => Boolean(id)) ?? [],
  );
  const [experienceIds, setExperienceIds] = React.useState<string[]>(
    editing?.evidence.map((e) => e.experienceId).filter((id): id is string => Boolean(id)) ?? [],
  );

  const f = useEntityForm({
    schema: studentSkillSchema,
    defaults: {
      skillName: editing?.skill.name ?? '',
      proficiency: editing?.proficiency ?? 'FAMILIAR',
      note: editing?.note ?? '',
    },
    build: (v) => ({
      skillName: v.skillName,
      proficiency: v.proficiency,
      note: v.note,
      projectIds,
      experienceIds,
    }),
    onSave: (value) => apiSend('POST', '/me/skills', value),
    onDone: () => {
      onSaved();
      onOpenChange(false);
    },
  });

  const toggle = (list: string[], set: (v: string[]) => void, id: string) =>
    set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  return (
    <FormDialog
      open
      onOpenChange={onOpenChange}
      title={editing ? 'Edit skill' : 'Add a skill'}
      description="A skill counts for most when something you built backs it up."
      wide
      onSubmit={f.submit}
      pending={f.pending}
      error={f.formError}
    >
      <FormField label="Skill" htmlFor="s-name" error={f.errors.skillName?.message}>
        <Input
          id="s-name"
          autoFocus
          placeholder="PostgreSQL"
          readOnly={Boolean(editing)}
          {...f.register('skillName')}
        />
      </FormField>
      <FormField
        label="How well you know it"
        htmlFor="s-prof"
        error={f.errors.proficiency?.message}
      >
        <select id="s-prof" className={selectClass} {...f.register('proficiency')}>
          {PROFICIENCY_LEVELS.map((level) => (
            <option key={level} value={level}>
              {PROFICIENCY_LABELS[level].label} — {PROFICIENCY_LABELS[level].hint}
            </option>
          ))}
        </select>
      </FormField>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-[13px] font-medium text-text">Evidence</legend>
        {projects.length + experiences.length === 0 ? (
          <p className="text-xs text-text-muted">
            Add a project or experience first, then link it here.
          </p>
        ) : (
          <div className="flex max-h-40 flex-col gap-1.5 overflow-y-auto">
            {projects.map((p) => (
              <label key={p.id} className="flex items-center gap-2 text-[13px] text-text">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--primary)]"
                  checked={projectIds.includes(p.id)}
                  onChange={() => toggle(projectIds, setProjectIds, p.id)}
                />
                {p.name} <span className="text-xs text-text-muted">project</span>
              </label>
            ))}
            {experiences.map((x) => (
              <label key={x.id} className="flex items-center gap-2 text-[13px] text-text">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--primary)]"
                  checked={experienceIds.includes(x.id)}
                  onChange={() => toggle(experienceIds, setExperienceIds, x.id)}
                />
                {x.role} at {x.organization}{' '}
                <span className="text-xs text-text-muted">experience</span>
              </label>
            ))}
          </div>
        )}
      </fieldset>

      <FormField label="Note" htmlFor="s-note" error={f.errors.note?.message}>
        <Input id="s-note" {...f.register('note')} />
      </FormField>
    </FormDialog>
  );
}
