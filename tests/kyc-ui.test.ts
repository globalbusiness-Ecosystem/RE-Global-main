import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { KYC_LABELS, kl, type KycLabelKey } from '@/lib/kyc-labels';

const LANGS = ['en', 'ar', 'fr', 'es', 'pt', 'ur', 'zh'] as const;
const keys = Object.keys(KYC_LABELS) as KycLabelKey[];
const src = (p: string) => readFileSync(p, 'utf8');

describe('kyc labels', () => {
  it('has all 7 languages, non-empty, and ar/ur/zh differ from English', () => {
    for (const k of keys) for (const l of LANGS) expect(KYC_LABELS[k][l].trim().length, `${k}.${l}`).toBeGreaterThan(0);
    for (const k of keys) for (const l of ['ar', 'ur', 'zh'] as const) expect(KYC_LABELS[k][l], `${k}.${l}`).not.toBe(KYC_LABELS[k].en);
  });
  it('falls back to English for hostile codes and fills the reason', () => {
    for (const bad of ['__proto__', 'constructor', 'xx', undefined]) expect(kl('title', bad)).toBe('Identity verification');
    for (const l of LANGS) expect(KYC_LABELS.rejected[l]).toContain('{reason}');
    expect(kl('rejected', 'fr', { reason: 'Nom illisible' })).toContain('Nom illisible');
  });
  it('every key is used by the page or the card button', () => {
    const all = src('app/kyc/page.tsx') + src('components/card-pay-button.tsx') + src('components/header.tsx') + src('components/verified-badge.tsx') + src('lib/kyc-mail.ts');
    for (const k of keys) {
      const viaMsg = ['invalid','failed','photosMissing','photoBad'].includes(k) && all.includes('kl(msg');
      const viaQuoted = all.includes(`'${k}'`);
      expect(all.includes(`kl('${k}'`) || viaMsg || viaQuoted, k).toBe(true);
    }
  });
});

describe('wiring', () => {
  it('the card button sends people who must verify to /kyc', () => {
    const s = src('components/card-pay-button.tsx');
    expect(s).toContain("'kyc_required'");
    expect(s).toContain('href="/kyc"');
  });
  it('the admin panel is in the identity and compliance section and a rejection needs a reason', () => {
    expect(src('components/admin/trust-tab.tsx')).toContain('KycPanel');
    expect(src('components/admin/payments-tab.tsx')).not.toContain('KycPanel');
    expect(src('components/admin/kyc-panel.tsx')).toContain("/api/admin/kyc");
    expect(src('components/admin/kyc-panel.tsx')).toMatch(/reasonLabel: t\('rejectPrompt'\), requireReason: true/);
  });
  it('the page shows the form to anyone who can send a request (none or rejected); Pi accounts see it as optional', () => {
    const s = src('app/kyc/page.tsx');
    expect(s).toContain('!me.required');
    expect(s).toContain("me.status === 'none' || me.status === 'rejected'");
  });
});

describe('identity page look', () => {
  it('uses the photo cards with a tip guide and three steps', () => {
    const s = src('app/kyc/page.tsx');
    expect(s).toContain('KycPhotoSlot');
    expect(s).toContain("'tipLight'");
    expect(s).toContain("stepHead(1, 'stepData')");
  });
  it('the photo card is accessible and opens the camera for the selfie', () => {
    const c = src('components/kyc-photo-slot.tsx');
    expect(c).toContain('aria-label={title}');
    expect(c).toContain("capture: 'user'");
    expect(c).toContain('URL.revokeObjectURL');
  });
});
