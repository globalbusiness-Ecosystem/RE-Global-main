import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { HOME_CATEGORIES } from '@/lib/home-i18n';
import { PROJECT_TEXT } from '@/lib/partner-projects-i18n';
import { LINK_PAGES } from '@/lib/announcements';
import { filterProjects } from '@/components/partners/project-showcase';

const read = (f: string) => readFileSync(f, 'utf8');
const LANGS = ['en', 'ar', 'fr', 'es', 'pt', 'ur', 'zh'] as const;

describe('installment page', () => {
  it('has a home icon with a label in all seven languages', () => {
    for (const l of LANGS) expect((HOME_CATEGORIES as any).installment[l].length).toBeGreaterThan(1);
    expect(read('components/pages/home-page.tsx')).toContain("id: 'installment'");
  });
  it('is routed, has a back button and can be linked from announcements', () => {
    const app = read('app/page.tsx');
    expect(app).toContain("case 'installment':");
    expect(app).toContain("'offplan', 'installment'");
    expect((LINK_PAGES as readonly string[]).includes('installment')).toBe(true);
  });
  it('texts exist in all seven languages', () => {
    for (const k of ['instTitle', 'instTagline', 'instEmpty', 'instBack'] as const) for (const l of LANGS) expect((PROJECT_TEXT as any)[k][l].length, `${k} ${l}`).toBeGreaterThan(1);
  });
  it('shows only projects that have an instalment plan', () => {
    const list = [{ id: 'a', hasInstallments: true, title: 'A', city: 'x', company: 'c', kind: 'apartment', country: 'EG' }, { id: 'b', hasInstallments: false, title: 'B', city: 'x', company: 'c', kind: 'apartment', country: 'EG' }] as any;
    expect(filterProjects(list, { q: '', kind: '', country: '', installments: true }).map((p: any) => p.id)).toEqual(['a']);
    expect(read('components/pages/installment-page.tsx')).toContain('installmentsOnly');
  });
});
