'use client';

import { AVATARS, type AvatarGroup } from '@kosh/contracts';
import { useId, useState } from 'react';
import { cn } from '@/lib/utils';

/**
 * Built-in avatars (docs/m3.5/auth-design.md §7): Microsoft Fluent Emoji 3D faces (MIT), in
 * public/avatars/<id>.png; source and licence of each file in public/avatars/LICENSES.md. If an
 * image fails to load, an ORIGINAL portrait drawn in code stands in. Motion is CSS only and
 * switched off under prefers-reduced-motion.
 */
export const AVATAR_IMAGES_READY = true;

const SKIN = ['#f6d5bd', '#e8b48e', '#c98d62', '#93603f', '#5f3b26'];
const HAIR = ['#2b1d16', '#5a3825', '#a5682a', '#d9a441', '#9c3b1f', '#c9c9c9'];
const BACKGROUNDS = [
  ['#c7d2fe', '#a5b4fc'],
  ['#bbf7d0', '#86efac'],
  ['#fde68a', '#fcd34d'],
  ['#fbcfe8', '#f9a8d4'],
  ['#bae6fd', '#7dd3fc'],
  ['#ddd6fe', '#c4b5fd'],
];

interface Look {
  skin: string;
  hair: string;
  bg: [string, string];
  long: boolean;
  beard: boolean;
  glasses: boolean;
  turban: boolean;
  scarf: boolean;
  curly: boolean;
  older: boolean;
}

function lookOf(id: string): Look {
  const meta = AVATARS.find((a) => a.id === id);
  const label = (meta?.label ?? '').toLowerCase();
  const n = Number(id.slice(1)) || 1;
  const toneByLabel = [
    'light skin',
    'medium-light',
    'medium skin',
    'medium-dark',
    'dark skin',
  ].findIndex((t) => label.includes(t));
  const older = label.includes('older');
  return {
    skin: SKIN[toneByLabel >= 0 ? toneByLabel : (n * 2) % SKIN.length]!,
    hair: older ? HAIR[5]! : label.includes('red hair') ? HAIR[4]! : HAIR[n % 4]!,
    bg: BACKGROUNDS[n % BACKGROUNDS.length] as [string, string],
    long: meta?.group === 'women',
    beard: label.includes('beard'),
    glasses: label.includes('glasses'),
    turban: label.includes('turban'),
    scarf: label.includes('headscarf'),
    curly: label.includes('curly'),
    older,
  };
}

/** An original, generated portrait for a built-in avatar id. */
function GeneratedAvatar({ id, size }: { id: string; size: number }) {
  const l = lookOf(id);
  const gid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden className="block">
      <defs>
        <linearGradient id={`bg${gid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={l.bg[0]} />
          <stop offset="1" stopColor={l.bg[1]} />
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" r="32" fill={`url(#bg${gid})`} />
      {l.long && !l.scarf && <path d="M14 34c0-16 8-24 18-24s18 8 18 24v14H14z" fill={l.hair} />}
      <path d="M12 64c0-12 9-19 20-19s20 7 20 19z" fill={l.scarf ? '#0f766e' : '#4f46e5'} />
      <rect x="27" y="38" width="10" height="9" rx="3" fill={l.skin} />
      {l.scarf && (
        <path
          d="M15 36c0-15 7-24 17-24s17 9 17 24c0 6-4 10-8 12H23c-4-2-8-6-8-12z"
          fill="#14b8a6"
        />
      )}
      <ellipse cx="32" cy="30" rx="11" ry="12.5" fill={l.skin} />
      {!l.scarf && !l.turban && (
        <path
          d={
            l.curly
              ? 'M20 28c-2-10 4-16 12-16s14 6 12 16c-2-4-4-6-6-6-2 2-4 2-6 0-2 2-4 2-6 0-2 0-4 2-6 6z'
              : 'M20.5 27c0-9 5-14.5 11.5-14.5S43.5 18 43.5 27c-3-5-7-7-11.5-7S23.5 22 20.5 27z'
          }
          fill={l.hair}
        />
      )}
      {l.turban && (
        <path d="M19 25c0-9 6-14 13-14s13 5 13 14c-4-3-8-4-13-4s-9 1-13 4z" fill="#ea580c" />
      )}
      <circle cx="27.5" cy="30" r="1.5" fill="#1f2937" />
      <circle cx="36.5" cy="30" r="1.5" fill="#1f2937" />
      <path
        d="M28.5 36c2 1.6 5 1.6 7 0"
        stroke="#7c2d12"
        strokeWidth="1.4"
        fill="none"
        strokeLinecap="round"
      />
      {l.glasses && (
        <g stroke="#111827" strokeWidth="1.2" fill="none">
          <circle cx="27.5" cy="30" r="3.6" />
          <circle cx="36.5" cy="30" r="3.6" />
          <path d="M31.1 30h1.8" />
        </g>
      )}
      {l.beard && (
        <path d="M22 33c1 9 5 12 10 12s9-3 10-12c-2 3-5 4-10 4s-8-1-10-4z" fill={l.hair} />
      )}
      {l.older && <path d="M24 26.5h6M34 26.5h6" stroke="#9ca3af" strokeWidth="1" />}
    </svg>
  );
}

const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => [...p][0]!.toUpperCase())
    .join('') || '?';

export interface AvatarProps {
  /** Built-in id, "google" or "initials". */
  avatar?: string | null;
  name: string;
  /** The Google account photo (https only), used when avatar is "google". */
  photoUrl?: string | null;
  size?: number;
  /** Gentle float, only when the user allows motion. */
  animated?: boolean;
  className?: string;
}

export function Avatar({ avatar, name, photoUrl, size = 40, animated, className }: AvatarProps) {
  const [broken, setBroken] = useState(false);
  const builtin = avatar && AVATARS.some((a) => a.id === avatar) ? avatar : null;
  const google = avatar === 'google' && photoUrl?.startsWith('https://') && !broken;
  return (
    // BUG-030: decorative. The name is always given by the surrounding text or label; visible
    // initials inside a labelled button ("Account menu") broke WCAG 2.5.3 Label in Name.
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full',
        builtin || google ? 'bg-accent' : 'bg-primary text-primary-foreground',
        animated && 'motion-safe:animate-[avatar-float_6s_ease-in-out_infinite]',
        className,
      )}
      style={{ width: size, height: size }}
    >
      {google ? (
        // eslint-disable-next-line @next/next/no-img-element -- a remote, user-specific photo
        <img
          src={photoUrl!}
          alt=""
          width={size}
          height={size}
          referrerPolicy="no-referrer"
          onError={() => setBroken(true)}
          className="size-full object-cover"
        />
      ) : builtin && AVATAR_IMAGES_READY && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element -- small static asset
        <img
          src={`/avatars/${builtin}.png`}
          loading="lazy"
          decoding="async"
          alt=""
          width={size}
          height={size}
          onError={() => setBroken(true)}
          className="size-full object-cover"
        />
      ) : builtin ? (
        <GeneratedAvatar id={builtin} size={size} />
      ) : (
        // BUG-030: drawn by CSS, not text in the page. Label-in-Name checks count visual text
        // even when aria-hidden, so initials inside "Account menu" made the label mismatch.
        <span
          data-initials={initialsOf(name)}
          className="font-semibold before:content-[attr(data-initials)]"
          style={{ fontSize: Math.max(12, size * 0.4) }}
        />
      )}
    </span>
  );
}

const GROUPS: { id: 'all' | AvatarGroup; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'women', label: 'Women' },
  { id: 'men', label: 'Men' },
  { id: 'neutral', label: 'Neutral' },
];

/** Choose one of the 30 built-in avatars (or the Google photo). A radio group: arrow keys work. */
export function AvatarPicker({
  value,
  onChange,
  name,
  photoUrl,
}: {
  value: string;
  onChange: (avatar: string) => void;
  name: string;
  photoUrl?: string | null;
}) {
  const [group, setGroup] = useState<'all' | AvatarGroup>('all');
  const shown = AVATARS.filter((a) => group === 'all' || a.group === group);
  const options = [
    ...(photoUrl ? [{ id: 'google', label: 'Your Google photo' }] : []),
    ...shown.map((a) => ({ id: a.id, label: a.label })),
  ];
  return (
    <div className="space-y-3">
      <div role="tablist" aria-label="Avatar style" className="flex flex-wrap gap-1">
        {GROUPS.map((g) => (
          <button
            key={g.id}
            type="button"
            role="tab"
            aria-selected={group === g.id}
            onClick={() => setGroup(g.id)}
            className={cn(
              'min-h-8 rounded-md border px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground',
              group === g.id && 'border-primary bg-accent text-accent-foreground',
            )}
          >
            {g.label}
          </button>
        ))}
      </div>
      <div role="radiogroup" aria-label="Avatar" className="grid grid-cols-5 gap-2 sm:grid-cols-6">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={value === o.id}
            aria-label={o.label}
            title={o.label}
            onClick={() => onChange(o.id)}
            className={cn(
              'mx-auto flex w-fit items-center justify-center rounded-full p-0.5 transition-transform motion-safe:hover:scale-105',
              value === o.id &&
                'ring-2 ring-primary ring-offset-2 ring-offset-background motion-safe:scale-105',
            )}
          >
            <Avatar avatar={o.id} name={name} photoUrl={photoUrl} size={48} />
          </button>
        ))}
      </div>
    </div>
  );
}
