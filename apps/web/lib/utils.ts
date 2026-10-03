import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** The usual class combiner: conditional classes, with later ones winning. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** Initials for the company avatar fallback (UI 33: `[AM] Amazon`). */
export function initials(name: string, max = 2): string {
  const words = name
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .split(/[\s-]+/)
    .filter(Boolean);

  if (words.length === 0) return '?';
  if (words.length === 1) return words[0]!.slice(0, max).toUpperCase();

  return words
    .slice(0, max)
    .map((word) => word[0]!)
    .join('')
    .toUpperCase();
}

/**
 * A stable surface tint for a company with no logo. Hashing the name means the
 * same company keeps the same colour between sessions, which makes a long list
 * scannable — the colour is decoration, never status (UI 46).
 */
export function avatarTint(name: string): string {
  const palette = [
    'bg-tone-info-surface text-tone-info',
    'bg-tone-ai-surface text-tone-ai',
    'bg-tone-interview-surface text-tone-interview',
    'bg-tone-success-surface text-tone-success',
    'bg-tone-progress-surface text-tone-progress',
    'bg-tone-neutral-surface text-tone-neutral',
  ];

  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return palette[Math.abs(hash) % palette.length]!;
}
