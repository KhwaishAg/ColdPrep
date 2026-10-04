import { Processor } from '@nestjs/bullmq';
import { QUEUE_NAMES, QUEUE_POLICIES, type IngestRequest } from '@coldprep/shared';
import { createLlm, type LlmPort } from '@coldprep/ai';
import { CompanyIngestionRunner, HttpWebFetcher, PlaywrightRenderer } from '@coldprep/ingestion';
import { BaseProcessor, type EnvelopedJob, type JobOutcome } from './base.processor';
import { JobRecordService } from '../job-record.service';
import { workerEnv } from '../config';

interface IngestJobData {
  request: IngestRequest;
}

const USER_AGENT = 'ColdPrepBot/0.1 (+personal placement tool; reads pages its user asks for)';

/**
 * FR-020, FR-021, FR-022. Reads the pages a student asked for, extracts what they
 * say, and stores each fact with its source. Fetched text is untrusted input
 * (SRS 8): it reaches the model only inside a fenced document, and what comes
 * back is checked against the page before anything is kept.
 *
 * A fresh fetcher per job: robots.txt answers are remembered for one read, not
 * for the life of the process.
 */
@Processor(QUEUE_NAMES.companyIngestion, {
  concurrency: QUEUE_POLICIES[QUEUE_NAMES.companyIngestion].concurrency,
})
export class CompanyIngestionProcessor extends BaseProcessor<IngestJobData> {
  private readonly llm: LlmPort | null;

  constructor(jobRecords: JobRecordService) {
    super(jobRecords, QUEUE_NAMES.companyIngestion);
    const env = workerEnv();
    this.llm = createLlm({
      provider: env.LLM_PROVIDER,
      apiKey: env.LLM_API_KEY,
      model: env.LLM_MODEL,
      baseUrl: env.LLM_BASE_URL,
    });
  }

  protected startMessage(job: EnvelopedJob<IngestJobData>): string {
    return job.data.request.mode === 'JOB_URL'
      ? 'Reading the job posting...'
      : 'Reading the company page...';
  }

  protected async handle(job: EnvelopedJob<IngestJobData>): Promise<JobOutcome> {
    const env = workerEnv();
    const allowPrivate = env.NODE_ENV === 'test' && env.INGESTION_ALLOW_PRIVATE_HOSTS === 'true';
    const browser =
      env.INGESTION_BROWSER === 'true' ? new PlaywrightRenderer(USER_AGENT, allowPrivate) : null;

    try {
      const runner = new CompanyIngestionRunner({
        db: this.jobRecords.client,
        fetcher: new HttpWebFetcher({
          userAgent: USER_AGENT,
          allowPrivateHosts: allowPrivate,
          browser,
        }),
        llm: this.llm,
        modelName: env.LLM_MODEL,
      });

      const outcome = await runner.run(job.data.request, {
        userId: job.data.userId,
        queueJobId: job.id ?? null,
        progress: (percent, message) => this.progress(job, percent, message),
      });

      return {
        result: { entityType: 'Company', entityId: outcome.companyId },
        message: [outcome.message, ...outcome.notes].join(' '),
      };
    } finally {
      await browser?.close();
    }
  }
}
