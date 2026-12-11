import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { logger } from '../utils/logger';
import { Directory, type DirectoryDb, isUuid, MAX_IDS, MIN_QUERY } from './service';

/** `db` is null when APP_DATABASE_URL is not configured: the UI then falls back to raw UUIDs. */
export function createDirectoryRoutes(db: DirectoryDb | null) {
  const routes = new Hono();
  const directory = db ? new Directory(db) : null;

  routes.get('/users', async (c) => {
    if (!directory) {
      throw new HTTPException(503, { message: 'User directory is not configured' });
    }
    const ids = c.req.query('ids');
    const q = c.req.query('q');
    try {
      if (ids !== undefined) {
        const list = ids
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        if (list.length === 0 || list.length > MAX_IDS || !list.every(isUuid)) {
          throw new HTTPException(400, {
            message: `ids must be 1-${MAX_IDS} comma separated UUIDs`,
          });
        }
        return c.json(await directory.byIds(list));
      }
      if (q !== undefined) {
        const text = q.trim();
        if (text.length < MIN_QUERY) {
          throw new HTTPException(400, { message: `q needs at least ${MIN_QUERY} characters` });
        }
        const limit = Number.parseInt(c.req.query('limit') ?? '20', 10);
        const users = await directory.search(
          text,
          Number.isFinite(limit) && limit > 0 ? limit : 20
        );
        return c.json({ users });
      }
      throw new HTTPException(400, { message: 'Provide ids or q' });
    } catch (error) {
      if (error instanceof HTTPException) throw error;
      // Never echo driver errors: they can contain the connection string.
      logger.error({ errorName: (error as Error).name }, 'Directory query failed');
      throw new HTTPException(502, { message: 'User directory is unavailable' });
    }
  });

  return routes;
}
