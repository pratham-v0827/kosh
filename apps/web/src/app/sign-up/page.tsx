'use client';

import {
  CONSENT_VERSION,
  DisplayNameSchema,
  EmailSchema,
  normaliseUsername,
  passwordProblem,
  usernameFromName,
} from '@kosh/contracts';
import {
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
} from 'firebase/auth';
import { ArrowLeft, Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useState } from 'react';
import { Avatar, AvatarPicker } from '@/components/account/avatar';
import {
  ConsentFields,
  FieldError,
  PasswordField,
  UsernameField,
  type UsernameState,
} from '@/components/account/fields';
import { Logo } from '@/components/logo';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { ApiRequestError, api } from '@/lib/api';
import { safeNext } from '@/lib/auth-links';
import { clientAuth, setRememberMe } from '@/lib/firebase/client';
import { loadRemembered, rememberAccount, saveRemembered } from '@/lib/remembered-accounts';

type Step = 'details' | 'avatar' | 'consent';
const STEPS: Step[] = ['details', 'avatar', 'consent'];

function SignUpForm() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get('next'));
  const [step, setStep] = useState<Step>('details');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [usernameTouched, setUsernameTouched] = useState(false);
  const [usernameState, setUsernameState] = useState<UsernameState>({ status: 'idle' });
  const [password, setPassword] = useState('');
  const [avatar, setAvatar] = useState('w01');
  const [consent, setConsent] = useState({
    terms: false,
    privacy: false,
    adult: false,
    emails: false,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<'create' | 'google' | null>(null);

  const suggested = usernameTouched ? username : usernameFromName(displayName, (min) => min);
  const effectiveUsername = usernameTouched ? username : displayName ? suggested : '';

  function checkDetails(e: FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const n = DisplayNameSchema.safeParse(displayName);
    if (!n.success) errs.displayName = n.error.issues[0]!.message;
    if (!EmailSchema.safeParse(email).success) errs.email = 'Enter a valid email';
    if (passwordProblem(password)) errs.password = 'Use at least 15 characters';
    if (usernameState.status === 'unavailable' && usernameState.reason) {
      errs.username = usernameState.reason;
    }
    if (!normaliseUsername(effectiveUsername)) errs.username = 'Choose a username';
    setErrors(errs);
    if (Object.keys(errs).length === 0) setStep('avatar');
  }

  async function create(e: FormEvent) {
    e.preventDefault();
    setErrors({});
    setBusy('create');
    try {
      await api('/api/v1/auth/sign-up', {
        method: 'POST',
        auth: false,
        body: {
          displayName,
          email,
          username: effectiveUsername,
          password,
          avatar,
          consent: { version: CONSENT_VERSION, ...consent },
        },
      });
      await setRememberMe(true);
      const cred = await signInWithEmailAndPassword(clientAuth(), email.trim(), password);
      await sendEmailVerification(cred.user, {
        url: `${window.location.origin}/verify-email?next=${encodeURIComponent(next)}`,
      }).catch(() => undefined); // the verify page can resend
      saveRemembered(
        rememberAccount(loadRemembered(), {
          uid: cred.user.uid,
          username: normaliseUsername(effectiveUsername),
          displayName: displayName.trim(),
          avatar,
          provider: 'password',
        }),
      );
      router.replace(`/verify-email?next=${encodeURIComponent(next)}`);
    } catch (err) {
      setBusy(null);
      if (err instanceof ApiRequestError) {
        if (err.code === 'USERNAME_TAKEN') {
          const s = (err.details.suggestions as string[] | undefined) ?? [];
          setErrors({
            username: `That username is taken${s.length ? `. Try ${s.join(', ')}` : ''}`,
          });
          setStep('details');
          return;
        }
        if (err.code === 'EMAIL_IN_USE') {
          setErrors({ email: err.message });
          setStep('details');
          return;
        }
        if (Object.keys(err.fields).length > 0) {
          setErrors(
            Object.fromEntries(Object.entries(err.fields).map(([k, v]) => [k.split('.')[0]!, v])),
          );
          setStep('details');
          return;
        }
        setErrors({ form: err.message });
        return;
      }
      setErrors({ form: 'Something went wrong. Please try again.' });
    }
  }

  async function google() {
    setBusy('google');
    try {
      await setRememberMe(true);
      await signInWithPopup(clientAuth(), new GoogleAuthProvider(), browserPopupRedirectResolver);
      router.replace(`/onboarding?next=${encodeURIComponent(next)}`);
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        setErrors({ form: 'Google sign-up failed. Please try again.' });
      }
      setBusy(null);
    }
  }

  const index = STEPS.indexOf(step);
  const back = (
    <button
      type="button"
      onClick={() => setStep(STEPS[index - 1]!)}
      className="inline-flex min-h-6 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft aria-hidden className="size-4" /> Back
    </button>
  );

  return (
    <Card className="w-full max-w-md overflow-hidden">
      <CardHeader>
        <p className="text-xs font-medium text-muted-foreground" aria-live="polite">
          Step {index + 1} of 3
        </p>
        <div className="flex gap-1" aria-hidden>
          {STEPS.map((s, i) => (
            <span
              key={s}
              className={`h-1 flex-1 rounded-full ${i <= index ? 'bg-primary' : 'bg-muted'}`}
            />
          ))}
        </div>
        <CardTitle>
          <h1 className="text-2xl font-semibold">
            {step === 'details'
              ? 'Create your account'
              : step === 'avatar'
                ? 'Pick your avatar'
                : 'One last thing'}
          </h1>
        </CardTitle>
        <CardDescription>
          {step === 'details'
            ? 'Track every investment in one place. Free and open source.'
            : step === 'avatar'
              ? 'It greets you when you sign in. You can change it any time.'
              : 'Please read what Kosh keeps, then agree to continue.'}
        </CardDescription>
      </CardHeader>
      <CardContent key={step} className="motion-safe:animate-[step-in_200ms_ease-out]">
        {step === 'details' && (
          <div className="space-y-5">
            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={google}
              disabled={busy !== null}
            >
              {busy === 'google' && <Loader2 aria-hidden className="animate-spin" />}
              Sign up with Google
            </Button>
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <Separator className="flex-1" /> or with email <Separator className="flex-1" />
            </div>
            <form onSubmit={checkDetails} className="space-y-4" noValidate>
              <div className="space-y-1.5">
                <Label htmlFor="name">Your name</Label>
                <Input
                  id="name"
                  autoComplete="name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  aria-invalid={Boolean(errors.displayName) || undefined}
                  aria-describedby={errors.displayName ? 'name-error' : undefined}
                  autoFocus
                  required
                />
                <FieldError id="name-error">{errors.displayName}</FieldError>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  aria-invalid={Boolean(errors.email) || undefined}
                  aria-describedby={errors.email ? 'email-error' : undefined}
                  required
                />
                <FieldError id="email-error">{errors.email}</FieldError>
              </div>
              <UsernameField
                value={effectiveUsername}
                onChange={(v) => {
                  setUsernameTouched(true);
                  setUsername(v);
                }}
                onState={setUsernameState}
                error={errors.username}
              />
              <PasswordField
                value={password}
                onChange={setPassword}
                isNew
                error={errors.password}
              />
              <Button type="submit" className="w-full">
                Continue
              </Button>
            </form>
            <p className="text-center text-sm text-muted-foreground">
              Already have an account?{' '}
              <Link
                href={`/sign-in?next=${encodeURIComponent(next)}`}
                className="font-medium text-primary underline-offset-2 hover:underline"
              >
                Sign in
              </Link>
            </p>
          </div>
        )}

        {step === 'avatar' && (
          <div className="space-y-5">
            <div className="flex items-center gap-3">
              <Avatar avatar={avatar} name={displayName} size={56} animated />
              <div>
                <p className="font-medium">{displayName.trim()}</p>
                <p className="text-sm text-muted-foreground">
                  @{normaliseUsername(effectiveUsername)}
                </p>
              </div>
            </div>
            <AvatarPicker value={avatar} onChange={setAvatar} name={displayName} />
            <div className="flex items-center justify-between">
              {back}
              <Button type="button" onClick={() => setStep('consent')}>
                Continue
              </Button>
            </div>
          </div>
        )}

        {step === 'consent' && (
          <form onSubmit={create} className="space-y-5">
            <ConsentFields value={consent} onChange={setConsent} />
            <FieldError id="form-error">{errors.form}</FieldError>
            <div className="flex items-center justify-between">
              {back}
              <Button
                type="submit"
                disabled={busy !== null || !consent.terms || !consent.privacy || !consent.adult}
              >
                {busy === 'create' && <Loader2 aria-hidden className="animate-spin" />}
                Create account
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

export default function SignUpPage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-8 px-4 py-12">
      <Logo />
      <Suspense fallback={<div className="h-96 w-full max-w-md" />}>
        <SignUpForm />
      </Suspense>
    </main>
  );
}
