require('dotenv').config();
const { Pool } = require('pg');

// Create a pool instance to manage PostgreSQL connections
const connectionString = `postgres://${process.env.DB_USER}:${process.env.DB_PASSWORD}@${process.env.DB_HOST}/${process.env.DB_NAME}`;
console.log('Connecting to:', process.env.DB_HOST);

const pool = new Pool({
  connectionString,
  ssl: {
    rejectUnauthorized: false
  },
  // Fail fast instead of hanging when Neon is unreachable or over quota, so
  // market-data resolvers error out quickly rather than piling up requests.
  connectionTimeoutMillis: 5000,
});

// Test the connection
pool.on('connect', () => {
  console.log('Connected to the PostgreSQL database');
});

// Log only: pg drops the broken client from the pool by itself. Exiting here
// used to take the whole server down (auth, profiles, forum -- all on Supabase)
// whenever Neon dropped an idle connection or ran out of quota.
pool.on('error', (err) => {
  console.error('Unexpected error on idle market-data client', err);
});

/**
 * Execute SQL query with parameters
 * @param {string} text - SQL query text
 * @param {Array} params - Query parameters
 * @returns {Promise} - Query result
 */
// Logging the full query text on every call adds real per-request overhead
// (synchronous stdout writes) on hot paths like the profile lookup that runs
// on nearly every authenticated page load. Only log queries slow enough to
// actually matter for debugging.
const SLOW_QUERY_MS = 200;

const runQuery = async (text, params) => {
  const client = await pool.connect();
  try {
    const start = Date.now();
    const result = await client.query(text, params);
    const duration = Date.now() - start;
    if (duration > SLOW_QUERY_MS) {
      console.log('Slow query', { text, duration, rows: result.rowCount });
    }
    return result;
  } catch (error) {
    console.error('Error executing query', { text, error });
    throw error;
  } finally {
    client.release();
  }
};

// Result cache. This pool is read-only (the ETLs write market data once a
// day), so a short cache is invisible to readers but keeps Neon asleep: every
// query wakes the compute for at least 5 minutes, and Neon's free plan bills
// that awake time (100 CU-hours a month). Identical queries arriving at the same
// time share one round trip. Failed queries are not cached.
const CACHE_TTL_MS = 15 * 60 * 1000;
const CACHE_MAX_ENTRIES = 500;
const cache = new Map(); // key -> { at, promise }; Map keeps insertion order

const query = (text, params) => {
  const key = `${text}\u0000${JSON.stringify(params ?? [])}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.promise;

  const promise = runQuery(text, params);
  cache.delete(key);
  cache.set(key, { at: Date.now(), promise });
  promise.catch(() => {
    if (cache.get(key)?.promise === promise) cache.delete(key);
  });
  if (cache.size > CACHE_MAX_ENTRIES) cache.delete(cache.keys().next().value);
  return promise;
};

module.exports = {
  query,
  pool // Exporting the pool for direct access if needed
};
