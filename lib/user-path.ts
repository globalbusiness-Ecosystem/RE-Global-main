// The two ways a person uses the platform. One definition, so screens and servers agree.
//  pi:    inside the Pi Browser. Signed in by Pi itself, pays in Pi.
//  web:   outside it, signed in with Google, e-mail link or fingerprint ("web_" accounts). Pays by card after the identity check.
//  guest: outside the Pi Browser and not signed in yet.
// The two accounts are separate on purpose: a web account is never treated as a Pi account.
export type UserPath = 'pi' | 'web' | 'guest';

export const WEB_UID_PREFIX = 'web_';

export function isWebUid(uid: unknown): boolean {
  return typeof uid === 'string' && uid.startsWith(WEB_UID_PREFIX) && uid.length > WEB_UID_PREFIX.length;
}

export function userPath(o: { inPiBrowser: boolean; signedIn: boolean }): UserPath {
  if (o.inPiBrowser) return 'pi';
  return o.signedIn ? 'web' : 'guest';
}

export type PathFacts = { identity: 'pi' | 'web' | 'none'; pays: 'pi' | 'card' | null; identityCheck: boolean };

/** What each path can do. identityCheck: a quick identity check (KYC) comes before paying. */
export function pathFacts(p: UserPath): PathFacts {
  if (p === 'pi') return { identity: 'pi', pays: 'pi', identityCheck: false };
  if (p === 'web') return { identity: 'web', pays: 'card', identityCheck: true };
  return { identity: 'none', pays: null, identityCheck: false };
}
