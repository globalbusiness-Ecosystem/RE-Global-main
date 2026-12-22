import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { partnerStep } from '@/lib/partner-path';
import { PARTNER_TEXT } from '@/lib/partners-i18n';

describe('partner path', () => {
  it('places the person on the right step', () => {
    expect(partnerStep({ signedIn: false, status: null })).toEqual({ current: 0, blocked: false });
    expect(partnerStep({ signedIn: true, status: null })).toEqual({ current: 1, blocked: false });
    expect(partnerStep({ signedIn: true, status: 'rejected' })).toEqual({ current: 1, blocked: false });
    expect(partnerStep({ signedIn: true, status: 'pending' })).toEqual({ current: 2, blocked: false });
    expect(partnerStep({ signedIn: true, status: 'approved', invited: 0 })).toEqual({ current: 3, blocked: false });
    expect(partnerStep({ signedIn: true, status: 'approved', invited: 2 })).toEqual({ current: 4, blocked: false });
    expect(partnerStep({ signedIn: true, status: 'suspended' })).toEqual({ current: 3, blocked: true });
  });
  it('every step text and both path notes exist in all seven languages', () => {
    for (const k of ['pathTitle', 'pathHere', 'pStep1', 'pStep1d', 'pStep2', 'pStep2d', 'pStep3', 'pStep3d', 'pStep4', 'pStep4d', 'pathNotePi', 'pathNoteWeb'] as const) {
      for (const l of ['en', 'ar', 'fr', 'es', 'pt', 'ur', 'zh'] as const) expect(PARTNER_TEXT[k][l].length, `${k}.${l}`).toBeGreaterThan(1);
    }
  });
  it('the hub shows the path and does not treat a web account as a Pi one', () => {
    const hub = readFileSync('components/partners/partner-hub.tsx', 'utf8');
    expect(hub).toContain('<PartnerPath');
    expect(hub).toContain('isPiBrowser()');
  });
});
