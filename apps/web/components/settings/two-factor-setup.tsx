'use client';

import * as React from 'react';
import QRCode from 'qrcode';
import { authClient, authErrorMessage, useSession } from '@/lib/auth-client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { SectionRow } from '@/components/layout/section';
import { toast } from '@/components/shared/toaster';

type Step =
  | { name: 'idle' }
  | { name: 'password'; for: 'on' | 'off' }
  | { name: 'scan'; uri: string; secret: string; qr: string; codes: string[] };

/** The secret an authenticator app takes by hand, out of its `otpauth://` link. */
const secretOf = (uri: string): string => new URL(uri).searchParams.get('secret') ?? '';

/**
 * Optional two-factor sign-in (SRS 8.2). Turning it on asks for the password, shows a code to scan
 * (or a key to type) and a set of backup codes, and is only on once a code from the app has been
 * entered, so a code scanned wrongly cannot lock anyone out. Turning it off asks for the password
 * again. Nothing here stores the secret: Better Auth keeps it encrypted.
 */
export function TwoFactorSetup(): React.ReactElement {
  const { data: session, refetch } = useSession();
  const on = Boolean(
    (session?.user as { twoFactorEnabled?: boolean } | undefined)?.twoFactorEnabled,
  );
  const [step, setStep] = React.useState<Step>({ name: 'idle' });
  const [password, setPassword] = React.useState('');
  const [code, setCode] = React.useState('');
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  function reset(): void {
    setStep({ name: 'idle' });
    setPassword('');
    setCode('');
    setError(null);
  }

  async function submitPassword(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (step.name !== 'password') return;
    setPending(true);
    setError(null);
    try {
      if (step.for === 'on') {
        const result = await authClient.twoFactor.enable({ password });
        const data = result.data;
        if (result.error || !data || !('totpURI' in data)) {
          setError(authErrorMessage(result.error?.code, 'That password is not right.'));
          return;
        }
        const qr = await QRCode.toDataURL(data.totpURI, { margin: 1, width: 192 });
        setStep({
          name: 'scan',
          uri: data.totpURI,
          secret: secretOf(data.totpURI),
          qr,
          codes: data.backupCodes,
        });
        setPassword('');
      } else {
        const result = await authClient.twoFactor.disable({ password });
        if (result.error) {
          setError(authErrorMessage(result.error.code, 'That password is not right.'));
          return;
        }
        toast.success('Two-factor sign-in is off.');
        reset();
        await refetch();
      }
    } finally {
      setPending(false);
    }
  }

  async function verify(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const result = await authClient.twoFactor.verifyTotp({ code: code.trim() });
      if (result.error) {
        setError('That code is not right. Check the app and try the new one.');
        return;
      }
      toast.success('Two-factor sign-in is on.');
      reset();
      await refetch();
    } finally {
      setPending(false);
    }
  }

  return (
    <SectionRow className="flex-col items-stretch gap-3">
      <div className="flex items-start gap-4">
        <div className="flex flex-1 flex-col gap-0.5">
          <span className="text-[13px] font-medium text-text">Two-factor authentication</span>
          <span className="text-xs leading-relaxed text-text-secondary">
            A code from an authenticator app on top of your password. Worth turning on if you use
            shared computers.
          </span>
        </div>
        {on ? <Badge tone="success">On</Badge> : <Badge>Off</Badge>}
        {step.name === 'idle' ? (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setStep({ name: 'password', for: on ? 'off' : 'on' })}
          >
            {on ? 'Turn off' : 'Turn on'}
          </Button>
        ) : null}
      </div>

      {step.name === 'password' ? (
        <form onSubmit={(e) => void submitPassword(e)} className="flex max-w-sm flex-col gap-3">
          {error ? (
            <p role="alert" className="text-xs text-tone-danger">
              {error}
            </p>
          ) : null}
          <Input
            type="password"
            autoComplete="current-password"
            placeholder="Your password"
            aria-label="Your password to change two-factor sign-in"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <div className="flex gap-2">
            <Button type="submit" variant="primary" size="sm" disabled={pending || !password}>
              {step.for === 'on' ? 'Continue' : 'Turn off'}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={reset}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}

      {step.name === 'scan' ? (
        <form onSubmit={(e) => void verify(e)} className="flex max-w-md flex-col gap-3">
          <p className="text-xs leading-relaxed text-text-secondary">
            Scan this with an authenticator app (Google Authenticator, Authy, 1Password…), or type
            the key in. Then enter the six-digit code it shows. Two-factor is not on until you do.
          </p>
          {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL made here; nothing to optimise */}
          <img
            src={step.qr}
            alt="QR code for your authenticator app"
            width={192}
            height={192}
            className="rounded-control border border-border bg-white"
          />
          <p className="text-xs text-text-secondary">
            Or type this key:{' '}
            <code className="tabular rounded-[4px] bg-surface-2 px-1 py-0.5 text-text">
              {step.secret}
            </code>
          </p>
          <div className="rounded-control border border-border bg-surface-2 p-3">
            <p className="text-xs font-medium text-text">Backup codes</p>
            <p className="mt-0.5 text-xs leading-relaxed text-text-secondary">
              Each works once if you lose your phone. Keep them somewhere safe. They are not shown
              again.
            </p>
            <ul className="tabular mt-2 grid grid-cols-2 gap-x-4 gap-y-0.5 text-xs text-text">
              {step.codes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
          {error ? (
            <p role="alert" className="text-xs text-tone-danger">
              {error}
            </p>
          ) : null}
          <Input
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="Six-digit code"
            aria-label="Six-digit code from your authenticator app"
            value={code}
            maxLength={8}
            onChange={(e) => setCode(e.target.value)}
          />
          <div className="flex gap-2">
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={pending || code.trim().length < 6}
            >
              Turn on
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={reset}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
    </SectionRow>
  );
}
