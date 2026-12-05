import { neon } from '@neondatabase/serverless';

let cached;

/** True when DATABASE_URL points at a database on this machine (npm run db:local). */
export function isLocalUrl(url) {
  try {
    return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(new URL(url).hostname);
  } catch {
    return false;
  }
}

/**
 * SQL tag for DATABASE_URL, or null when it is not configured.
 * Neon in production; a plain PostgreSQL on localhost goes through `pg` (dev dependency),
 * because Neon's HTTP driver cannot talk to an ordinary server.
 * Both answer `sql\`...\`` and `sql.query(text, params)` with an array of rows.
 */
export function getSql(env = process.env) {
  const url = env.DATABASE_URL;
  if (!url) return null;
  if (!cached || cached.url !== url) cached = { url, sql: isLocalUrl(url) ? localSql(url) : neon(url) };
  return cached.sql;
}

function localSql(url) {
  let pool;
  const getPool = () =>
    (pool ??= import('pg').then(({ default: pg }) => {
      pg.types.setTypeParser(1082, (v) => v); // date → 'YYYY-MM-DD', not a local-time Date
      return new pg.Pool({ connectionString: url, max: 5 });
    }));
  const query = async (text, params = []) => (await (await getPool()).query(text, params)).rows;
  const sql = (strings, ...values) => query(strings.reduce((text, s, i) => `${text}$${i}${s}`), values);
  sql.query = query;
  sql.end = async () => pool && (await pool).end();
  return sql;
}
