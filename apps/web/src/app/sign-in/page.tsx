'use client';

import {
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  sendSignInLinkToEmail,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { ArrowLeft, Loader2, MailCheck, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  type FormEvent,
  Suspense,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import { Avatar } from '@/components/account/avatar';
import { FieldError, PasswordField } from '@/components/account/fields';
import { Logo } from '@/components/logo';
import { useAuth } from '@/components/providers/auth-provider';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { ApiRequestError, api } from '@/lib/api';
import { EMAIL_KEY, safeNext } from '@/lib/auth-links';
import { clientAuth, clientDb, REDIRECT_PENDING_KEY, setRememberMe } from '@/lib/firebase/client';
import {
  findRemembered,
  forgetAccount,
  loadRemembered,
  parseRemembered,
  type RememberedAccount,
  rememberAccount,
  rememberedSnapshot,
  saveRemembered,
  subscribeRemembered,
} from '@/lib/remembered-accounts';

type Step = 'identify' | 'password' | 'reset' | 'reset-sent' | 'link' | 'link-sent';

/** The same text for every failure: it must not reveal whether an account exists (D2). */
const INVALID =
  'That username, email or password is not right. Signed up with Google? Use Continue with Google, or Forgot password to set a password.';

const maskEmail = (email: string) => {
  const [local = '', domain = ''] = email.split('@');
  return `${local.slice(0, 1)}${'•'.repeat(Math.max(3, Math.min(6, local.length - 1)))}@${domain}`;
};

/** After a successful sign-in with "Remember me": keep this account on the device (D1). */
async function rememberSignedInAccount() {
  const u = clientAuth().currentUser;
  if (!u) return;
  const snap = await getDoc(doc(clientDb(), `users/${u.uid}`)).catch(() => null);
  const profile = snap?.get('profile') as
    { displayName?: string; username?: string; avatar?: string } | undefined;
  if (!profile?.username) return; // onboarding first; remembered once it is done
  const google = u.providerData.some((p) => p.providerId === 'google.com');
  const hasPassword = u.providerData.some((p) => p.providerId === 'password');
  const entry: RememberedAccount = {
    uid: u.uid,
    username: profile.username,
    displayName: profile.displayName ?? profile.username,
    avatar: profile.avatar ?? 'initials',
    ...(u.photoURL?.startsWith('https://') ? { photoUrl: u.photoURL } : {}),
    provider: google && !hasPassword ? 'google.com' : 'password',
  };
  saveRemembered(rememberAccount(loadRemembered(), entry));
}

function SignInForm() {
  const { user, loading, error: authError } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get('next'));
  const [step, setStep] = useState<Step>('identify');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [known, setKnown] = useState<RememberedAccount | null>(null);
  const rawAccounts = useSyncExternalStore(subscribeRemembered, rememberedSnapshot, () => null);
  const accounts = useMemo(() => parseRemembered(rawAccounts), [rawAccounts]);
  const [busy, setBusy] = useState<'password' | 'google' | 'reset' | 'link' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && user && busy === null) router.replace(next);
  }, [loading, user, busy, router, next]);

  const go = (s: Step) => {
    setError(null);
    setStep(s);
  };

  function pickAccount(a: RememberedAccount) {
    setKnown(a);
    setIdentifier(a.username);
    setPassword('');
    go('password');
  }

  function continueWithIdentifier(e: FormEvent) {
    e.preventDefault();
    const id = identifier.trim();
    if (!id) {
      setError('Enter your username or email');
      return;
    }
    setKnown(id.includes('@') ? null : findRemembered(accounts, id));
    go('password');
  }

  async function signInWithPassword(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy('password');
    // SEC-016: the secret does not stay in the page once submitted (it is re-typed on failure).
    const secret = password;
    setPassword('');
    try {
      await setRememberMe(remember);
      const id = identifier.trim();
      if (id.includes('@')) {
        await signInWithEmailAndPassword(clientAuth(), id, secret);
      } else {
        const { token } = await api<{ token: string }>('/api/v1/auth/sign-in', {
          method: 'POST',
          body: { username: id, password: secret },
          auth: false,
        });
        await signInWithCustomToken(clientAuth(), token);
      }
      if (remember) await rememberSignedInAccount();
      // BUG-029: not "busy" any more, so this page forwards again if the app ever sends us back.
      setBusy(null);
      router.replace(next);
    } catch (err) {
      const code = (err as { code?: string }).code;
      setError(
        code === 'TOO_MANY_ATTEMPTS' || code === 'auth/too-many-requests'
          ? 'Too many attempts. Wait a few minutes, or use Forgot password.'
          : err instanceof ApiRequestError && err.status >= 500
            ? 'Kosh could not check that right now. Please try again.'
            : code === 'auth/network-request-failed'
              ? 'You seem to be offline. Check your connection and try again.'
              : INVALID,
      );
      setBusy(null);
    }
  }

  async function google() {
    setError(null);
    setBusy('google');
    const provider = new GoogleAuthProvider();
    try {
      await setRememberMe(remember);
      await signInWithPopup(clientAuth(), provider, browserPopupRedirectResolver);
      if (remember) await rememberSignedInAccount();
      router.replace(next);
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        sessionStorage.setItem(REDIRECT_PENDING_KEY, '1');
        await signInWithRedirect(clientAuth(), provider, browserPopupRedirectResolver);
        return;
      }
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setError('Google sign-in failed. Please try again.');
      }
      setBusy(null);
    }
  }

  async function requestReset(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy('reset');
    try {
      await api('/api/v1/auth/password-reset', {
        method: 'POST',
        body: { identifier: identifier.trim() },
        auth: false,
      });
      go('reset-sent');
    } catch (err) {
      setError(
        (err as { code?: string }).code === 'TOO_MANY_ATTEMPTS'
          ? 'Too many requests. Try again in a little while.'
          : 'We could not send that just now. Please try again.',
      );
    } finally {
      setBusy(null);
    }
  }

  async function emailLink(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy('link');
    try {
      await sendSignInLinkToEmail(clientAuth(), identifier.trim(), {
        url: `${window.location.origin}/sign-in/finish?next=${encodeURIComponent(next)}`,
        handleCodeInApp: true,
      });
      window.localStorage.setItem(EMAIL_KEY, identifier.trim());
      go('link-sent');
    } catch {
      setError('We could not send the link. Check the email address and try again.');
    } finally {
      setBusy(null);
    }
  }

  const googleButton = (
    <Button
      type="button"
      variant="outline"
      className="w-full"
      onClick={google}
      disabled={busy !== null}
    >
      {busy === 'google' && <Loader2 aria-hidden className="animate-spin" />}
      Continue with Google
    </Button>
  );
  const firstName = known?.displayName.split(/\s+/)[0] ?? '';
  const googleOnly = known?.provider === 'google.com';

  return (
    <Card className="w-full max-w-sm overflow-hidden">
      <div key={step} className="motion-safe:animate-[step-in_200ms_ease-out]">
        {step === 'identify' && (
          <>
            <CardHeader>
              <CardTitle>
                <h1 className="text-2xl font-semibold">Sign in to Kosh</h1>
              </CardTitle>
              <CardDescription>Welcome back. New here? Create an account below.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              {accounts.length > 0 && (
                <ul className="space-y-2" aria-label="Accounts on this device">
                  {accounts.map((a) => (
                    <li key={a.uid} className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => pickAccount(a)}
                        className="flex min-h-12 flex-1 items-center gap-3 rounded-lg border p-2 text-left hover:bg-accent"
                      >
                        <Avatar
                          avatar={a.avatar}
                          name={a.displayName}
                          photoUrl={a.photoUrl}
                          size={36}
                        />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium">
                            {a.displayName}
                          </span>
                          <span className="block truncate text-xs text-muted-foreground">
                            @{a.username}
                          </span>
                        </span>
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove ${a.displayName} from this device`}
                        onClick={() => {
                          saveRemembered(forgetAccount(accounts, a.uid));
                        }}
                        className="flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                      >
                        <X aria-hidden className="size-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <form onSubmit={continueWithIdentifier} className="space-y-3" noValidate>
                <div className="space-y-1.5">
                  <Label htmlFor="identifier">Username or email</Label>
                  <Input
                    id="identifier"
                    name="username"
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    aria-describedby={error ? 'identify-error' : undefined}
                    autoFocus
                    required
                  />
                  <FieldError id="identify-error">{error}</FieldError>
                </div>
                <Button type="submit" className="w-full">
                  Continue
                </Button>
              </form>
              <div className="flex items-center gap-3 text-xs text-muted-foreground">
                <Separator className="flex-1" /> or <Separator className="flex-1" />
              </div>
              {googleButton}
              <div className="flex flex-col items-center gap-2 text-sm">
                <Link
                  href={`/sign-up?next=${encodeURIComponent(next)}`}
                  className="font-medium text-primary underline-offset-2 hover:underline"
                >
                  Create an account
                </Link>
                <button
                  type="button"
                  onClick={() => go('link')}
                  className="text-muted-foreground underline-offset-2 hover:underline"
                >
                  Email me a sign-in link instead
                </button>
              </div>
              {authError && (
                <p role="alert" className="text-sm text-destructive">
                  {authError}
                </p>
              )}
            </CardContent>
          </>
        )}

        {step === 'password' && (
          <>
            <CardHeader className="items-center text-center">
              {known && (
                <div className="mb-2 flex justify-center motion-safe:animate-[avatar-pop_400ms_ease-out]">
                  <Avatar
                    avatar={known.avatar}
                    name={known.displayName}
                    photoUrl={known.photoUrl}
                    size={72}
                    animated
                  />
                </div>
              )}
              <CardTitle>
                <h1 className="text-2xl font-semibold">
                  {known ? `Welcome back, ${firstName}!` : 'Enter your password'}
                </h1>
              </CardTitle>
              <CardDescription>
                {known
                  ? googleOnly
                    ? `@${known.username}`
                    : 'Please enter your password'
                  : identifier.includes('@')
                    ? `for ${maskEmail(identifier.trim())}`
                    : `for @${identifier.trim().replace(/^@/, '')}`}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {googleOnly ? (
                <div className="space-y-3">
                  <p className="rounded-lg bg-accent p-3 text-sm text-accent-foreground">
                    You signed up with Google. Continue with Google, or use Forgot password to set a
                    password for this account.
                  </p>
                  {googleButton}
                </div>
              ) : (
                <form onSubmit={signInWithPassword} className="space-y-4">
                  {/* Lets password managers save and fill both steps together. */}
                  <input
                    type="text"
                    name="username"
                    autoComplete="username"
                    value={identifier}
                    readOnly
                    hidden
                  />
                  <PasswordField value={password} onChange={setPassword} autoFocus />
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={remember}
                      onChange={(e) => setRemember(e.target.checked)}
                    />
                    Remember me on this device
                  </label>
                  <FieldError id="password-error">{error}</FieldError>
                  <Button
                    type="submit"
                    className="w-full"
                    disabled={busy !== null || password.length === 0}
                  >
                    {busy === 'password' && <Loader2 aria-hidden className="animate-spin" />}
                    Sign in
                  </Button>
                </form>
              )}
              <div className="flex items-center justify-between text-sm">
                <button
                  type="button"
                  onClick={() => {
                    setKnown(null);
                    go('identify');
                  }}
                  className="inline-flex min-h-6 items-center gap-1 text-muted-foreground hover:text-foreground"
                >
                  <ArrowLeft aria-hidden className="size-4" />
                  {known ? 'Not you?' : 'Back'}
                </button>
                <button
                  type="button"
                  onClick={() => go('reset')}
                  className="min-h-6 text-primary underline-offset-2 hover:underline"
                >
                  Forgot password?
                </button>
              </div>
            </CardContent>
          </>
        )}

        {(step === 'reset' || step === 'link') && (
          <>
            <CardHeader>
              <CardTitle>
                <h1 className="text-2xl font-semibold">
                  {step === 'reset' ? 'Reset your password' : 'Email me a sign-in link'}
                </h1>
              </CardTitle>
              <CardDescription>
                {step === 'reset'
                  ? 'We will email a link to set a new password. Signed up with Google? This lets you add a password too.'
                  : 'No password needed: open the link on this device.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form onSubmit={step === 'reset' ? requestReset : emailLink} className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="reset-id">
                    {step === 'reset' ? 'Username or email' : 'Email'}
                  </Label>
                  <Input
                    id="reset-id"
                    type={step === 'link' ? 'email' : 'text'}
                    autoComplete={step === 'link' ? 'email' : 'username'}
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    autoFocus
                    required
                  />
                </div>
                <FieldError id="reset-error">{error}</FieldError>
                <Button
                  type="submit"
                  className="w-full"
                  disabled={
                    busy !== null ||
                    !identifier.trim() ||
                    (step === 'link' && !identifier.includes('@'))
                  }
                >
                  {busy && <Loader2 aria-hidden className="animate-spin" />}
                  {step === 'reset' ? 'Send reset link' : 'Send sign-in link'}
                </Button>
              </form>
              <button
                type="button"
                onClick={() => go('identify')}
                className="inline-flex min-h-6 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft aria-hidden className="size-4" /> Back to sign in
              </button>
            </CardContent>
          </>
        )}

        {(step === 'reset-sent' || step === 'link-sent') && (
          <>
            <CardHeader>
              <CardTitle>
                <h1 className="text-2xl font-semibold">Check your email</h1>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div
                role="status"
                className="flex gap-3 rounded-lg bg-accent p-4 text-sm text-accent-foreground"
              >
                <MailCheck aria-hidden className="size-5 shrink-0" />
                <p>
                  {step === 'reset-sent'
                    ? 'If an account exists for that username or email, we have sent a link to set a new password.'
                    : `We sent a sign-in link to ${identifier.trim()}. Open it on this device.`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => go('identify')}
                className="inline-flex min-h-6 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
              >
                <ArrowLeft aria-hidden className="size-4" /> Back to sign in
              </button>
            </CardContent>
          </>
        )}
      </div>
      <p className="px-6 pb-6 text-xs text-muted-foreground">
        Kosh never asks for your broker login. By continuing you agree to the{' '}
        <Link className="underline underline-offset-2" href="/terms">
          Terms
        </Link>{' '}
        and{' '}
        <Link className="underline underline-offset-2" href="/privacy">
          Privacy notice
        </Link>
        .
      </p>
    </Card>
  );
}

export default function SignInPage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-8 px-4 py-12">
      <Logo />
      <Suspense fallback={<div className="h-96 w-full max-w-sm" />}>
        <SignInForm />
      </Suspense>
    </main>
  );
}
