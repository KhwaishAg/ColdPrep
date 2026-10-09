/**
 * Passwords and sign-in guessing (SRS 8.1: account takeover; SRS 8.2: secure authentication).
 *
 * Length beats composition rules (D-007), so the only rules are the ones that stop a guess that
 * an attacker would try first: a password everyone uses, one that is the person's own name or
 * email, or one that is a single character repeated. Pure functions, shared by the API and the
 * sign-up screen, so what the form warns about is what the server refuses.
 */

export const PASSWORD_MIN = 8;

/**
 * The passwords that top every breach list, lower-cased and with spaces removed. Not a breach
 * database: a short list of the guesses tried before any others, which is enough to refuse the
 * passwords a student would pick without thinking.
 */
const COMMON = new Set(
  `password password1 password12 password123 password1234 passw0rd p@ssw0rd p@ssword pass1234
  123456 1234567 12345678 123456789 1234567890 12345678910 0123456789 11111111 00000000 12341234
  123123123 1q2w3e4r 1q2w3e4r5t 1qaz2wsx qwertyui qwerty qwerty1 qwerty12 qwerty123 qwertyuiop
  qwerty123456 asdfghjk asdfghjkl zxcvbnm zxcvbnm1 abcd1234 abcdefgh abcdefg1 abc12345 abc123456
  iloveyou iloveyou1 iloveyou2 letmein letmein1 letmein123 welcome welcome1 welcome123 admin
  admin123 admin1234 administrator login login123 master monkey monkey123 dragon dragon123
  football football1 baseball sunshine princess princess1 superman batman trustno1 shadow
  michael jordan23 starwars harley hello123 helloworld hello1234 whatever freedom secret secret123
  changeme changeme123 default test1234 testtest test12345 testing123 guest guest123 user1234
  student student123 student1234 college college123 placement placement1 placement123 internship
  internship1 india123 india1234 bharat123 mumbai123 delhi123 bangalore123 chennai123 kolkata123
  krishna123 ganesh123 shiva123 jaishriram radhakrishna sairam123 omnamahshivaya
  iloveindia cricket123 cricket1 sachin10 dhoni007 kohli18 rahul123 rohit123 priya123 pooja123
  abhishek1 aditya123 amit1234 ankit123 arjun123 vikram123 vijay123 suresh123 ramesh123
  googlegoogle facebook1 instagram1 whatsapp1 youtube123 netflix123 amazon123 flipkart1
  coldprep coldprep1 coldprep123 coldprep2026 placement2026 password2026 password2025 qwerty2026
  welcome2026 college2026 student2026 internship2026 1234qwer qwer1234 asdf1234 zaq12wsx
  q1w2e3r4 q1w2e3r4t5 passpass password! password@123 pass@123 pass@1234 qwerty@123 admin@123
  india@123 welcome@123 test@123 abc@1234 abcd@1234 hello@123 tiger123 killer123 master123`
    .split(/\s+/)
    .filter(Boolean),
);

export interface PasswordContext {
  email?: string | null;
  name?: string | null;
}

const squash = (s: string): string => s.toLowerCase().replace(/[\s_-]+/g, '');

/** What is wrong with a password, in a sentence the student can act on, or null. */
export function passwordProblem(password: string, who: PasswordContext = {}): string | null {
  if (password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  const lowered = squash(password);
  if (COMMON.has(lowered) || COMMON.has(password.toLowerCase())) {
    return 'That password is one of the most common ones, which is the first thing anyone tries. Choose something longer and less usual.';
  }
  if (new Set(password).size === 1) return 'Use more than one repeated character.';
  const local = squash((who.email ?? '').split('@')[0] ?? '');
  const name = squash(who.name ?? '');
  if (
    (local.length >= 4 && lowered.includes(local)) ||
    (name.length >= 4 && lowered.includes(name))
  ) {
    return 'Do not use your name or email in your password.';
  }
  return null;
}

// ---- guessing one account's password ------------------------------------------------------------

/** Failed sign-ins for one email, inside the window, before it is paused. */
export const SIGN_IN_FAILURE_LIMIT = 10;
export const SIGN_IN_FAILURE_WINDOW_MS = 15 * 60_000;

/**
 * Whether sign-in for one email is paused, and for how long, from the times of its recent
 * failures. Per account and not per address: a campus shares one address, so a limit by address
 * would lock out a whole college in placement season (the reason the address limits are loose).
 * It applies to an email that has no account the same as to one that does, so it cannot be used to
 * find out which emails are registered.
 */
export function signInPause(
  failures: readonly Date[],
  now: Date,
): { paused: boolean; retryAfterSeconds: number } {
  const recent = failures
    .filter((at) => now.getTime() - at.getTime() < SIGN_IN_FAILURE_WINDOW_MS)
    .sort((a, b) => a.getTime() - b.getTime());
  if (recent.length < SIGN_IN_FAILURE_LIMIT) return { paused: false, retryAfterSeconds: 0 };
  // Free again when the failure that put it over the limit falls out of the window.
  const releasing = recent[recent.length - SIGN_IN_FAILURE_LIMIT] as Date;
  const seconds = Math.ceil(
    (releasing.getTime() + SIGN_IN_FAILURE_WINDOW_MS - now.getTime()) / 1000,
  );
  return { paused: true, retryAfterSeconds: Math.max(1, seconds) };
}
