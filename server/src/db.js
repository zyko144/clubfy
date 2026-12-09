import pg from 'pg';

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL manquante (.env)');
  if (!process.env.VERCEL) process.exit(1);
}

// Colonnes DATE renvoyées telles quelles ("2014-05-02"), sans conversion de fuseau
pg.types.setTypeParser(1082, (v) => v);

const serverless = Boolean(process.env.VERCEL);
export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === '1' ? { rejectUnauthorized: false } : undefined,
  max: serverless ? 3 : 10,
  idleTimeoutMillis: serverless ? 10_000 : 30_000
});
pool.on('error', (e) => console.error('[pg]', e.message));

export const query = (text, params) => pool.query(text, params);

// Transaction : await tx(async (c) => { await c.query(...) })
export async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}
