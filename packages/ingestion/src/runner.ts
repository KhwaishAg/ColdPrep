import type { PrismaClient } from '@coldprep/db';
import {
  COMPANY_EXTRACTION_V1,
  LlmError,
  POSTING_EXTRACTION_V1,
  groundCompanyExtraction,
  groundPostingExtraction,
  type LlmPort,
  type PromptDefinition,
} from '@coldprep/ai';
import {
  FIT_BANDS,
  INGEST_TEXT_LIMIT,
  buildSkillIndex,
  hostOf,
  isAtsHost,
  matchSkill,
  type CompanyExtraction,
  type IngestRequest,
  type OpportunityType,
  type PostingExtraction,
} from '@coldprep/shared';
import { FitError, FitRunner } from './fit-runner';
import { sha256 } from './html';
import { isExpired, parseJobPosting, type JobPostingFacts } from './job-posting';
import { findAboutLink, findCareersLink } from './links';
import {
  savePlan,
  type OpportunityPlan,
  type RequirementPlan,
  type SavePlan,
  type SourceRefPlan,
} from './persist';
import type { FetchedPage, SkippedPage, WebFetchPort } from './types';

/** A sentence written for the student (UI 40). Carried to the job record unchanged. */
export class IngestionError extends Error {
  /** Nothing to gain from trying again: the page said no, or there is nothing there. */
  readonly retryable = false;
  constructor(readonly userMessage: string) {
    super(userMessage);
    this.name = 'IngestionError';
  }
}

export interface IngestionDeps {
  db: PrismaClient;
  fetcher: WebFetchPort;
  /** Null when no model is configured. Pages are still read; nothing is extracted. */
  llm: LlmPort | null;
  /** The configured model name, recorded on the audit row. */
  modelName?: string;
  now?: () => Date;
}

export interface IngestionContext {
  userId: string;
  progress(percent: number, message: string): Promise<void>;
  queueJobId?: string | null;
}

export interface IngestionOutcome {
  companyId: string;
  opportunityId?: string;
  result: 'CREATED' | 'UPDATED' | 'UNCHANGED';
  /** One sentence for the student: what happened. */
  message: string;
  /** Things worth knowing: pages skipped, what could not be read. */
  notes: string[];
}

type PageRole = 'HOME' | 'CAREERS' | 'ABOUT' | 'POSTING' | 'PASTED';

interface Doc {
  role: PageRole;
  url: string | null;
  page: FetchedPage | null;
  skipped: SkippedPage | null;
  /** Text as read, before it was cut for the model. */
  text: string;
  title: string | null;
  retrievedAt: Date;
  hash: string | null;
}

const THIN_TEXT = 400;
/** What each page may contribute to the text a model reads (NFR-009). */
const PER_PAGE_LIMIT: Record<PageRole, number> = {
  HOME: 12_000,
  CAREERS: 12_000,
  ABOUT: 6_000,
  POSTING: INGEST_TEXT_LIMIT,
  PASTED: INGEST_TEXT_LIMIT,
};

const SOURCE_FOR_ROLE = {
  HOME: 'COMPANY_WEBSITE',
  ABOUT: 'COMPANY_WEBSITE',
  CAREERS: 'CAREERS_PAGE',
  POSTING: 'JOB_POSTING',
  PASTED: 'USER_PASTED',
} as const;

const GENERIC_FIRST_LABELS = new Set(['www', 'careers', 'jobs', 'join', 'work', 'about']);

/** acme.com for careers.acme.com and www.acme.com, so one company is not two. */
export function companyDomain(host: string | null): string | null {
  if (!host) return null;
  const labels = host.split('.');
  if (labels.length >= 3 && GENERIC_FIRST_LABELS.has(labels[0] ?? '')) labels.shift();
  return labels.join('.');
}

function labelFromDomain(domain: string): string {
  const label = domain.split('.')[0] ?? domain;
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function nameFromTitle(title: string | null, domain: string | null): string | null {
  if (!title) return null;
  const segments = title
    .split(/\s[|–—\-·:]\s/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length === 0) return null;
  const key = (domain ?? '').split('.')[0]?.toLowerCase();
  const match = key ? segments.find((s) => s.toLowerCase().includes(key)) : undefined;
  const chosen = match ?? segments[0] ?? null;
  return chosen && chosen.length <= 80 ? chosen : null;
}

/** The label a model call carries for a page. Quotes and angle brackets would break the fence. */
const safeLabel = (text: string): string => text.replace(/["<>]/g, '').slice(0, 160);

export class CompanyIngestionRunner {
  private readonly now: () => Date;

  constructor(private readonly deps: IngestionDeps) {
    this.now = deps.now ?? (() => new Date());
  }

  async run(input: IngestRequest, ctx: IngestionContext): Promise<IngestionOutcome> {
    const { db } = this.deps;
    const profile = await db.studentProfile.findUnique({
      where: { userId: ctx.userId },
      select: { aiEnabled: true },
    });
    const aiOn = Boolean(this.deps.llm?.isConfigured()) && profile?.aiEnabled !== false;
    const isPasted = input.mode === 'PASTED_COMPANY' || input.mode === 'PASTED_POSTING';
    if (isPasted && !aiOn) {
      throw new IngestionError(
        'Reading pasted text needs the AI service, and it is off or not set up. Turn it on in Settings, or add the details by hand.',
      );
    }

    const notes: string[] = [];
    const named = input.companyId
      ? await db.company.findFirst({
          where: { id: input.companyId, userId: ctx.userId },
          select: { id: true, name: true, domain: true },
        })
      : null;
    if (input.companyId && !named) throw new IngestionError('That company is not here any more.');

    // ---- 1. read the pages ----------------------------------------------------
    const docs = await this.gather(input, ctx, notes);
    const fetched = docs.filter((d) => d.page !== null);

    // ---- 2. nothing new to read? ---------------------------------------------
    const unchanged = await this.unchangedSince(input, ctx.userId, docs, named?.id, aiOn);
    if (unchanged) {
      return {
        companyId: unchanged.companyId,
        opportunityId: unchanged.opportunityId,
        result: 'UNCHANGED',
        message: `Nothing has changed on ${input.mode === 'JOB_URL' ? 'that posting' : 'those pages'} since ${unchanged.since}, so nothing was updated.`,
        notes,
      };
    }

    // ---- 3. read them with the model ------------------------------------------
    const isPosting = input.mode === 'JOB_URL' || input.mode === 'PASTED_POSTING';
    const modelText = this.modelDocs(docs);
    const combined = modelText.map((d) => d.text).join('\n\n');

    const postingFacts = isPosting
      ? parseJobPosting(docs.flatMap((d) => d.page?.meta.jsonLd ?? []))
      : null;

    let companyEx: CompanyExtraction | null = null;
    let postingEx: PostingExtraction | null = null;
    let dropped = 0;
    let companyJobMeta: { promptVersion: string; model: string } | null = null;

    if (aiOn && this.deps.llm) {
      await ctx.progress(
        50,
        isPosting ? 'Reading the requirements...' : 'Pulling out what the pages say...',
      );
      if (isPosting) {
        const text =
          postingFacts?.descriptionText && combined.length < THIN_TEXT
            ? `${combined}\n\n${postingFacts.descriptionText}`
            : combined;
        const result = await this.callLlm(ctx, POSTING_EXTRACTION_V1, 'REQUIREMENT_EXTRACTION', [
          {
            label: 'job posting',
            text,
            sourceUrl: docs[0]?.url ?? undefined,
          },
        ]);
        const grounded = groundPostingExtraction(result.output, text);
        postingEx = grounded.extraction;
        dropped += grounded.droppedCount;
        companyJobMeta = result.meta;
      } else {
        const result = await this.callLlm(
          ctx,
          COMPANY_EXTRACTION_V1,
          'COMPANY_SUMMARY',
          modelText.map((d) => ({
            label: safeLabel(`${d.role.toLowerCase()} page ${d.url ?? 'pasted by the student'}`),
            text: d.text,
            sourceUrl: d.url ?? undefined,
          })),
        );
        const grounded = groundCompanyExtraction(result.output, combined);
        companyEx = grounded.extraction;
        dropped += grounded.droppedCount;
        companyJobMeta = result.meta;
      }
      await ctx.progress(75, 'Checking each detail against the page...');
    } else if (!isPasted) {
      notes.push(
        'The AI service is off or not set up, so only what the pages state outright was saved, with no summary or requirements.',
      );
    }

    // ---- 4. decide who and what this is ---------------------------------------
    const now = this.now();
    const plan = await this.compose({
      input,
      ctx,
      docs,
      fetched,
      named,
      postingFacts,
      companyEx,
      postingEx,
      combined,
      dropped,
      meta: companyJobMeta,
      aiOn,
      now,
      notes,
    });

    await ctx.progress(90, 'Saving what was found...');
    const saved = await savePlan(db, plan);

    const dropNote =
      dropped > 0
        ? `${dropped} detail${dropped === 1 ? '' : 's'} the AI suggested could not be found on the page, so ${dropped === 1 ? 'it was' : 'they were'} left out.`
        : null;
    if (dropNote) notes.push(dropNote);

    // A role is worth knowing your fit for straight away: the rules are free and quick, and the
    // model's sentence waits for the student to ask (step 3.2).
    if (saved.opportunityId) {
      try {
        const fit = await new FitRunner({ db: this.deps.db, llm: null }).run(
          { opportunityId: saved.opportunityId, useAi: false },
          { userId: ctx.userId },
        );
        if (fit.score !== null && fit.band) {
          notes.push(`Your fit: ${FIT_BANDS[fit.band].label}, ${fit.score}% match.`);
        }
      } catch (error) {
        if (error instanceof FitError) {
          notes.push(
            'Add skills, projects or experience to your profile to see how you fit this role.',
          );
        }
      }
    }

    return {
      companyId: saved.companyId,
      opportunityId: saved.opportunityId,
      result: saved.companyCreated || saved.opportunityCreated ? 'CREATED' : 'UPDATED',
      message: this.summarise(plan, saved),
      notes,
    };
  }

  // ===========================================================================
  // reading
  // ===========================================================================

  private async gather(
    input: IngestRequest,
    ctx: IngestionContext,
    notes: string[],
  ): Promise<Doc[]> {
    if (input.mode === 'PASTED_COMPANY' || input.mode === 'PASTED_POSTING') {
      const text = (input.text ?? '').slice(0, INGEST_TEXT_LIMIT);
      return [
        {
          role: 'PASTED',
          url: null,
          page: null,
          skipped: null,
          text,
          title: null,
          retrievedAt: this.now(),
          hash: sha256(text),
        },
      ];
    }

    const url = input.url as string;
    const isCompany = input.mode === 'COMPANY_URL';
    await ctx.progress(5, isCompany ? 'Reading the company page...' : 'Reading the job posting...');
    const first = await this.readPage(url, isCompany ? 'HOME' : 'POSTING', notes);
    if (first.skipped) throw new IngestionError(first.skipped.detail);
    const docs: Doc[] = [first];

    if (isCompany && first.page) {
      const careers = findCareersLink(first.page.meta.links, first.page.finalUrl);
      const about = findAboutLink(first.page.meta.links, first.page.finalUrl);
      if (careers) {
        await ctx.progress(25, 'Reading the careers page...');
        const doc = await this.readPage(careers, 'CAREERS', notes);
        docs.push(doc);
        if (doc.skipped) notes.push(`Careers page skipped: ${doc.skipped.detail}`);
      }
      if (about && about !== careers) {
        await ctx.progress(35, 'Reading the about page...');
        const doc = await this.readPage(about, 'ABOUT', notes);
        docs.push(doc);
        if (doc.skipped) notes.push(`About page skipped: ${doc.skipped.detail}`);
      }
    }
    return docs;
  }

  /** Plain request first; a headless browser only when the page came back nearly empty. */
  private async readPage(url: string, role: PageRole, notes: string[]): Promise<Doc> {
    let outcome = await this.deps.fetcher.fetch({ url });
    if (outcome.status === 'fetched' && outcome.text.length < THIN_TEXT) {
      const rendered = await this.deps.fetcher.fetch({ url, renderJavaScript: true });
      if (rendered.status === 'fetched' && rendered.text.length > outcome.text.length) {
        outcome = rendered;
      } else if (outcome.text.length < THIN_TEXT) {
        notes.push(
          'That page showed very little text. It may need a browser to display its content, so what was read could be incomplete.',
        );
      }
    }
    if (outcome.status === 'skipped') {
      return {
        role,
        url,
        page: null,
        skipped: outcome,
        text: '',
        title: null,
        retrievedAt: outcome.retrievedAt,
        hash: null,
      };
    }
    return {
      role,
      url: outcome.finalUrl,
      page: outcome,
      skipped: null,
      text: outcome.text,
      title: outcome.title,
      retrievedAt: outcome.retrievedAt,
      hash: outcome.contentHash,
    };
  }

  /** What the model is shown: each page cut to its share. */
  private modelDocs(docs: Doc[]): { role: PageRole; url: string | null; text: string }[] {
    return docs
      .filter((d) => d.text.length > 0)
      .map((d) => ({ role: d.role, url: d.url, text: d.text.slice(0, PER_PAGE_LIMIT[d.role]) }));
  }

  /**
   * A link read before, with the same words on it, is not read again (NFR-004).
   * Returns where the earlier read landed, or null when there is anything new.
   */
  private async unchangedSince(
    input: IngestRequest,
    userId: string,
    docs: Doc[],
    namedCompanyId: string | undefined,
    aiOn: boolean,
  ): Promise<{ companyId: string; opportunityId?: string; since: string } | null> {
    const { db } = this.deps;
    const first = docs[0];
    if (!first?.page || !first.hash) return null;

    if (input.mode === 'COMPANY_URL') {
      const hash = sha256(
        docs
          .map((d) => d.hash ?? '')
          .sort()
          .join(':'),
      );
      const domain = isAtsHost(first.page.finalUrl)
        ? null
        : companyDomain(hostOf(first.page.finalUrl));
      const company = namedCompanyId
        ? await db.company.findFirst({
            where: { id: namedCompanyId, userId },
            select: { id: true },
          })
        : domain
          ? await db.company.findFirst({ where: { userId, domain }, select: { id: true } })
          : null;
      if (!company) return null;
      const latest = await db.companySnapshot.findFirst({
        where: { companyId: company.id, userId },
        orderBy: { retrievedAt: 'desc' },
        select: { data: true, retrievedAt: true },
      });
      const data = (latest?.data ?? {}) as { contentHash?: string; aiUsed?: boolean };
      if (latest && data.contentHash === hash && (!aiOn || data.aiUsed)) {
        return { companyId: company.id, since: formatDay(latest.retrievedAt) };
      }
      return null;
    }

    if (input.mode === 'JOB_URL') {
      const opp = await db.opportunity.findFirst({
        where: { userId, sourceUrl: first.page.finalUrl },
        select: { id: true, companyId: true, requirements: { select: { id: true }, take: 1 } },
      });
      if (!opp) return null;
      const ref = await db.sourceReference.findFirst({
        where: {
          userId,
          url: first.page.finalUrl,
          contentHash: first.hash,
          companyId: opp.companyId,
        },
        orderBy: { retrievedAt: 'desc' },
        select: { retrievedAt: true },
      });
      if (!ref || (aiOn && opp.requirements.length === 0)) return null;
      return { companyId: opp.companyId, opportunityId: opp.id, since: formatDay(ref.retrievedAt) };
    }
    return null;
  }

  // ===========================================================================
  // the model, with an audit row
  // ===========================================================================

  private async callLlm<T>(
    ctx: IngestionContext,
    prompt: PromptDefinition<T>,
    kind: 'COMPANY_SUMMARY' | 'REQUIREMENT_EXTRACTION',
    untrusted: { label: string; text: string; sourceUrl?: string }[],
  ): Promise<{ output: T; meta: { promptVersion: string; model: string } }> {
    const llm = this.deps.llm as LlmPort;
    const model = this.deps.modelName ?? 'unknown';
    const promptVersion = `${prompt.id}@${prompt.version}`;
    const row = await this.deps.db.aIJob.create({
      data: {
        userId: ctx.userId,
        kind,
        status: 'RUNNING',
        provider: llm.provider,
        model,
        promptVersion,
        queueJobId: ctx.queueJobId ?? null,
        subjectType: 'Company',
        startedAt: new Date(),
      },
    });
    try {
      const result = await llm.complete({
        kind,
        promptId: prompt.id,
        promptVersion: prompt.version,
        variables: {},
        grounding: [],
        untrustedContext: untrusted,
        outputSchema: prompt.outputSchema,
      });
      await this.deps.db.aIJob.update({
        where: { id: row.id },
        data: {
          status: 'SUCCEEDED',
          promptDigest: result.meta.promptDigest,
          inputTokens: result.meta.inputTokens,
          outputTokens: result.meta.outputTokens,
          latencyMs: result.meta.latencyMs,
          attempts: result.meta.attempts,
          finishedAt: new Date(),
        },
      });
      return { output: result.output, meta: { promptVersion, model } };
    } catch (error) {
      await this.deps.db.aIJob.update({
        where: { id: row.id },
        data: {
          status: 'FAILED',
          failureReason: error instanceof LlmError ? error.userMessage : 'That did not finish.',
          finishedAt: new Date(),
        },
      });
      // A sentence for the student, not a provider payload (NFR-013).
      if (error instanceof LlmError) {
        throw Object.assign(new Error(error.userMessage), {
          userMessage: error.userMessage,
          retryable: error.retryable,
        });
      }
      throw error;
    }
  }

  // ===========================================================================
  // deciding what was found
  // ===========================================================================

  private async compose(args: {
    input: IngestRequest;
    ctx: IngestionContext;
    docs: Doc[];
    fetched: Doc[];
    named: { id: string; name: string; domain: string | null } | null;
    postingFacts: JobPostingFacts | null;
    companyEx: CompanyExtraction | null;
    postingEx: PostingExtraction | null;
    combined: string;
    dropped: number;
    meta: { promptVersion: string; model: string } | null;
    aiOn: boolean;
    now: Date;
    notes: string[];
  }): Promise<SavePlan> {
    const { input, ctx, docs, named, postingFacts, companyEx, postingEx, now, notes } = args;
    const first = docs[0] as Doc;
    const firstPage = first.page;
    const isPosting = input.mode === 'JOB_URL' || input.mode === 'PASTED_POSTING';

    // ---- who ------------------------------------------------------------------
    const pageHost = firstPage ? hostOf(firstPage.finalUrl) : null;
    const pageIsEmployer = Boolean(firstPage) && !isAtsHost(firstPage?.finalUrl ?? '');
    const employerHost =
      postingFacts?.employerUrl && !isAtsHost(postingFacts.employerUrl)
        ? hostOf(postingFacts.employerUrl)
        : null;
    const domain =
      named?.domain ??
      companyDomain(
        input.mode === 'COMPANY_URL'
          ? pageIsEmployer
            ? pageHost
            : null
          : (employerHost ?? (pageIsEmployer ? pageHost : null)),
      );
    const siteName = firstPage?.meta.siteName ?? null;
    const name =
      named?.name ??
      input.companyName ??
      (isPosting ? (postingFacts?.employerName ?? postingEx?.companyName) : companyEx?.name) ??
      siteName ??
      (pageIsEmployer ? nameFromTitle(first.title, domain) : null) ??
      (domain ? labelFromDomain(domain) : null);
    if (!name) {
      throw new IngestionError(
        'I could not tell which company this is. Type the company name and try again.',
      );
    }

    // ---- sources --------------------------------------------------------------
    const quote = companyEx?.summaryQuote ?? '';
    const refs: SourceRefPlan[] = docs.map((d, i) => ({
      key: `${d.role}-${i}`,
      url: d.url,
      title: d.title,
      source: SOURCE_FOR_ROLE[d.role],
      excerpt:
        quote && d.text.toLowerCase().includes(quote.toLowerCase().slice(0, 60)) ? quote : null,
      retrievedAt: d.retrievedAt,
      confidence: d.skipped ? 'LOW' : d.role === 'PASTED' ? 'MEDIUM' : 'HIGH',
      contentHash: d.hash,
      fetchSkipped: d.skipped !== null,
      skipReason: d.skipped?.reason ?? null,
    }));

    const careersDoc = docs.find((d) => d.role === 'CAREERS' && d.page);
    const origin = firstPage && pageIsEmployer ? new URL(firstPage.finalUrl).origin : undefined;
    const identity: SavePlan['identity'] = {
      name,
      domain,
      websiteUrl:
        input.mode === 'COMPANY_URL' && origin ? origin : domain ? `https://${domain}` : undefined,
      careersUrl: careersDoc?.url ?? undefined,
      logoUrl: pageIsEmployer
        ? (firstPage?.meta.logoUrl ?? undefined)
        : (postingFacts?.employerLogo ?? undefined),
      // The page's own description, in the page's own words; the AI summary stays on the snapshot.
      description:
        input.mode === 'COMPANY_URL' ? (firstPage?.meta.description ?? undefined) : undefined,
      headquarters: companyEx?.headquarters,
      sizeLabel: companyEx?.sizeLabel,
    };

    const dataSource = SOURCE_FOR_ROLE[first.role];
    const aiUsed = Boolean(companyEx || postingEx);
    const companyConfidence: 'LOW' | 'MEDIUM' | 'HIGH' =
      input.mode === 'PASTED_COMPANY' || input.mode === 'PASTED_POSTING'
        ? 'MEDIUM'
        : companyEx?.summary
          ? 'HIGH'
          : 'LOW';

    // ---- the snapshot (a company read, not a posting) ---------------------------
    let snapshot: SavePlan['snapshot'];
    if (!isPosting) {
      const openRoles = companyEx?.openRoles ?? [];
      const hash = sha256(
        docs
          .map((d) => d.hash ?? '')
          .sort()
          .join(':'),
      );
      snapshot = {
        summary: companyEx?.summary || null,
        isAiGenerated: Boolean(companyEx?.summary),
        promptVersion: args.meta?.promptVersion ?? null,
        modelVersion: args.meta?.model ?? null,
        confidence: companyConfidence,
        // Only a role the pages themselves present as open counts (SRS 2.5).
        hiringSignalFound: openRoles.length > 0,
        retrievedAt: now,
        data: {
          contentHash: hash,
          aiUsed,
          mode: input.mode,
          pages: docs.map((d) => ({
            url: d.url,
            role: d.role,
            skipped: d.skipped?.reason ?? null,
          })),
          industry: companyEx?.industry ?? null,
          products: companyEx?.products ?? [],
          technologies: companyEx?.technologies ?? [],
          locations: companyEx?.locations ?? [],
          openRoles,
          summaryQuote: companyEx?.summaryQuote ?? null,
          droppedUngrounded: args.dropped,
        },
      };
    }

    // ---- the role ---------------------------------------------------------------
    let opportunity: OpportunityPlan | undefined;
    if (isPosting) {
      const index = buildSkillIndex(
        await this.deps.db.skill.findMany({
          select: { id: true, slug: true, name: true, aliases: true },
        }),
      );
      const fallbackTitle = (first.text.split('\n').find((l) => l.trim().length > 0) ?? '')
        .replace(/^#\s*/, '')
        .trim()
        .slice(0, 120);
      const title =
        postingFacts?.title ??
        postingEx?.title ??
        (input.mode === 'JOB_URL' ? nameFromTitle(first.title, domain) : null) ??
        (fallbackTitle || null);
      if (!title) {
        throw new IngestionError('I could not find the role title in that posting.');
      }
      if (!postingFacts?.title && !postingEx?.title) {
        notes.push(`The role title was taken from the page heading (“${title}”). Check it.`);
      }

      const explicitType = input.opportunityType ?? postingFacts?.type ?? postingEx?.type;
      const type: OpportunityType =
        explicitType ?? (/intern/i.test(title) ? 'INTERNSHIP' : 'FULL_TIME');
      if (!explicitType) {
        notes.push(
          `The posting did not say what kind of role it is, so it was filed as ${type === 'INTERNSHIP' ? 'an internship' : 'full-time'}.`,
        );
      }

      const requirements: RequirementPlan[] = (postingEx?.requirements ?? []).map((req) => {
        const skill = req.kind === 'SKILL' ? matchSkill(req.label, index) : null;
        return {
          rawText: req.rawText,
          label: skill?.name ?? req.label,
          kind: req.kind,
          isMandatory: req.isMandatory,
          minYears: req.minYears,
          skillId: skill?.id ?? null,
          confidence: first.role === 'PASTED' ? 'MEDIUM' : 'HIGH',
        };
      });

      // An open role needs a posting that says so (SRS 2.5). A page we read says nothing about whether it is still open.
      const status: OpportunityPlan['status'] = postingFacts
        ? isExpired(postingFacts, now)
          ? 'CLOSED'
          : 'OPEN'
        : 'UNKNOWN';

      opportunity = {
        title,
        type,
        status,
        workMode: postingFacts?.workMode ?? postingEx?.workMode ?? 'UNKNOWN',
        location: postingFacts?.location ?? postingEx?.location,
        description: postingEx?.summary || undefined,
        descriptionRaw: (postingFacts?.descriptionText ?? first.text).slice(0, INGEST_TEXT_LIMIT),
        stipendText: postingFacts?.salaryText ?? postingEx?.stipendText,
        ctcText: postingEx?.ctcText,
        applyUrl:
          postingFacts?.applyUrl ??
          (input.mode === 'JOB_URL' ? (first.url ?? undefined) : undefined),
        sourceUrl: input.mode === 'JOB_URL' ? (first.url ?? undefined) : undefined,
        postedAt: postingFacts?.datePosted,
        closesAt: postingFacts?.validThrough,
        source: dataSource,
        confidence: postingFacts ? 'HIGH' : first.role === 'PASTED' ? 'MEDIUM' : 'MEDIUM',
        requirements,
        refKey: refs[0]?.key ?? 'POSTING-0',
      };
      if (postingFacts && status === 'CLOSED') {
        notes.push('The posting says it closed, so the role is marked closed.');
      }
      if (!postingEx && args.aiOn === false) {
        notes.push('The AI service is off, so requirements were not read from the posting.');
      }
    }

    return {
      userId: ctx.userId,
      now,
      companyId: named?.id,
      identity,
      companySource: { source: dataSource, url: first.url, confidence: companyConfidence },
      snapshot,
      refs,
      opportunity,
    };
  }

  private summarise(
    plan: SavePlan,
    saved: {
      companyCreated: boolean;
      opportunityCreated: boolean;
      requirements: number;
      mappedSkills: number;
    },
  ): string {
    const name = plan.identity.name;
    if (plan.opportunity) {
      const reqs =
        saved.requirements > 0
          ? ` with ${saved.requirements} requirement${saved.requirements === 1 ? '' : 's'}`
          : '';
      const verb = saved.opportunityCreated ? 'Added' : 'Updated';
      const where = saved.companyCreated ? ` at ${name}, a new company` : ` at ${name}`;
      return `${verb} ${plan.opportunity.title}${where}${reqs}.`;
    }
    return saved.companyCreated
      ? `Added ${name} from what its pages say.`
      : `Updated ${name} with what its pages say now.`;
  }
}

function formatDay(date: Date): string {
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
