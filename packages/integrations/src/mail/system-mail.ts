import nodemailer, { type Transporter } from 'nodemailer';

/**
 * Mail that ColdPrep itself sends to a student: password reset and email verification. It is not
 * outreach (that goes from the student's own mailbox, after confirmation, in `mail-send.ts`), and
 * it is not a reminder (D-072 keeps those in the app). It carries one link and nothing else.
 *
 * It speaks plain SMTP so any sender works, and the free ones do: a Gmail account with an app
 * password (`smtps://you%40gmail.com:app-password@smtp.gmail.com:465`), Brevo's or Resend's free
 * tier, or a local catcher such as Mailpit while developing. Nothing is configured by default, and
 * then nothing is sent.
 */
export interface SystemMail {
  to: string;
  subject: string;
  text: string;
}

export interface SystemMailer {
  /** False when no sender is set up; `send` then does nothing. */
  readonly configured: boolean;
  send(mail: SystemMail): Promise<void>;
}

/** What went wrong, without the server's address, the account or the message. */
export class SystemMailError extends Error {
  constructor(readonly reason: 'REFUSED' | 'UNREACHABLE') {
    super(
      reason === 'REFUSED'
        ? 'The mail server refused the message.'
        : 'The mail server could not be reached.',
    );
    this.name = 'SystemMailError';
  }
}

export class NoSystemMailer implements SystemMailer {
  readonly configured = false;
  send(): Promise<void> {
    return Promise.resolve();
  }
}

export class SmtpSystemMailer implements SystemMailer {
  readonly configured = true;
  private readonly transport: Transporter;

  /** `transport` is for tests, which pass nodemailer's in-memory one. */
  constructor(
    url: string,
    private readonly from: string,
    transport?: Transporter,
  ) {
    this.transport =
      transport ??
      nodemailer.createTransport({
        url,
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
      });
  }

  async send(mail: SystemMail): Promise<void> {
    try {
      await this.transport.sendMail({
        from: this.from,
        to: mail.to,
        subject: mail.subject,
        text: mail.text,
      });
    } catch (error) {
      const code = (error as { code?: string; responseCode?: number }).code ?? '';
      const responseCode = (error as { responseCode?: number }).responseCode;
      const refused = code === 'EENVELOPE' || code === 'EAUTH' || (responseCode ?? 0) >= 400;
      throw new SystemMailError(refused ? 'REFUSED' : 'UNREACHABLE');
    }
  }
}

export function createSystemMailer(options: { url: string; from: string }): SystemMailer {
  if (!options.url || !options.from) return new NoSystemMailer();
  return new SmtpSystemMailer(options.url, options.from);
}
