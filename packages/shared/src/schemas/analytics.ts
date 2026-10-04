import { z } from 'zod';
import { APPLICATION_CHANNELS } from '../enums';
import { PERIOD_KEYS } from '../analytics';
import { idSchema } from './common';

/**
 * Analytics filters (FR-074): a period, the channel, a company and a role.
 * Everything is optional, so the bare request is "the last 30 days, everything".
 */
export const analyticsQuerySchema = z.object({
  period: z.enum(PERIOD_KEYS).default('30d'),
  /** `YYYY-MM-DD`, inclusive; used when the period is custom. */
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  channel: z.enum([...APPLICATION_CHANNELS, 'ALL']).default('ALL'),
  companyId: idSchema.optional(),
  role: z.string().trim().max(100).optional(),
});
export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;
