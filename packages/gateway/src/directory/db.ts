import { SQL } from 'bun';
import { config } from '../config';
import { type DirectoryDb, type DirectoryUser, escapeLike, normalizeDatabaseUrl } from './service';

const COLUMNS = `u.user_id::text AS user_id, u.full_name, u.email, u.user_status, r.role_code`;

/**
 * SELECT-only access to the csops-portal database. The session is also opened read-only so a
 * mistake here cannot write even if the account allows it.
 */
export function createPgDirectoryDb(): DirectoryDb | null {
  if (!config.appDatabaseUrl) return null;
  const sql = new SQL({
    url: normalizeDatabaseUrl(config.appDatabaseUrl),
    max: 4,
    idleTimeout: 30,
    connectionTimeout: 5,
    connection: { default_transaction_read_only: 'on', statement_timeout: 5000 },
  });

  return {
    async byIds(ids) {
      return (await sql.unsafe(
        `SELECT ${COLUMNS} FROM users u LEFT JOIN user_role r ON r.role_id = u.user_role_id
         WHERE u.user_id = ANY(string_to_array($1, ',')::uuid[])`,
        [ids.join(',')]
      )) as DirectoryUser[];
    },
    async search(q, limit) {
      const pattern = `%${escapeLike(q)}%`;
      return (await sql.unsafe(
        `SELECT ${COLUMNS} FROM users u LEFT JOIN user_role r ON r.role_id = u.user_role_id
         WHERE u.full_name ILIKE $1 OR u.email ILIKE $1
         ORDER BY u.full_name LIMIT $2`,
        [pattern, limit]
      )) as DirectoryUser[];
    },
  };
}
