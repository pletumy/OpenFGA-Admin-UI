import { describe, expect, test } from 'bun:test';
import type { AuthorizationModel } from '@openfga-admin/shared';
import {
  chunk,
  diffPerms,
  EVERYONE,
  humanize,
  matrixFromTuples,
  objectIdsFromChanges,
  permsToTuples,
  roleOfSubject,
  supportedRelations,
  usersWithManyRoles,
  validateRoleCode,
} from './roles';

describe('roleOfSubject', () => {
  test('maps usersets and wildcard', () => {
    expect(roleOfSubject('role:CS#assignee')).toBe('CS');
    expect(roleOfSubject('user:*')).toBe(EVERYONE);
    expect(roleOfSubject('user:abc')).toBeUndefined();
    expect(roleOfSubject('role:CS')).toBeUndefined();
  });
});

describe('matrixFromTuples', () => {
  test('groups module tuples by role and ignores the rest', () => {
    const m = matrixFromTuples([
      { user: 'role:CS#assignee', relation: 'can_view', object: 'module:portal' },
      { user: 'role:CS#assignee', relation: 'can_edit', object: 'module:revenue_plans' },
      { user: 'user:*', relation: 'can_access', object: 'module:portal' },
      { user: 'user:1', relation: 'assignee', object: 'role:CS' },
      { user: 'role:CS', relation: 'step_role', object: 'revenue_plan:p1' },
    ]);
    expect([...(m.get('CS') ?? [])].sort()).toEqual([
      'module:portal#can_view',
      'module:revenue_plans#can_edit',
    ]);
    expect([...(m.get(EVERYONE) ?? [])]).toEqual(['module:portal#can_access']);
    expect(m.size).toBe(2);
  });
});

describe('supportedRelations', () => {
  const model = {
    id: 'm',
    schema_version: '1.1',
    type_definitions: [
      {
        type: 'module',
        metadata: {
          relations: {
            can_view: {
              directly_related_user_types: [
                { type: 'role', relation: 'assignee' },
                { type: 'user', wildcard: {} },
              ],
            },
            can_view_all: { directly_related_user_types: [{ type: 'role', relation: 'assignee' }] },
          },
        },
      },
    ],
  } as AuthorizationModel;
  test('splits role and wildcard relations', () => {
    expect(supportedRelations(model)).toEqual({
      role: ['can_view', 'can_view_all'],
      wildcard: ['can_view'],
    });
    expect(supportedRelations(undefined)).toEqual({ role: [], wildcard: [] });
  });
});

describe('diff and tuples', () => {
  test('diffPerms', () => {
    expect(diffPerms(new Set(['a#x', 'b#y']), new Set(['b#y', 'c#z']))).toEqual({
      added: ['c#z'],
      removed: ['a#x'],
    });
  });
  test('permsToTuples for a role and for everyone', () => {
    expect(permsToTuples('CS', ['module:portal#can_access'])).toEqual([
      { user: 'role:CS#assignee', relation: 'can_access', object: 'module:portal' },
    ]);
    expect(permsToTuples(EVERYONE, ['module:portal#can_access'])[0]?.user).toBe('user:*');
  });
});

describe('helpers', () => {
  test('validateRoleCode', () => {
    expect(validateRoleCode('', [])).toContain('required');
    expect(validateRoleCode('a b', [])).toContain('letters');
    expect(validateRoleCode('cs', ['CS'])).toContain('exists');
    expect(validateRoleCode('NEW_ROLE', ['CS'])).toBeUndefined();
  });
  test('objectIdsFromChanges', () => {
    const changes = [
      { tuple_key: { object: 'role:CS' } },
      { tuple_key: { object: 'role:CS' } },
      { tuple_key: { object: 'role:BD' } },
      { tuple_key: { object: 'module:portal' } },
    ];
    expect(objectIdsFromChanges(changes, 'role')).toEqual(['CS', 'BD']);
  });
  test('chunk and humanize', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(humanize('can_view_all')).toBe('View all');
    expect(humanize('revenue_plans')).toBe('Revenue plans');
  });
});

describe('usersWithManyRoles', () => {
  test('lists only users that hold more than one role', () => {
    const members = new Map([
      ['CS', ['user:a', 'user:b']],
      ['BD', ['user:b', 'user:c']],
    ]);
    expect(usersWithManyRoles(members)).toEqual(new Map([['user:b', ['CS', 'BD']]]));
  });
  test('empty when every user has one role', () => {
    expect(usersWithManyRoles(new Map([['CS', ['user:a']]])).size).toBe(0);
  });
});
