'use client';

import * as React from 'react';
import {
  ClipboardPaste,
  CircleAlert,
  FileText,
  Gauge,
  Globe,
  Link2,
  RefreshCw,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import { formatDateTime } from '@/lib/format';
import { Section, SectionRow } from '@/components/layout/section';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { AiSurface } from '@/components/ai/ai-mark';
import { EmptyState } from '@/components/shared/empty-state';

export type Confidence = 'LOW' | 'MEDIUM' | 'HIGH' | 'CONFIRMED';

export interface SourceRow {
  id: string;
  url: string | null;
  title: string | null;
  source: string;
  excerpt: string | null;
  retrievedAt: string;
  confidence: Confidence;
  fetchSkipped: boolean;
  skipReason: string | null;
  snapshotId: string | null;
  isDemo: boolean;
}

export interface IntelligenceData {
  latest: {
    id: string;
    summary: string | null;
    isAiGenerated: boolean;
    promptVersion: string | null;
    modelVersion: string | null;
    retrievedAt: string;
    confidence: Confidence;
    hiringSignalFound: boolean;
    isDemo: boolean;
    data: {
      industry?: string | null;
      products?: string[];
      technologies?: string[];
      locations?: string[];
      openRoles?: { title: string; quote: string }[];
      droppedUngrounded?: number;
    };
  } | null;
  history: { id: string; retrievedAt: string; hiringSignalFound: boolean }[];
  sources: SourceRow[];
}

const CONFIDENCE: Record<Confidence, { label: string; hint: string; icon: React.ElementType }> = {
  CONFIRMED: { label: 'Confirmed by you', hint: 'You checked this yourself.', icon: UserRound },
  HIGH: { label: 'High confidence', hint: 'Found on the page as written.', icon: ShieldCheck },
  MEDIUM: { label: 'Medium confidence', hint: 'Partly from pasted or indirect text.', icon: Gauge },
  LOW: { label: 'Low confidence', hint: 'Little to go on. Check it yourself.', icon: CircleAlert },
};

export function ConfidenceBadge({ level }: { level: Confidence }): React.ReactElement {
  const c = CONFIDENCE[level];
  const Icon = c.icon;
  return (
    <Badge appearance="outline" title={c.hint}>
      <Icon aria-hidden />
      {c.label}
    </Badge>
  );
}

const SOURCE_LABEL: Record<string, { label: string; icon: React.ElementType }> = {
  COMPANY_WEBSITE: { label: 'Company website', icon: Globe },
  CAREERS_PAGE: { label: 'Careers page', icon: Link2 },
  JOB_POSTING: { label: 'Job posting', icon: FileText },
  USER_PASTED: { label: 'Pasted by you', icon: ClipboardPaste },
  USER_ENTERED: { label: 'Entered by you', icon: UserRound },
  PUBLIC_API: { label: 'Public data', icon: Globe },
  CAMPUS_NOTICE: { label: 'Campus notice', icon: FileText },
};

const SKIP_REASON: Record<string, string> = {
  ROBOTS_DISALLOWED: 'The site asks automated tools not to read this page.',
  HOST_NOT_PERMITTED: 'ColdPrep does not read this kind of page.',
  NOT_HTML: 'Not a web page ColdPrep can read.',
  TOO_LARGE: 'Too large to read.',
  TIMEOUT: 'The site took too long to answer.',
  HTTP_ERROR: 'The page could not be opened.',
  UNREACHABLE: 'The site could not be reached.',
  BROWSER_UNAVAILABLE: 'Needs a browser to show its content.',
};

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

function Chips({ label, items }: { label: string; items: string[] }): React.ReactElement | null {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
      <span className="w-24 shrink-0 text-xs text-text-muted">{label}</span>
      <ul className="flex flex-1 flex-wrap gap-1.5">
        {items.map((item) => (
          <li key={item}>
            <Badge appearance="outline">{item}</Badge>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * What ColdPrep has read about a company, and where each part came from
 * (FR-020, FR-021, UI 19).
 *
 * The summary is the model's own words, so it sits on the AI surface with its
 * retrieval date and confidence. The facts around it (technologies, places,
 * roles) were each found on the page, and the line about hiring says only what
 * the pages said when they were read: it never says a company *is* hiring.
 */
export function CompanyAbout({
  note,
  noteIsOwn,
  data,
  websiteUrl,
  onRead,
}: {
  note: string | null;
  noteIsOwn: boolean;
  data: IntelligenceData | null;
  websiteUrl: string | null;
  onRead: () => void;
}): React.ReactElement {
  const latest = data?.latest ?? null;
  const read = latest ? new Date(latest.retrievedAt) : null;

  return (
    <Section
      title="About"
      iconName="Info"
      description="What the company's own pages say, with where each part was read."
      action={
        <Button size="sm" variant="ghost" onClick={onRead}>
          <RefreshCw className="size-3.5" aria-hidden />
          {websiteUrl
            ? latest
              ? 'Read its website again'
              : 'Read its website'
            : 'Add from a link'}
        </Button>
      }
    >
      {note ? (
        <div className="border-b border-border-subtle px-4 py-3.5 last:border-b-0">
          <p className="text-[13px] leading-relaxed text-text">{note}</p>
          <p className="mt-1 text-[11px] text-text-muted">
            {noteIsOwn ? 'Your note.' : 'From the page’s own description.'}
          </p>
        </div>
      ) : null}

      {latest && read ? (
        <div className="flex flex-col gap-3 px-4 py-3.5">
          {latest.summary ? (
            <AiSurface
              label="AI summary"
              meta={`${latest.isDemo ? 'Demo data · ' : ''}Read ${formatDateTime(read)}`}
              action={<ConfidenceBadge level={latest.confidence} />}
            >
              <p className="text-[13px] leading-relaxed text-text">{latest.summary}</p>
              {latest.data.industry ? (
                <p className="mt-1.5 text-xs text-text-secondary">
                  Industry (AI’s label): {latest.data.industry}
                </p>
              ) : null}
            </AiSurface>
          ) : (
            <p className="text-xs text-text-muted">
              No summary could be written from the pages that were read {formatDateTime(read)}.
            </p>
          )}

          <div className="flex flex-col gap-2">
            <Chips label="Technologies" items={latest.data.technologies ?? []} />
            <Chips label="Products" items={latest.data.products ?? []} />
            <Chips label="Places" items={latest.data.locations ?? []} />
          </div>

          <p className="text-xs leading-relaxed text-text-secondary">
            {latest.hiringSignalFound
              ? `Its pages listed ${(latest.data.openRoles ?? []).map((r) => r.title).join(', ')} when they were read on ${formatDateTime(read)}. Check the careers page before you rely on it.`
              : `No open roles were listed on the pages read on ${formatDateTime(read)}. That does not mean they are not hiring.`}
          </p>

          {latest.data.droppedUngrounded ? (
            <p className="text-[11px] text-text-muted">
              {latest.data.droppedUngrounded} detail
              {latest.data.droppedUngrounded === 1 ? '' : 's'} the AI suggested could not be found
              on the pages, so {latest.data.droppedUngrounded === 1 ? 'it was' : 'they were'} left
              out.
            </p>
          ) : null}
        </div>
      ) : !note ? (
        <EmptyState
          iconName="Globe"
          title="Nothing has been read for this company yet."
          description="Give ColdPrep its website and it reads the page, its careers page and its about page, then notes what it found and where."
          action={{ label: websiteUrl ? 'Read its website' : 'Add from a link', onClick: onRead }}
        />
      ) : null}
    </Section>
  );
}

/** Every page behind the facts above: where, when, how far to trust it, and what was skipped. */
export function CompanySources({ sources }: { sources: SourceRow[] }): React.ReactElement | null {
  if (sources.length === 0) return null;
  return (
    <Section
      title="Sources"
      iconName="Globe"
      meta={String(sources.length)}
      description="Where ColdPrep read this, and when. Pages move on, so check anything that matters."
    >
      {sources.map((s) => {
        const meta = SOURCE_LABEL[s.source] ?? SOURCE_LABEL.COMPANY_WEBSITE!;
        const Icon = meta.icon;
        return (
          <SectionRow key={s.id} className="items-start">
            <Icon className="mt-0.5 size-4 shrink-0 text-text-muted" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium text-text">
                {s.url ? (
                  <a
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:underline"
                  >
                    {s.title || hostOf(s.url)}
                  </a>
                ) : (
                  (s.title ?? meta.label)
                )}
              </p>
              <p className="text-xs text-text-secondary">
                {meta.label}
                {s.url ? ` · ${hostOf(s.url)}` : ''} · read{' '}
                {formatDateTime(new Date(s.retrievedAt))}
              </p>
              {s.fetchSkipped ? (
                <p className="mt-0.5 flex items-center gap-1 text-xs text-tone-warning">
                  <CircleAlert className="size-3 shrink-0" aria-hidden />
                  Skipped. {SKIP_REASON[s.skipReason ?? ''] ?? 'It could not be read.'}
                </p>
              ) : null}
            </div>
            {s.isDemo ? <Badge appearance="outline">Demo</Badge> : null}
            {s.fetchSkipped ? null : <ConfidenceBadge level={s.confidence} />}
          </SectionRow>
        );
      })}
    </Section>
  );
}
