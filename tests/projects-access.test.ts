import { describe, it, expect, vi } from 'vitest';
import { STAFF_ROLES, can, groupOf } from '@/lib/admin-roles';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/admin-guard', () => ({ isAdminRequest: async () => false }));
const touched = vi.hoisted(() => vi.fn());
vi.mock('@/lib/projects-server', () => ({ createProject: touched, editProject: touched, listProjects: touched, setProjectVisible: touched, importUnits: touched, syncUnits: touched }));
vi.mock('@/lib/admin-audit', () => ({ logAdmin: touched }));

import * as projects from '@/app/api/admin/projects/route';
import * as imports from '@/app/api/admin/projects/import/route';

describe('unit projects are owner-only', () => {
  it('no staff role may read or write them', () => {
    for (const p of ['/api/admin/projects', '/api/admin/projects/import']) {
      expect(groupOf(p)).toBe('owner');
      for (const role of STAFF_ROLES) for (const m of ['GET', 'POST', 'PATCH', 'PUT']) expect(can(role, 'owner', m)).toBe(false);
    }
  });
  it('every handler refuses a request the guard does not accept, before touching anything', async () => {
    const req = () => ({ nextUrl: new URL('https://x.test/api/admin/projects?id=a'), json: async () => ({}) }) as any;
    for (const h of [projects.GET, projects.POST, projects.PATCH, projects.PUT, imports.POST]) expect((await h(req())).status).toBe(401);
    expect(touched).not.toHaveBeenCalled();
  });
});
