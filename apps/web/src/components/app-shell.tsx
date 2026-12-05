'use client';

import {
  FileUp,
  History,
  LayoutDashboard,
  List,
  LogOut,
  Plus,
  Search,
  Settings,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { Avatar } from '@/components/account/avatar';
import { CommandPalette, openCommandPalette } from '@/components/command-palette';
import { Logo } from '@/components/logo';
import { RefreshControl } from '@/components/refresh-control';
import { useAuth } from '@/components/providers/auth-provider';
import { ViewControls } from '@/components/view-controls';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useProfile } from '@/lib/hooks';
import { cn } from '@/lib/utils';

const NAV = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/holdings', label: 'Holdings', icon: List },
  { href: '/history', label: 'History', icon: History },
  { href: '/import', label: 'Import', icon: FileUp },
  { href: '/manual/new', label: 'Add holding', icon: Plus },
  { href: '/settings', label: 'Settings', icon: Settings },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, signOut } = useAuth();
  const profileDoc = useProfile();
  const profile = profileDoc.status === 'ready' ? profileDoc.data : null;
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-primary px-3 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-40 border-b bg-background/90 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-3 px-4 lg:gap-6">
          <Logo href="/dashboard" size={28} />
          <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
            {NAV.filter((n) => n.href !== '/settings').map((n) => (
              <Link
                key={n.href}
                href={n.href}
                aria-current={isActive(n.href) ? 'page' : undefined}
                className={cn(
                  'rounded-md px-2 py-2 text-sm font-medium whitespace-nowrap lg:px-3 text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground',
                  isActive(n.href) && 'bg-accent text-accent-foreground',
                )}
              >
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <ViewControls />
            <RefreshControl compact />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" aria-label="Account menu" className="gap-2">
                  <Avatar
                    avatar={profile?.avatar}
                    name={profile?.displayName ?? user?.displayName ?? user?.email ?? '?'}
                    photoUrl={user?.photoURL}
                    size={28}
                  />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel className="font-normal">
                  <span className="block truncate font-medium">
                    {profile?.displayName ?? user?.email ?? 'Signed in'}
                  </span>
                  {profile?.username && (
                    <span className="block truncate text-xs text-muted-foreground">
                      @{profile.username}
                    </span>
                  )}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={openCommandPalette}>
                  <Search aria-hidden /> Search and commands
                  <DropdownMenuShortcut>Ctrl K</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => router.push('/history')}>
                  <History aria-hidden /> Refresh history
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => router.push('/settings')}>
                  <Settings aria-hidden /> Settings
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={async () => {
                    await signOut();
                    router.replace('/sign-in');
                  }}
                >
                  <LogOut aria-hidden /> Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>
      <CommandPalette />

      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-24 md:pb-10">
        {children}
      </main>

      <footer className="mx-auto hidden w-full max-w-6xl px-4 pb-6 text-xs text-muted-foreground md:block">
        Not investment advice. Not affiliated with any broker, registrar or exchange.
      </footer>

      {/* Mobile bottom navigation (≤ md). Targets are ≥ 44px tall. */}
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t bg-background pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {NAV.filter((n) => n.href !== '/history').map((n) => (
          <Link
            key={n.href}
            href={n.href}
            aria-current={isActive(n.href) ? 'page' : undefined}
            className={cn(
              'flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-muted-foreground',
              isActive(n.href) && 'text-primary',
            )}
          >
            <n.icon aria-hidden className="size-5" />
            {n.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
