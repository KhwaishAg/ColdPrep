import { type PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';
import { ValidationError } from './errors';

/**
 * Validates a request body or query against a shared Zod schema.
 *
 * The same schema validates the form in the browser, so the two cannot disagree
 * about what is acceptable. A failure becomes the single `ApiError` shape with
 * field-level details, which is what lets the form put each message next to its
 * field.
 */
export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;

    const details: Record<string, string[]> = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join('.') || '_';
      (details[key] ??= []).push(issue.message);
    }
    throw new ValidationError('Some of those details need another look.', details);
  }
}
