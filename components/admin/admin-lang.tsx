'use client';

import { createContext, useContext } from 'react';
import type { AdminLang } from '@/lib/admin-i18n';
import { pick, type Bi, type Vars } from '@/lib/admin-panels-i18n';

// The admin page provides the language; the menus, the section bars and the translated panels read it. Outside the admin page it is Arabic.
export const AdminLangContext = createContext<{ lang: AdminLang; setLang: (l: AdminLang) => void }>({ lang: 'ar', setLang: () => undefined });
export const useAdminLang = () => useContext(AdminLangContext);

/** The texts of one panel in the chosen language: t('key', { n: 3 }). The panel never tests the language itself. */
export function useLabels<D extends Record<string, Bi>>(dict: D) {
  const { lang } = useAdminLang();
  return { lang, t: (key: keyof D & string, vars?: Vars) => pick(dict, key, lang, vars) };
}
