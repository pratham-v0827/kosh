'use client';

import {
  CONSENT_VERSION,
  normaliseUsername,
  PASSWORD_MESSAGES,
  passwordProblem,
  passwordStrength,
  usernameProblem,
  USERNAME_MESSAGES,
} from '@kosh/contracts';
import { Check, Eye, EyeOff, Loader2, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

/** Field error text, linked to its input and announced. */
export function FieldError({ id, children }: { id: string; children?: string | null }) {
  if (!children) return null;
  return (
    <p id={id} role="alert" className="text-sm text-destructive">
      {children}
    </p>
  );
}

const STRENGTH = [
  { label: 'Too short', className: 'bg-destructive' },
  { label: 'Weak', className: 'bg-destructive' },
  { label: 'Fair', className: 'bg-warn' },
  { label: 'Good', className: 'bg-gain' },
  { label: 'Strong', className: 'bg-gain' },
];

/**
 * Password with show/hide and (for new passwords) a strength meter. The meter only advises:
 * the rule is length (NIST SP 800-63B-4), checked again on the server with a breach check.
 */
export function PasswordField({
  value,
  onChange,
  label = 'Password',
  isNew = false,
  error,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
  isNew?: boolean;
  error?: string | null;
  autoFocus?: boolean;
}) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const strength = passwordStrength(value);
  const problem = isNew && value ? passwordProblem(value) : null;
  const message = error ?? (problem ? PASSWORD_MESSAGES[problem] : null);
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input
          id={id}
          name={isNew ? 'new-password' : 'password'}
          type={shown ? 'text' : 'password'}
          autoComplete={isNew ? 'new-password' : 'current-password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={Boolean(message) || undefined}
          aria-describedby={cn(isNew && `${id}-hint`, message && `${id}-error`) || undefined}
          autoFocus={autoFocus}
          className="pr-11"
          required
        />
        <button
          type="button"
          onClick={() => setShown((s) => !s)}
          aria-pressed={shown}
          aria-label={shown ? 'Hide password' : 'Show password'}
          className="absolute inset-y-0 right-0 flex min-w-10 items-center justify-center rounded-r-md text-muted-foreground hover:text-foreground"
        >
          {shown ? (
            <EyeOff aria-hidden className="size-4" />
          ) : (
            <Eye aria-hidden className="size-4" />
          )}
        </button>
      </div>
      {isNew && (
        <div id={`${id}-hint`} className="space-y-1">
          <div className="flex gap-1" aria-hidden>
            {[1, 2, 3, 4].map((i) => (
              <span
                key={i}
                className={cn(
                  'h-1 flex-1 rounded-full bg-muted transition-colors',
                  value && strength >= i && STRENGTH[strength]!.className,
                )}
              />
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {value ? `${STRENGTH[strength]!.label}. ` : ''}At least 15 characters. A few unrelated
            words make a strong, memorable password.
          </p>
        </div>
      )}
      <FieldError id={`${id}-error`}>{message}</FieldError>
    </div>
  );
}

export type UsernameState =
  | { status: 'idle' | 'checking' }
  | { status: 'available'; username: string }
  | { status: 'unavailable'; reason: string; suggestions: string[] };

/** Username with a debounced, server-side availability check ("✓ Available"). */
export function UsernameField({
  value,
  onChange,
  onState,
  error,
  current,
}: {
  value: string;
  onChange: (v: string) => void;
  onState?: (s: UsernameState) => void;
  error?: string | null;
  /** The account's own username (Settings): never reported as taken (BUG-028). */
  current?: string;
}) {
  const id = useId();
  const [state, setState] = useState<UsernameState>({ status: 'idle' });
  const name = normaliseUsername(value);
  const local = name ? usernameProblem(name) : null;
  const isCurrent = Boolean(current) && name === current;

  useEffect(() => {
    if (!name || local || isCurrent) return;
    let live = true;
    const t = window.setTimeout(() => {
      setState({ status: 'checking' });
      api<{ available: boolean; reason?: string; suggestions?: string[] }>(
        `/api/v1/usernames/${encodeURIComponent(name)}`,
        { auth: false },
      )
        .then((r) => {
          if (!live) return;
          const next: UsernameState = r.available
            ? { status: 'available', username: name }
            : {
                status: 'unavailable',
                reason: r.reason ?? 'That username is taken',
                suggestions: r.suggestions ?? [],
              };
          setState(next);
          onState?.(next);
        })
        .catch(() => live && setState({ status: 'idle' }));
    }, 300);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
    // onState is a setter from the parent
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, local, isCurrent]);

  const shown: UsernameState = local
    ? { status: 'unavailable', reason: USERNAME_MESSAGES[local], suggestions: [] }
    : !name || isCurrent
      ? { status: 'idle' }
      : state.status === 'available' && state.username !== name
        ? { status: 'checking' }
        : state;
  const message = error ?? (shown.status === 'unavailable' ? shown.reason : null);

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>Username</Label>
      <div className="relative">
        <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted-foreground">
          @
        </span>
        <Input
          id={id}
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={Boolean(message) || undefined}
          aria-describedby={`${id}-status`}
          className="pl-7 pr-10"
          maxLength={40}
          required
        />
        <span className="absolute inset-y-0 right-3 flex items-center" aria-hidden>
          {shown.status === 'checking' && (
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
          )}
          {shown.status === 'available' && (
            <Check className="size-4 text-gain motion-safe:animate-[avatar-pop_300ms_ease-out]" />
          )}
          {shown.status === 'unavailable' && <X className="size-4 text-destructive" />}
        </span>
      </div>
      <div id={`${id}-status`} aria-live="polite" className="min-h-5 text-sm">
        {shown.status === 'available' && <p className="text-gain">✓ Available</p>}
        {message && <p className="text-destructive">{message}</p>}
        {shown.status === 'unavailable' && shown.suggestions.length > 0 && (
          <p className="text-muted-foreground">
            Try{' '}
            {shown.suggestions.map((s, i) => (
              <span key={s}>
                {i > 0 && ', '}
                <button
                  type="button"
                  className="text-primary underline-offset-2 hover:underline"
                  onClick={() => onChange(s)}
                >
                  {s}
                </button>
              </span>
            ))}
          </p>
        )}
        {shown.status === 'idle' && !message && (
          <p className="text-muted-foreground">3–20 letters, digits, dots or underscores.</p>
        )}
      </div>
    </div>
  );
}

/** The consent block shared by email and Google sign-up (DPDP-style notice, D4). */
export function ConsentFields({
  value,
  onChange,
}: {
  value: ConsentChoices;
  onChange: (v: ConsentChoices) => void;
}) {
  const box = (key: keyof typeof value, children: React.ReactNode, required: boolean) => (
    <label className="flex items-start gap-3 rounded-lg p-2 text-sm hover:bg-accent/50">
      <input
        type="checkbox"
        className="mt-0.5 size-4 accent-primary"
        checked={value[key]}
        required={required}
        onChange={(e) => onChange({ ...value, [key]: e.target.checked })}
      />
      <span>{children}</span>
    </label>
  );
  return (
    <fieldset className="space-y-3">
      <legend className="sr-only">Your consent</legend>
      <div className="rounded-lg border bg-muted/40 p-3 text-sm">
        <p className="font-medium">What Kosh keeps, and why</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">
          <li>Your name, email, username and avatar: to sign you in and greet you.</li>
          <li>
            Your holdings and the rows of files you import (never the files): to show your
            portfolio.
          </li>
          <li>Nothing is sold, and there are no ads. You can export or delete your data.</li>
        </ul>
      </div>
      {box(
        'terms',
        <>
          I agree to the{' '}
          <Link href="/terms" className="underline underline-offset-2" target="_blank">
            Terms
          </Link>{' '}
          (version {CONSENT_VERSION}).
        </>,
        true,
      )}
      {box(
        'privacy',
        <>
          I have read the{' '}
          <Link href="/privacy" className="underline underline-offset-2" target="_blank">
            Privacy notice
          </Link>
          .
        </>,
        true,
      )}
      {box('adult', <>I am 18 or older.</>, true)}
      {box(
        'emails',
        <>
          Optional: send me a weekly or monthly portfolio summary by email. You can turn this off
          any time.
        </>,
        false,
      )}
    </fieldset>
  );
}

/** The boxes as the user ticks them (the server requires terms, privacy and adult to be true). */
export interface ConsentChoices {
  terms: boolean;
  privacy: boolean;
  adult: boolean;
  emails: boolean;
}
