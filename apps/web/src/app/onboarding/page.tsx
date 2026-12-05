'use client';

import { CONSENT_VERSION, DisplayNameSchema, usernameFromName } from '@kosh/contracts';
import { Loader2 } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useEffect, useState } from 'react';
import { Avatar, AvatarPicker } from '@/components/account/avatar';
import {
  type ConsentChoices,
  ConsentFields,
  FieldError,
  UsernameField,
} from '@/components/account/fields';
import { Logo } from '@/components/logo';
import { useAuth } from '@/components/providers/auth-provider';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiRequestError, api } from '@/lib/api';
import { safeNext } from '@/lib/auth-links';
import { loadRemembered, rememberAccount, saveRemembered } from '@/lib/remembered-accounts';

/**
 * Finish setting up an account that has no Kosh profile yet: a Google sign-up, or an account from
 * before M3.5. Name and photo come from Google (basic scopes only; no birthday or gender, D4).
 */
function Onboarding() {
  const { user, account, loading, refreshAccount, signOut } = useAuth();
  const router = useRouter();
  const next = safeNext(useSearchParams().get('next'));
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [username, setUsername] = useState<string | null>(null);
  const [avatar, setAvatar] = useState<string | null>(null);
  const [consent, setConsent] = useState<ConsentChoices>({
    terms: false,
    privacy: false,
    adult: false,
    emails: false,
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (loading) return;
    if (!user) router.replace(`/sign-in?next=${encodeURIComponent(next)}`);
    else if (account && !account.emailVerified)
      router.replace(`/verify-email?next=${encodeURIComponent(next)}`);
    else if (account?.hasProfile) router.replace(next);
  }, [loading, user, account, router, next]);

  if (loading || !user || !account || account.hasProfile || !account.emailVerified) {
    return <Skeleton className="h-[32rem] w-full max-w-md" />;
  }

  const photoUrl = user.photoURL?.startsWith('https://') ? user.photoURL : null;
  const name = displayName ?? user.displayName ?? user.email?.split('@')[0] ?? '';
  const handle = username ?? usernameFromName(name, (min) => min);
  const chosenAvatar = avatar ?? (photoUrl ? 'google' : 'w01');

  async function finish(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const n = DisplayNameSchema.safeParse(name);
    if (!n.success) {
      setError(n.error.issues[0]!.message);
      return;
    }
    setBusy(true);
    try {
      const r = await api<{ username: string }>('/api/v1/profile', {
        method: 'POST',
        body: {
          displayName: name.trim(),
          username: handle,
          avatar: chosenAvatar,
          consent: { version: CONSENT_VERSION, ...consent },
        },
      });
      await refreshAccount();
      saveRemembered(
        rememberAccount(loadRemembered(), {
          uid: user!.uid,
          username: r.username,
          displayName: name.trim(),
          avatar: chosenAvatar,
          ...(photoUrl ? { photoUrl } : {}),
          provider: user!.providerData.some((p) => p.providerId === 'password')
            ? 'password'
            : 'google.com',
        }),
      );
      router.replace(next);
    } catch (err) {
      setBusy(false);
      setError(
        err instanceof ApiRequestError ? err.message : 'Something went wrong. Please try again.',
      );
    }
  }

  return (
    <Card className="w-full max-w-md">
      <CardHeader className="items-center text-center">
        <div className="mb-2 flex justify-center motion-safe:animate-[avatar-pop_400ms_ease-out]">
          <Avatar avatar={chosenAvatar} name={name} photoUrl={photoUrl} size={72} animated />
        </div>
        <CardTitle>
          <h1 className="text-2xl font-semibold">Welcome, {name.split(/\s+/)[0] || 'there'}!</h1>
        </CardTitle>
        <CardDescription>A few details and you are in. You can change these later.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={finish} className="space-y-5">
          <div className="space-y-1.5">
            <Label htmlFor="name">Your name</Label>
            <Input
              id="name"
              autoComplete="name"
              value={name}
              onChange={(e) => setDisplayName(e.target.value)}
              required
            />
          </div>
          <UsernameField value={handle} onChange={setUsername} />
          <div className="space-y-2">
            <p className="text-sm font-medium">Avatar</p>
            <AvatarPicker
              value={chosenAvatar}
              onChange={setAvatar}
              name={name}
              photoUrl={photoUrl}
            />
          </div>
          <ConsentFields value={consent} onChange={setConsent} />
          <FieldError id="onboarding-error">{error}</FieldError>
          <Button
            type="submit"
            className="w-full"
            disabled={busy || !consent.terms || !consent.privacy || !consent.adult}
          >
            {busy && <Loader2 aria-hidden className="animate-spin" />}
            Continue to Kosh
          </Button>
          <button
            type="button"
            onClick={() => void signOut()}
            className="w-full text-center text-sm text-muted-foreground underline-offset-2 hover:underline"
          >
            Not now, sign me out
          </button>
        </form>
      </CardContent>
    </Card>
  );
}

export default function OnboardingPage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-8 px-4 py-12">
      <Logo />
      <Suspense fallback={<Skeleton className="h-[32rem] w-full max-w-md" />}>
        <Onboarding />
      </Suspense>
    </main>
  );
}
