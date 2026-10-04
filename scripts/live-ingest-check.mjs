/**
 * A one-off live check of company ingestion (step 3.1): reads a real public page
 * with the configured model and prints what was saved. Not part of the test
 * suite. It needs the API running (to create a throwaway account), the database,
 * and the model settings in .env, and it deletes the account when done.
 *
 *   node scripts/live-ingest-check.mjs https://example-company.com
 *
 * Nothing secret is printed.
 */
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';

const require = createRequire(import.meta.url);
process.loadEnvFile('.env');

const { createPrismaClient } = require('../packages/db/dist/index.js');
const { createLlm } = require('../packages/ai/dist/index.js');
const {
  CompanyIngestionRunner,
  HttpWebFetcher,
  PlaywrightRenderer,
} = require('../packages/ingestion/dist/index.js');

const url = process.argv[2];
const mode = process.argv[3] ?? 'COMPANY_URL';
if (!url) throw new Error('Give a URL.');

const api = process.env.API_ORIGIN ?? 'http://localhost:4000';
const email = `live-${randomUUID().slice(0, 8)}@example.test`;
const res = await fetch(`${api}/auth/sign-up/email`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
  body: JSON.stringify({ email, password: randomUUID() + 'Aa1', name: 'Live Check' }),
});
if (!res.ok) throw new Error(`sign-up returned ${res.status}`);

const db = createPrismaClient({ connectionString: process.env.DATABASE_URL });
const user = await db.user.findUniqueOrThrow({ where: { email } });

try {
  const llm = createLlm({
    provider: process.env.LLM_PROVIDER ?? 'anthropic',
    apiKey: process.env.LLM_API_KEY ?? '',
    model: process.env.LLM_MODEL ?? '',
    baseUrl: process.env.LLM_BASE_URL ?? '',
  });
  console.log('model configured:', Boolean(llm), '| provider:', process.env.LLM_PROVIDER);

  const ua = 'ColdPrepBot/0.1 (+personal placement tool; reads pages its user asks for)';
  const browser = new PlaywrightRenderer(ua, false);
  const runner = new CompanyIngestionRunner({
    db,
    fetcher: new HttpWebFetcher({ userAgent: ua, browser }),
    llm,
    modelName: process.env.LLM_MODEL,
  });
  const started = Date.now();
  const outcome = await runner.run(
    { mode, url },
    { userId: user.id, progress: async (p, m) => console.log(`  [${p}%] ${m}`) },
  );
  console.log('\noutcome:', outcome.result, '|', outcome.message);
  for (const n of outcome.notes) console.log('  note:', n);
  console.log(`took ${((Date.now() - started) / 1000).toFixed(1)}s`);

  const company = await db.company.findUnique({ where: { id: outcome.companyId } });
  console.log('\ncompany:', {
    name: company.name,
    domain: company.domain,
    websiteUrl: company.websiteUrl,
    careersUrl: company.careersUrl,
    headquarters: company.headquarters,
    source: company.source,
    confidence: company.confidence,
  });
  const snap = await db.companySnapshot.findFirst({ where: { companyId: company.id } });
  if (snap) {
    console.log('summary (AI):', snap.summary);
    const d = snap.data;
    console.log('industry:', d.industry, '| tech:', d.technologies, '| places:', d.locations);
    console.log(
      'open roles listed:',
      d.openRoles.map((r) => r.title),
      '| hiringSignalFound:',
      snap.hiringSignalFound,
    );
    console.log('dropped as ungrounded:', d.droppedUngrounded);
  }
  const refs = await db.sourceReference.findMany({ where: { companyId: company.id } });
  console.log('sources:');
  for (const r of refs)
    console.log(' -', r.source, r.url, r.fetchSkipped ? `SKIPPED ${r.skipReason}` : r.confidence);
  const opps = await db.opportunity.findMany({
    where: { companyId: company.id },
    include: { requirements: { include: { skill: true } } },
  });
  for (const o of opps) {
    console.log('role:', o.title, o.type, o.status, o.location, o.stipendText);
    for (const r of o.requirements)
      console.log(
        '   ',
        r.isMandatory ? 'REQ ' : 'nice',
        r.label,
        r.skill ? `-> ${r.skill.slug}` : '(unmapped)',
      );
  }
  const ai = await db.aIJob.findMany({ where: { userId: user.id } });
  console.log(
    'model calls:',
    ai.map((a) => `${a.kind}:${a.status}:${a.promptVersion}`),
  );
  await browser.close();
} finally {
  await db.user.delete({ where: { id: user.id } }).catch(() => undefined);
  await db.$disconnect();
}
