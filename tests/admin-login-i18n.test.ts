import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { LOGIN } from '@/lib/admin-panels-i18n';

const read = (p: string) => readFileSync(p, 'utf8');
const ARABIC = new RegExp('[' + String.fromCharCode(0x600) + '-' + String.fromCharCode(0x6ff) + ']');
const page = read('app/admin/page.tsx');
const login = page.slice(page.indexOf('const handleLogin'), page.indexOf('if (checkingSession)')) + page.slice(page.indexOf('if (!authenticated)'), page.indexOf('<AdminLangContext.Provider'));

describe('the admin sign-in screen: Arabic and English', () => {
  it('both languages filled, English without Arabic letters', () => {
    for (const [k, v] of Object.entries(LOGIN)) {
      expect(v.ar.length, `${k} ar`).toBeGreaterThan(0);
      expect(v.en.length, `${k} en`).toBeGreaterThan(0);
      expect(ARABIC.test(v.en), `${k} en has Arabic letters`).toBe(false);
    }
  });
  it('the sign-in code has no Arabic letters of its own', () => {
    expect(ARABIC.test(login.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n'))).toBe(false);
  });
  it('every message and label the screen asks for exists', () => {
    for (const m of login.matchAll(/\b(?:L|setLoginError)\('([A-Za-z]+)'/g)) expect(m[1] in LOGIN, m[1]).toBe(true);
    for (const k of ['tooMany', 'pinBad', 'pinOrCodeBad', 'staffBad', 'codeWrong', 'codeNeeded', 'netError', 'enrollFail', 'enrollCodeBad', 'enrolled', 'pinFirst', 'passkeyPinBad', 'passkeyCancel', 'passkeyBad', 'genericError']) expect(login, k).toContain(`'${k}'`);
  });
  it('the error is kept as a key, so it changes language together with the screen', () => {
    expect(page).toContain("useState<keyof typeof LOGIN | ''>('')");
    expect(page).toContain('{L(loginError)}');
  });
  it('the screen follows the chosen language and offers the switch before signing in', () => {
    const screen = page.slice(page.indexOf('if (!authenticated)'), page.indexOf('<AdminLangContext.Provider'));
    expect(screen).toContain('dir={dirOf(lang)}');
    expect(screen).not.toContain('dir="rtl"');
    expect(screen).toContain('setLang(otherLang(lang))');
  });
});
