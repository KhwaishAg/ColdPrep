'use client';

import * as React from 'react';
import { PROFICIENCY_LABELS, humanise, type ProfileSummary } from '@coldprep/shared';
import { PageHeader } from '@/components/layout/page-header';
import { Section, SectionStack } from '@/components/layout/section';
import { DataState } from '@/components/shared/data-state';
import { SkeletonRows } from '@/components/shared/skeleton';
import { StatusBadge } from '@/components/shared/status-badge';
import { Badge } from '@/components/ui/badge';
import { useApiResource } from '@/lib/use-api-resource';
import { formatDateTime } from '@/lib/format';
import { BasicsSection } from './basics-section';
import { EntityList } from './entity-list';
import { ResumeImport } from './resume-import';
import {
  EducationDialog,
  ExperienceDialog,
  ProjectDialog,
  RoleDialog,
  SkillDialog,
} from './dialogs';
import type {
  EducationRow,
  ExperienceRow,
  HistoryRow,
  ProfileData,
  ProjectRow,
  SkillRow,
  TargetRoleRow,
} from './types';

/**
 * My Placement Profile (SRS §17, FR-002 to FR-004).
 *
 * One page, each section its own list with add / edit / delete, so everything
 * the fit engine and the email drafts will later read is in one place the
 * student can see and correct. Every section handles all five data states
 * (UI §48) through `EntityList` and `DataState`.
 */
export function ProfilePage(): React.ReactElement {
  const profile = useApiResource<ProfileData>('/me/profile');
  const summary = useApiResource<ProfileSummary>('/me/profile/summary');
  const skills = useApiResource<SkillRow[]>('/me/skills');
  const projects = useApiResource<ProjectRow[]>('/me/projects');
  const experiences = useApiResource<ExperienceRow[]>('/me/experiences');
  const education = useApiResource<EducationRow[]>('/me/education');
  const roles = useApiResource<TargetRoleRow[]>('/me/target-roles');
  const history = useApiResource<HistoryRow[]>('/me/profile/history?limit=20');

  const [dialog, setDialog] = React.useState<
    | { kind: 'skill'; row: SkillRow | null }
    | { kind: 'project'; row: ProjectRow | null }
    | { kind: 'experience'; row: ExperienceRow | null }
    | { kind: 'education'; row: EducationRow | null }
    | { kind: 'role' }
    | null
  >(null);

  /** Anything that changes the profile refreshes the summary and history too. */
  const refresh = (...lists: { reload: () => void }[]): void => {
    [...lists, summary, history].forEach((l) => l.reload());
  };
  const close = (): void => setDialog(null);

  const unsupported = summary.data?.unsupportedSkillCount ?? 0;

  return (
    <>
      <PageHeader
        title="My Placement Profile"
        subtitle={
          summary.data
            ? `${summary.data.skillCount} skills, ${summary.data.projectCount} projects, ${summary.data.experienceCount} experiences. ${
                unsupported > 0
                  ? `${unsupported} skill${unsupported === 1 ? ' has' : 's have'} nothing backing them up yet.`
                  : 'Everything is backed by something you built.'
              }`
            : 'What the rest of ColdPrep reads from: your fit, your emails and your preparation.'
        }
      />

      <SectionStack>
        <ResumeImport
          onImported={() => refresh(profile, skills, projects, experiences, education)}
        />

        <BasicsSection
          profile={profile.data}
          loading={profile.status === 'loading'}
          onSaved={() => refresh(profile)}
        />

        <EntityList<SkillRow>
          title="Skills"
          iconName="Code"
          status={skills.status}
          rows={skills.data}
          noun="Skill"
          deletePath="/me/skills"
          addLabel="Add skill"
          empty={{
            iconName: 'Code',
            title: 'No skills yet.',
            description:
              'List what you can do, then link each one to something you built so it counts.',
          }}
          onAdd={() => setDialog({ kind: 'skill', row: null })}
          onEdit={(row) => setDialog({ kind: 'skill', row })}
          onChanged={() => refresh(skills)}
          onRetry={skills.reload}
          renderRow={(s) => (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-medium text-text">{s.skill.name}</span>
              <StatusBadge status={PROFICIENCY_LABELS[s.proficiency]} />
              {s.evidence.length === 0 ? (
                <Badge tone="warning">No evidence yet</Badge>
              ) : (
                <span className="text-xs text-text-muted">{s.evidence.length} backing it up</span>
              )}
            </div>
          )}
        />

        <EntityList<ProjectRow>
          title="Projects"
          iconName="Briefcase"
          status={projects.status}
          rows={projects.data}
          noun="Project"
          deletePath="/me/projects"
          addLabel="Add project"
          empty={{
            iconName: 'Briefcase',
            title: 'No projects yet.',
            description:
              'Projects are the strongest evidence you have. Add the ones you would talk about in an interview.',
          }}
          onAdd={() => setDialog({ kind: 'project', row: null })}
          onEdit={(row) => setDialog({ kind: 'project', row })}
          onChanged={() => refresh(projects, skills)}
          onRetry={projects.reload}
          renderRow={(p) => (
            <>
              <p className="text-[13px] font-medium text-text">{p.name}</p>
              {p.description ? (
                <p className="mt-0.5 line-clamp-2 text-xs text-text-secondary">{p.description}</p>
              ) : null}
              {p.stack.length > 0 ? (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {p.stack.map((t) => (
                    <Badge key={t} appearance="outline">
                      {t}
                    </Badge>
                  ))}
                </div>
              ) : null}
              {p.metrics.map((m) => (
                <p key={m} className="mt-1 text-xs text-text-secondary">
                  • {m}
                </p>
              ))}
            </>
          )}
        />

        <EntityList<ExperienceRow>
          title="Experience"
          iconName="Building2"
          status={experiences.status}
          rows={experiences.data}
          noun="Experience"
          deletePath="/me/experiences"
          addLabel="Add experience"
          empty={{
            iconName: 'Building2',
            title: 'No experience yet.',
            description:
              'Internships, research, club leadership, freelance — anything where you did real work.',
          }}
          onAdd={() => setDialog({ kind: 'experience', row: null })}
          onEdit={(row) => setDialog({ kind: 'experience', row })}
          onChanged={() => refresh(experiences, skills)}
          onRetry={experiences.reload}
          renderRow={(x) => (
            <>
              <p className="text-[13px] font-medium text-text">
                {x.role}{' '}
                <span className="font-normal text-text-secondary">at {x.organization}</span>
              </p>
              {x.description ? (
                <p className="mt-0.5 line-clamp-2 text-xs text-text-secondary">{x.description}</p>
              ) : null}
            </>
          )}
        />

        <EntityList<EducationRow>
          title="Education"
          iconName="GraduationCap"
          status={education.status}
          rows={education.data}
          noun="Education"
          deletePath="/me/education"
          addLabel="Add education"
          empty={{
            iconName: 'GraduationCap',
            title: 'No education added.',
            description: 'Your college and any earlier schooling you want shown.',
          }}
          onAdd={() => setDialog({ kind: 'education', row: null })}
          onEdit={(row) => setDialog({ kind: 'education', row })}
          onChanged={() => refresh(education)}
          onRetry={education.reload}
          renderRow={(e) => (
            <>
              <p className="text-[13px] font-medium text-text">{e.institution}</p>
              <p className="text-xs text-text-secondary">
                {[e.degree, e.branch, e.score].filter(Boolean).join(' · ')}
              </p>
            </>
          )}
        />

        <EntityList<TargetRoleRow>
          title="Roles you are targeting"
          iconName="Target"
          status={roles.status}
          rows={roles.data}
          noun="Role"
          deletePath="/me/target-roles"
          addLabel="Add role"
          empty={{
            iconName: 'Target',
            title: 'No target roles yet.',
            description:
              'Tell ColdPrep what you are after so fit scoring knows what to measure against.',
          }}
          onAdd={() => setDialog({ kind: 'role' })}
          onChanged={() => refresh(roles)}
          onRetry={roles.reload}
          renderRow={(r) => (
            <div className="flex items-center gap-2">
              <span className="text-[13px] font-medium text-text">{r.title}</span>
              <Badge appearance="outline">{humanise(r.category)}</Badge>
            </div>
          )}
        />

        <Section
          title="Profile history"
          iconName="Clock"
          description="Every meaningful change, newest first."
        >
          <DataState
            status={history.status}
            data={history.data}
            loading={<SkeletonRows rows={3} withAvatar={false} />}
            empty={{
              iconName: 'Clock',
              title: 'No changes yet.',
              description: 'Edits to your profile show up here as you make them.',
            }}
            error={{ onRetry: history.reload }}
          >
            {(rows) => (
              <ul>
                {rows.map((h) => (
                  <li
                    key={h.id}
                    className="flex items-center gap-3 border-b border-border-subtle px-4 py-2 last:border-b-0"
                  >
                    <span className="flex-1 text-xs text-text">{h.summary}</span>
                    {h.source === 'RESUME_IMPORT' ? (
                      <Badge appearance="outline">From resume</Badge>
                    ) : null}
                    <span className="tabular w-36 text-right text-[11px] text-text-muted">
                      {formatDateTime(new Date(h.createdAt))}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </DataState>
        </Section>
      </SectionStack>

      <SkillDialog
        open={dialog?.kind === 'skill'}
        onOpenChange={(o) => !o && close()}
        editing={dialog?.kind === 'skill' ? dialog.row : null}
        projects={projects.data ?? []}
        experiences={experiences.data ?? []}
        onSaved={() => refresh(skills)}
      />
      <ProjectDialog
        open={dialog?.kind === 'project'}
        onOpenChange={(o) => !o && close()}
        editing={dialog?.kind === 'project' ? dialog.row : null}
        onSaved={() => refresh(projects)}
      />
      <ExperienceDialog
        open={dialog?.kind === 'experience'}
        onOpenChange={(o) => !o && close()}
        editing={dialog?.kind === 'experience' ? dialog.row : null}
        onSaved={() => refresh(experiences)}
      />
      <EducationDialog
        open={dialog?.kind === 'education'}
        onOpenChange={(o) => !o && close()}
        editing={dialog?.kind === 'education' ? dialog.row : null}
        onSaved={() => refresh(education)}
      />
      <RoleDialog
        open={dialog?.kind === 'role'}
        onOpenChange={(o) => !o && close()}
        onSaved={() => refresh(roles)}
      />
    </>
  );
}
