import { describe, expect, test } from 'bun:test';
import { findViolations, lockUsers, readUserRoles, usersAddingRoles } from './roleGuard';

const m = (user: string, role: string) => ({
  user: `user:${user}`,
  relation: 'assignee',
  object: `role:${role}`,
});

describe('findViolations', () => {
  test('second role is rejected', () => {
    const v = findViolations([m('u1', 'B')], [], new Map([['user:u1', ['role:A']]]));
    expect(v).toEqual([{ user: 'user:u1', existingRoles: ['A'], requestedRole: 'B' }]);
  });
  test('moving (delete A + write B) is allowed', () => {
    expect(
      findViolations([m('u1', 'B')], [m('u1', 'A')], new Map([['user:u1', ['role:A']]]))
    ).toEqual([]);
  });
  test('writing the role the user already has is allowed', () => {
    expect(findViolations([m('u1', 'A')], [], new Map([['user:u1', ['role:A']]]))).toEqual([]);
  });
  test('one bulk request giving a user two new roles is rejected', () => {
    expect(findViolations([m('u1', 'A'), m('u1', 'B')], [], new Map())).toHaveLength(1);
  });
  test('ignores wildcard, userset and other relations', () => {
    const writes = [
      { user: 'user:*', relation: 'assignee', object: 'role:A' },
      { user: 'role:X#assignee', relation: 'assignee', object: 'role:A' },
      { user: 'user:u1', relation: 'can_view', object: 'module:m' },
    ];
    expect(findViolations(writes, [], new Map([['user:u1', ['role:A', 'role:B']]]))).toEqual([]);
    expect(usersAddingRoles(writes, [])).toEqual([]);
  });
});

describe('readUserRoles', () => {
  test('follows continuation tokens and keeps only assignee tuples', async () => {
    const pages = [
      { tuples: [{ key: m('u1', 'A') }], continuation_token: 't1' },
      { tuples: [{ key: { user: 'user:u1', relation: 'x', object: 'role:Z' } }] },
    ];
    let i = 0;
    expect(await readUserRoles(async () => pages[i++] ?? {}, 'user:u1')).toEqual(['role:A']);
  });
});

describe('lockUsers', () => {
  test('serialises check-then-write for the same user', async () => {
    const log: string[] = [];
    const run = async (name: string) => {
      const release = await lockUsers(['user:u1']);
      log.push(`${name}:start`);
      await new Promise((r) => setTimeout(r, 10));
      log.push(`${name}:end`);
      release();
    };
    await Promise.all([run('a'), run('b')]);
    expect(log).toEqual(['a:start', 'a:end', 'b:start', 'b:end']);
  });
});
