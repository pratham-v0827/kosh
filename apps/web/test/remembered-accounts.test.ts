import { describe, expect, it } from 'vitest';
import {
  findRemembered,
  forgetAccount,
  MAX_REMEMBERED,
  parseRemembered,
  type RememberedAccount,
  rememberAccount,
} from '@/lib/remembered-accounts';

const acc = (n: number, extra: Partial<RememberedAccount> = {}): RememberedAccount => ({
  uid: `u${n}`,
  username: `user${n}`,
  displayName: `User ${n}`,
  avatar: 'w01',
  provider: 'password',
  ...extra,
});

describe('remembered accounts (device-only welcome, D1)', () => {
  it('parses what is stored and drops anything malformed or unsafe', () => {
    expect(parseRemembered(null)).toEqual([]);
    expect(parseRemembered('not json')).toEqual([]);
    expect(parseRemembered('{"uid":"x"}')).toEqual([]);
    const stored = JSON.stringify([
      acc(1),
      { uid: 'bad' },
      acc(2, { photoUrl: 'javascript:alert(1)' }),
      acc(3, { provider: 'evil' as 'password' }),
    ]);
    expect(parseRemembered(stored).map((a) => a.uid)).toEqual(['u1']);
  });

  it('puts the latest sign-in first and keeps at most five', () => {
    let list: RememberedAccount[] = [];
    for (let i = 1; i <= 7; i++) list = rememberAccount(list, acc(i));
    expect(list).toHaveLength(MAX_REMEMBERED);
    expect(list[0]!.uid).toBe('u7');
    list = rememberAccount(list, acc(5, { displayName: 'Renamed' }));
    expect(list[0]).toMatchObject({ uid: 'u5', displayName: 'Renamed' });
    expect(list.filter((a) => a.uid === 'u5')).toHaveLength(1);
    expect(forgetAccount(list, 'u5').some((a) => a.uid === 'u5')).toBe(false);
  });

  it('finds a remembered account by username only (case and @ ignored)', () => {
    const list = [acc(1), acc(2)];
    expect(findRemembered(list, '  @USER2 ')?.uid).toBe('u2');
    expect(findRemembered(list, 'user2@example.test')).toBeNull();
    expect(findRemembered(list, 'stranger')).toBeNull();
  });
});
