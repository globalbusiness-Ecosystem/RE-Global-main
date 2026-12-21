import { describe, it, expect } from 'vitest';
import { isWebUid, pathFacts, userPath } from '@/lib/user-path';
import { payMethod } from '@/lib/pay-method';

describe('user paths', () => {
  it('inside the Pi Browser is always the Pi path, signed in or not', () => {
    expect(userPath({ inPiBrowser: true, signedIn: true })).toBe('pi');
    expect(userPath({ inPiBrowser: true, signedIn: false })).toBe('pi');
  });
  it('outside it, signed in is web and not signed in is guest', () => {
    expect(userPath({ inPiBrowser: false, signedIn: true })).toBe('web');
    expect(userPath({ inPiBrowser: false, signedIn: false })).toBe('guest');
  });
  it('web accounts are recognised by their name space only', () => {
    expect(isWebUid('web_abc123')).toBe(true);
    for (const x of ['web_', 'Web_abc', 'abc', '', null, undefined, 5]) expect(isWebUid(x)).toBe(false);
  });
  it('the facts agree with the payment method the buttons use', () => {
    expect(pathFacts('pi').pays).toBe('pi');
    expect(payMethod({ inPiBrowser: true, signedIn: false })).toBe('pi');
    expect(pathFacts('web')).toEqual({ identity: 'web', pays: 'card', identityCheck: true });
    expect(['card', 'card-soon']).toContain(payMethod({ inPiBrowser: false, signedIn: true }));
    expect(pathFacts('guest').pays).toBeNull();
    expect(payMethod({ inPiBrowser: false, signedIn: false })).toBe('signin');
  });
});
