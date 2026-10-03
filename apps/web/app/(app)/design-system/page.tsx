'use client';

import * as React from 'react';
import {
  APPLICATION_STAGES,
  CALENDAR_CATEGORY_LABELS,
  CALENDAR_EVENT_CATEGORIES,
  CONFIDENCE_LABELS,
  CONFIDENCE_LEVELS,
  STAGE_LABELS,
  TASK_PRIORITIES,
  TASK_PRIORITY_LABELS,
} from '@coldprep/shared';
import { PageHeader } from '@/components/layout/page-header';
import { Section, SectionRow, SectionStack } from '@/components/layout/section';
import { Button } from '@/components/ui/button';
import { Badge, Kbd } from '@/components/ui/badge';
import { Input, Textarea } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { StatusBadge, StatusInline } from '@/components/shared/status-badge';
import { CompanyAvatar } from '@/components/shared/company-avatar';
import { Metric, MetricStrip, ProgressBar } from '@/components/shared/metric';
import { EmptyState } from '@/components/shared/empty-state';
import { ErrorState, OfflineState } from '@/components/shared/data-state';
import { SkeletonChart, SkeletonMetrics, SkeletonRows } from '@/components/shared/skeleton';
import { AiMark, AiSuggestionActions, AiSurface } from '@/components/ai/ai-mark';
import { toast } from '@/components/shared/toaster';

/**
 * The design-system reference.
 *
 * Not a product screen — it is how the Phase 0 exit condition gets checked by
 * eye. Every primitive the design system ships appears here once, so switching
 * the theme or resizing the window shows immediately whether a token, a tone or
 * a state is wrong. It is reachable by URL and is deliberately not in the
 * sidebar; the deviation is noted in docs/DECISIONS.md.
 */
export default function DesignSystemPage(): React.ReactElement {
  return (
    <>
      <PageHeader
        title="Design system"
        subtitle="Every component the product is built from, in one place. Switch the theme and resize the window — anything that breaks, breaks here first."
        actions={
          <Button size="sm" onClick={() => toast.success('Application added')}>
            Fire a toast
          </Button>
        }
      />

      <SectionStack>
        <Section title="Colour tokens" iconName="Target" padded description="UI 3 and UI 4.">
          <div className="flex flex-col gap-4">
            <Swatches
              label="Surfaces"
              items={[
                ['Background', 'bg-bg'],
                ['Surface', 'bg-surface'],
                ['Secondary', 'bg-surface-2'],
                ['Elevated', 'bg-surface-3'],
                ['Border', 'bg-border'],
              ]}
            />
            <Swatches
              label="Actions"
              items={[
                ['Primary', 'bg-primary'],
                ['Accent', 'bg-accent'],
                ['Tertiary', 'bg-tertiary'],
                ['Accent surface', 'bg-accent-surface'],
                ['AI surface', 'bg-ai-surface'],
              ]}
            />
            <Swatches
              label="Status"
              items={[
                ['Success', 'bg-success'],
                ['Warning', 'bg-warning'],
                ['Danger', 'bg-danger'],
              ]}
            />
          </div>
        </Section>

        <Section
          title="Typography"
          iconName="FileText"
          padded
          description="UI 5. Weight 800 is reserved for page headings and appears nowhere else."
        >
          <div className="flex flex-col gap-3">
            <p className="text-xl font-extrabold tracking-tight">800 — page heading</p>
            <p className="text-base font-semibold">600 — section heading and buttons</p>
            <p className="text-sm font-medium">500 — labels</p>
            <p className="text-sm">400 — body copy, which is most of the product</p>
            <p className="tabular text-[28px] leading-8 font-bold text-text">
              700 — 128 metrics 4.09
            </p>
            <p className="eyebrow">Eyebrow label above a group</p>
          </div>
        </Section>

        <Section title="Buttons" iconName="CheckSquare" padded>
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary">Primary</Button>
              <Button variant="secondary">Secondary</Button>
              <Button variant="ghost">Ghost</Button>
              <Button variant="danger">Danger</Button>
              <Button variant="link">Link</Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm">Small</Button>
              <Button size="md">Medium</Button>
              <Button size="lg">Large</Button>
              <Button disabled>Disabled</Button>
            </div>
          </div>
        </Section>

        <Section title="Inputs" iconName="Search" padded description="UI 31: 40–44px high.">
          <div className="grid gap-3 md:grid-cols-2">
            <Input placeholder="Company name" aria-label="Company name" />
            <Input placeholder="Invalid field" aria-label="Invalid field" aria-invalid />
            <Input placeholder="Disabled" aria-label="Disabled" disabled />
            <div className="flex items-center gap-2">
              <span className="text-xs text-text-secondary">Shortcut</span>
              <Kbd>Ctrl</Kbd>
              <Kbd>K</Kbd>
            </div>
            <Textarea
              placeholder="A short note about this company..."
              aria-label="Note"
              className="md:col-span-2"
            />
          </div>
        </Section>

        <Section
          title="Status"
          iconName="Info"
          padded
          description="UI 46: colour never travels alone. Every one of these carries an icon and a label."
        >
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <span className="eyebrow">Application stages</span>
              <div className="flex flex-wrap gap-1.5">
                {APPLICATION_STAGES.map((stage) => (
                  <StatusBadge key={stage} status={STAGE_LABELS[stage]} />
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="eyebrow">Event categories — UI 23 fixes these colours</span>
              <div className="flex flex-wrap gap-1.5">
                {CALENDAR_EVENT_CATEGORIES.map((category) => (
                  <StatusBadge key={category} status={CALENDAR_CATEGORY_LABELS[category]} />
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="eyebrow">Priority and confidence</span>
              <div className="flex flex-wrap gap-1.5">
                {TASK_PRIORITIES.map((priority) => (
                  <StatusBadge key={priority} status={TASK_PRIORITY_LABELS[priority]} />
                ))}
                {CONFIDENCE_LEVELS.map((level) => (
                  <StatusBadge key={level} status={CONFIDENCE_LABELS[level]} />
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="eyebrow">Inline form, and plain badges</span>
              <div className="flex flex-wrap items-center gap-3">
                <StatusInline status={STAGE_LABELS.TECHNICAL_INTERVIEW} />
                <StatusInline status={STAGE_LABELS.OFFER} />
                <Badge>Eligible</Badge>
                <Badge appearance="outline">Internship</Badge>
                <Badge tone="warning">Closes Friday</Badge>
              </div>
            </div>
          </div>
        </Section>

        <Section
          title="Company avatars"
          iconName="Building2"
          padded
          description="UI 33: the real logo where there is one, otherwise initials. Never a random placeholder."
        >
          <div className="flex flex-wrap items-center gap-4">
            {['Amazon', 'Microsoft', 'Google', 'Epsilon', 'ZS Associates'].map((name) => (
              <div key={name} className="flex items-center gap-2">
                <CompanyAvatar name={name} />
                <span className="text-[13px] text-text">{name}</span>
              </div>
            ))}
          </div>
        </Section>

        <Section
          title="Metrics"
          iconName="ChartNoAxesColumn"
          description="UI 5: large but elegant, with tabular figures so a column stays aligned."
        >
          <div className="p-4">
            <MetricStrip>
              <Metric label="Applications" value={24} hint="12 on-campus, 12 off" />
              <Metric label="Response rate" value="38" unit="%" hint="9 of 24 replied" />
              <Metric label="Interviews" value={6} hint="2 this week" />
              <Metric
                label="Readiness"
                value={72}
                unit="/ 100"
                provenance="AI_ESTIMATED"
                hint="From your progress and history"
              />
            </MetricStrip>
          </div>
          <SectionRow className="flex-col items-stretch gap-3">
            <ProgressBar label="Data structures & algorithms" value={68} />
            <ProgressBar label="SQL" value={35} toneClass="bg-tone-assessment" />
            <ProgressBar label="System design" value={12} toneClass="bg-tone-warning" />
          </SectionRow>
        </Section>

        <Section
          title="AI language"
          iconName="Sparkles"
          padded
          description="UI 39: a sparkle and a tinted surface. That is the whole visual identity."
        >
          <div className="flex flex-col gap-3">
            <AiSurface
              label="AI suggestion"
              meta="From this reply · medium confidence"
              action={<AiSuggestionActions />}
            >
              <p className="text-[13px] leading-relaxed text-text">
                This looks like an interview invitation. Move this application to{' '}
                <span className="font-medium">Technical interview</span>?
              </p>
            </AiSurface>
            <div className="flex items-center gap-3">
              <AiMark />
              <AiMark label="Estimated" size="xs" />
            </div>
          </div>
        </Section>

        <Section
          title="Data states"
          iconName="Inbox"
          description="UI 48: all five, on every page. UI 36 and UI 37 set what empty and loading look like."
        >
          <div className="grid divide-y divide-border lg:grid-cols-2 lg:divide-x lg:divide-y-0">
            <div>
              <div className="border-b border-border-subtle px-4 py-2">
                <span className="eyebrow">Loading</span>
              </div>
              <SkeletonRows rows={3} />
              <div className="border-t border-border-subtle">
                <SkeletonMetrics count={2} />
              </div>
              <SkeletonChart />
            </div>

            <div className="grid divide-y divide-border-subtle">
              <div>
                <div className="border-b border-border-subtle px-4 py-2">
                  <span className="eyebrow">Empty</span>
                </div>
                <EmptyState
                  iconName="Briefcase"
                  title="No applications yet."
                  description="Your placement pipeline starts here."
                  action={{ label: 'Add your first application' }}
                />
              </div>
              <div>
                <div className="border-b border-border-subtle px-4 py-2">
                  <span className="eyebrow">Error</span>
                </div>
                <ErrorState onRetry={() => toast.error("Couldn't sync Gmail. Try again.")} />
              </div>
              <div>
                <div className="border-b border-border-subtle px-4 py-2">
                  <span className="eyebrow">Offline</span>
                </div>
                <OfflineState />
              </div>
            </div>
          </div>
        </Section>

        <Section
          title="Surfaces"
          iconName="Briefcase"
          padded
          description="A section is the default container. A plain card is for the few places that need one."
        >
          <div className="grid gap-3 md:grid-cols-3">
            <Card className="p-4">
              <p className="text-[13px] font-medium text-text">Card</p>
              <p className="mt-1 text-xs text-text-secondary">1px border, 11px radius.</p>
            </Card>
            <Card interactive className="p-4">
              <p className="text-[13px] font-medium text-text">Interactive card</p>
              <p className="mt-1 text-xs text-text-secondary">The whole surface is the target.</p>
            </Card>
            <Card className="bg-surface-2 p-4">
              <p className="text-[13px] font-medium text-text">Secondary surface</p>
              <p className="mt-1 text-xs text-text-secondary">For insets, not for nesting cards.</p>
            </Card>
          </div>
        </Section>
      </SectionStack>
    </>
  );
}

function Swatches({
  label,
  items,
}: {
  label: string;
  items: readonly (readonly [string, string])[];
}): React.ReactElement {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="eyebrow">{label}</span>
      <div className="flex flex-wrap gap-2">
        {items.map(([name, className]) => (
          <div key={name} className="flex w-28 flex-col gap-1">
            <div className={`h-10 rounded-control border border-border ${className}`} />
            <span className="text-[11px] text-text-secondary">{name}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
