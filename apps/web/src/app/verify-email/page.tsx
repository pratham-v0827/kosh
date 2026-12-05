'use client';

import { sendEmailVerification } from 'firebase/auth';
import { Loader2, MailCheck } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Logo } from '@/components/logo';
import { useAuth } from '@/components/providers/auth-provider';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { safeNext } from '@/lib/auth-links';

const RESEND_COOLDOWN_S = 60;

/** Email sign-ups verify their address before using Kosh (pre-hijacking defence, D5). */
function VerifyEmail() {
  const { user, account, loading, refreshAccount, signOut } = useAuth();
  const router = useRouter();
  const next = safeNext(useSearchParams().get('next'));
  const [cooldown, setCooldown] = useState(0);
  const [busy, setBusy] = useState<'resend' | 'check' | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (loading) return;
    if (!user) router.replace(`/sign-in?next=${encodeURIComponent(next)}`);
    else if (account?.emailVerified) router.replace(next);
  }, [loading, user, account, router, next]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  if (loading || !user || account?.emailVerified) {
    return <Skeleton className="h-80 w-full max-w-sm" />;
  }

  async function resend() {
    setBusy('resend');
    setNote(null);
    try {
      await sendEmailVerification(user!, {
        url: `${window.location.origin}/verify-email?next=${encodeURIComponent(next)}`,
      });
      setCooldown(RESEND_COOLDOWN_S);
      setNote('Sent. It can take a minute; check spam too.');
    } catch {
      setNote('Too many emails for now. Please wait a few minutes.');
    } finally {
      setBusy(null);
    }
  }

  async function check() {
    setBusy('check');
    setNote(null);
    const status = await refreshAccount().catch(() => null);
    setBusy(null);
    if (status?.emailVerified) router.replace(next);
    else setNote('Not verified yet. Open the link in the email, then try again.');
  }

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>
          <h1 className="text-2xl font-semibold">Verify your email</h1>
        </CardTitle>
        <CardDescription>One quick step to keep your account safe.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex gap-3 rounded-lg bg-accent p-4 text-sm text-accent-foreground">
          <MailCheck aria-hidden className="size-5 shrink-0" />
          <p>
            We sent a link to <strong className="break-all">{user.email}</strong>. Open it, then
            come back here.
          </p>
        </div>
        <Button className="w-full" onClick={check} disabled={busy !== null}>
          {busy === 'check' && <Loader2 aria-hidden className="animate-spin" />}I have verified it
        </Button>
        <Button
          variant="outline"
          className="w-full"
          onClick={resend}
          disabled={busy !== null || cooldown > 0}
        >
          {busy === 'resend' && <Loader2 aria-hidden className="animate-spin" />}
          {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend the email'}
        </Button>
        <p role="status" aria-live="polite" className="min-h-5 text-sm text-muted-foreground">
          {note}
        </p>
        <button
          type="button"
          onClick={() => void signOut()}
          className="text-sm text-muted-foreground underline-offset-2 hover:underline"
        >
          Use a different account
        </button>
      </CardContent>
    </Card>
  );
}

export default function VerifyEmailPage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-8 px-4 py-12">
      <Logo />
      <Suspense fallback={<Skeleton className="h-80 w-full max-w-sm" />}>
        <VerifyEmail />
      </Suspense>
    </main>
  );
}
