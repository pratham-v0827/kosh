import { describe, expect, it } from 'vitest';
import { sessionEnded } from '@/server/session-cutoff';

describe('sessionEnded (BUG-027)', () => {
  it('ends a sign-in from before or in the same second as the cut-off', () => {
    expect(sessionEnded(99, 100)).toBe(true);
    expect(sessionEnded(100, 100)).toBe(true); // same second: was let through
  });

  it('keeps a sign-in from after the cut-off, and any sign-in when there is none', () => {
    expect(sessionEnded(101, 100)).toBe(false);
    expect(sessionEnded(100, undefined)).toBe(false);
    expect(sessionEnded(100, 'not a number')).toBe(false);
  });
});
