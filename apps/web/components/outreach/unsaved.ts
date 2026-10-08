/**
 * Keeping what the student has typed (bug fix, 9 October).
 *
 * A draft being written lives in the page's memory until it is saved, so going to another
 * part of the app threw it away: the browser only warns about leaving the whole site, not
 * about moving between pages inside it. These helpers keep unsaved work in the browser, on the
 * student's own device, and give it back when they return. Nothing here is sent anywhere.
 *
 * Every read and write is guarded: storage can be off, full or blocked (a private window), and
 * the screen has to work exactly as before when it is.
 */

const PREFIX = 'coldprep:unsaved:';
const MAX_AGE_MS = 14 * 86_400_000;

interface Stored<T> {
  at: number;
  value: T;
}

function read<T>(key: string): Stored<T> | null {
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Stored<T>;
    if (typeof parsed?.at !== 'number' || Date.now() - parsed.at > MAX_AGE_MS) {
      window.localStorage.removeItem(PREFIX + key);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function write<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(PREFIX + key, JSON.stringify({ at: Date.now(), value }));
  } catch {
    // Storage is unavailable: the screen works as it always did.
  }
}

export function forget(key: string): void {
  try {
    window.localStorage.removeItem(PREFIX + key);
  } catch {
    // Nothing to forget.
  }
}

// ---- the composer: one email's subject and message --------------------------------------

export interface UnsavedEmail {
  subject: string;
  body: string;
  /** The saved version these edits were made on, so edits to an old one are not applied to a new one. */
  version: number;
}

const emailKey = (outreachId: string): string => `email:${outreachId}`;

export function loadUnsavedEmail(outreachId: string): { value: UnsavedEmail; at: number } | null {
  const stored = read<UnsavedEmail>(emailKey(outreachId));
  const v = stored?.value;
  if (!stored || typeof v?.subject !== 'string' || typeof v.body !== 'string') return null;
  return { value: v, at: stored.at };
}

export const saveUnsavedEmail = (outreachId: string, value: UnsavedEmail): void =>
  write(emailKey(outreachId), value);

export const forgetUnsavedEmail = (outreachId: string): void => forget(emailKey(outreachId));

// ---- a form kept between visits (the "Draft an email" dialog) -----------------------------

export function loadForm<T>(key: string): T | null {
  return read<T>(`form:${key}`)?.value ?? null;
}

export const saveForm = <T>(key: string, value: T): void => write(`form:${key}`, value);

export const forgetForm = (key: string): void => forget(`form:${key}`);
