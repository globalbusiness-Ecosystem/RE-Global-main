import { readFileSync } from 'node:fs';

export const ADMIN_PANELS_CHECK = (key: string): boolean => readFileSync('lib/admin-panels-i18n.ts', 'utf8').includes(`'${key}': {`);
