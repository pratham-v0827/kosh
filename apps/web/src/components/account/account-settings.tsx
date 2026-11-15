'use client';

import {
  EmailAuthProvider,
  GoogleAuthProvider,
  browserPopupRedirectResolver,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  signInWithCustomToken,
} from 'firebase/auth';
import { collection, onSnapshot, orderBy, query, type Timestamp } from 'firebase/firestore';
import { Loader2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Avatar, AvatarPicker } from '@/components/account/avatar';
import { FieldError, PasswordField, UsernameField } from '@/components/account/fields';
import { useAuth } from '@/components/providers/auth-provider';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ApiRequestError, api } from '@/lib/api';
import { clientAuth, clientDb } from '@/lib/firebase/client';
import { type Profile, useProfile } from '@/lib/hooks';
import { loadRemembered, rememberAccount, saveRemembered } from '@/lib/remembered-accounts';

/** Settings → Profile: avatar, name and username. */
export function ProfileSettings() {
  const { user } = useAuth();
  const profile = useProfile();
  if (profile.status !== 'ready' || !profile.data || !user) return null;
  return (
    <ProfileForm
      key={JSON.stringify(profile.data)}
      profile={profile.data}
      photoUrl={user.photoURL}
    />
  );
}

function ProfileForm({ profile, photoUrl }: { profile: Profile; photoUrl: string | null }) {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [username, setUsername] = useState(profile.username);
  const [avatar, setAvatar] = useState(profile.avatar);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const google = photoUrl?.startsWith('https://') ? photoUrl : null;
  const changed =
    displayName.trim() !== profile.displayName ||
    username !== profile.username ||
    avatar !== profile.avatar;

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api('/api/v1/profile', {
        method: 'PATCH',
        body: {
          ...(displayName.trim() !== profile.displayName
            ? { displayName: displayName.trim() }
            : {}),
          ...(username !== profile.username ? { username } : {}),
          ...(avatar !== profile.avatar ? { avatar } : {}),
        },
      });
      const uid = clientAuth().currentUser?.uid;
      const mine = loadRemembered().find((a) => a.uid === uid);
      if (mine) {
        saveRemembered(
          rememberAccount(loadRemembered(), {
            ...mine,
            displayName: displayName.trim(),
            username: username.trim().toLowerCase().replace(/^@/, ''),
            avatar,
          }),
        );
      }
      toast.success('Profile saved');
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Could not save. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Profile</CardTitle>
        <CardDescription>How Kosh greets you. Your username also signs you in.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={save} className="space-y-5">
          <div className="flex items-center gap-3">
            <Avatar avatar={avatar} name={displayName} photoUrl={google} size={56} animated />
            <div className="min-w-0">
              <p className="truncate font-medium">{displayName}</p>
              <p className="truncate text-sm text-muted-foreground">@{username}</p>
            </div>
          </div>
          <AvatarPicker value={avatar} onChange={setAvatar} name={displayName} photoUrl={google} />
          <div className="space-y-1.5">
            <Label htmlFor="profile-name">Name</Label>
            <Input
              id="profile-name"
              autoComplete="name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </div>
          <UsernameField value={username} onChange={setUsername} current={profile.username} />
          {username !== profile.username && (
            <p className="text-xs text-muted-foreground">
              Your old username is kept free for you for 30 days, so nobody can take it straight
              away.
            </p>
          )}
          <FieldError id="profile-error">{error}</FieldError>
          <Button type="submit" disabled={busy || !changed}>
            {busy && <Loader2 aria-hidden className="animate-spin" />}
            Save profile
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

interface ConsentRow {
  id: string;
  type: string;
  version: string;
  accepted: boolean;
  at: Timestamp | null;
}

const CONSENT_ORDER = ['terms', 'privacy', 'adult', 'emails'];

const CONSENT_LABEL: Record<string, string> = {
  terms: 'Terms',
  privacy: 'Privacy notice',
  adult: '18 or older',
  emails: 'Summary emails',
};

/** Settings → Security: password, sign-in methods, sign out everywhere, consent history. */
export function SecuritySettings() {
  const { user, signOut } = useAuth();
  const router = useRouter();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'password' | 'everywhere' | null>(null);
  const [consents, setConsents] = useState<ConsentRow[]>([]);

  useEffect(() => {
    if (!user) return;
    return onSnapshot(
      query(collection(clientDb(), `users/${user.uid}/consents`), orderBy('at', 'desc')),
      (s) =>
        setConsents(
          s.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<ConsentRow, 'id'>) }))
            // Records of one sign-up share a timestamp: a fixed order within it, not a random one.
            .sort(
              (a, b) =>
                (b.at?.toMillis() ?? 0) - (a.at?.toMillis() ?? 0) ||
                CONSENT_ORDER.indexOf(a.type) - CONSENT_ORDER.indexOf(b.type),
            ),
        ),
      () => setConsents([]),
    );
  }, [user]);

  if (!user) return null;
  const hasPassword = user.providerData.some((p) => p.providerId === 'password');
  const hasGoogle = user.providerData.some((p) => p.providerId === 'google.com');

  async function changePassword(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy('password');
    // SEC-016: the secrets do not stay in the page once submitted.
    const oldSecret = current;
    const newSecret = next;
    setCurrent('');
    setNext('');
    try {
      // A fresh sign-in first: the server only accepts this within 5 minutes of one.
      if (hasPassword) {
        await reauthenticateWithCredential(
          user!,
          EmailAuthProvider.credential(user!.email ?? '', oldSecret),
        );
      } else {
        await reauthenticateWithPopup(
          user!,
          new GoogleAuthProvider(),
          browserPopupRedirectResolver,
        );
      }
      const { token } = await api<{ token: string }>('/api/v1/auth/password', {
        method: 'PUT',
        body: { password: newSecret },
      });
      await signInWithCustomToken(clientAuth(), token); // this device stays signed in
      toast.success(
        hasPassword
          ? 'Password changed. Other devices were signed out.'
          : 'Password added. You can now also sign in with your username or email.',
      );
    } catch (err) {
      const code = (err as { code?: string }).code;
      setError(
        code === 'auth/invalid-credential' || code === 'auth/wrong-password'
          ? 'Your current password is not right'
          : err instanceof ApiRequestError
            ? err.message
            : 'Could not change the password. Please try again.',
      );
    } finally {
      setBusy(null);
    }
  }

  async function signOutEverywhere() {
    setBusy('everywhere');
    try {
      await api('/api/v1/auth/sessions', { method: 'DELETE' });
      await signOut();
      router.replace('/sign-in');
    } catch {
      toast.error('Could not sign out other devices. Please try again.');
      setBusy(null);
    }
  }

  const day = (t: Timestamp | null) =>
    t
      ? new Intl.DateTimeFormat('en-IN', {
          dateStyle: 'medium',
          timeStyle: 'short',
          timeZone: 'Asia/Kolkata',
        }).format(t.toDate())
      : 'just now';

  return (
    <Card>
      <CardHeader>
        <CardTitle>Security</CardTitle>
        <CardDescription>
          Signed in with{' '}
          {[hasGoogle && 'Google', hasPassword && 'a password'].filter(Boolean).join(' and ') ||
            'an email link'}
          .
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-8">
        <form onSubmit={changePassword} className="space-y-4">
          <h3 className="text-sm font-medium">
            {hasPassword ? 'Change password' : 'Add a password'}
          </h3>
          {!hasPassword && (
            <p className="text-sm text-muted-foreground">
              You signed up with Google. Add a password to also sign in with your username or email.
              You will confirm with Google first.
            </p>
          )}
          {hasPassword && (
            <PasswordField label="Current password" value={current} onChange={setCurrent} />
          )}
          <PasswordField label="New password" value={next} onChange={setNext} isNew />
          <FieldError id="security-error">{error}</FieldError>
          <Button
            type="submit"
            disabled={busy !== null || next.length === 0 || (hasPassword && !current)}
          >
            {busy === 'password' && <Loader2 aria-hidden className="animate-spin" />}
            {hasPassword ? 'Change password' : 'Add password'}
          </Button>
        </form>

        <div className="space-y-2">
          <h3 className="text-sm font-medium">Devices</h3>
          <p className="text-sm text-muted-foreground">
            Signs out every browser and phone signed in to your account, this one included.
          </p>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" disabled={busy !== null}>
                Sign out of all devices
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Sign out everywhere?</AlertDialogTitle>
                <AlertDialogDescription>
                  Every device, including this one, will need to sign in again.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={() => void signOutEverywhere()}>
                  Sign out everywhere
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>

        <div className="space-y-2">
          <h3 className="text-sm font-medium">Your consent</h3>
          {consents.length === 0 ? (
            <p className="text-sm text-muted-foreground">No consent records yet.</p>
          ) : (
            <ul className="divide-y rounded-lg border text-sm">
              {consents.map((c) => (
                <li
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                >
                  <span>
                    {CONSENT_LABEL[c.type] ?? c.type}:{' '}
                    <span className={c.accepted ? 'text-gain' : 'text-muted-foreground'}>
                      {c.accepted ? 'agreed' : 'declined'}
                    </span>
                  </span>
                  <span className="text-xs text-muted-foreground">
                    v{c.version} · {day(c.at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
