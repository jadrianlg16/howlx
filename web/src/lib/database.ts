import pkg from "pg";
const { Pool } = pkg;
import type { Pool as PgPool, QueryResultRow } from "pg"; // 👈 Aquí importas el tipo Pool
import dotenv from "dotenv";

dotenv.config();

declare global {
  // eslint-disable-next-line no-var
  var _pool: PgPool | undefined;
}

const pool: PgPool =
  global._pool ||
  new Pool({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    port: Number(process.env.DB_PORT) || 5432,
    // A stock Postgres container has no TLS, and forcing it here made every
    // route that uses this pool fail with "server does not support SSL".
    // Managed providers (Aiven &c.) need DB_SSL=true.
    ssl: process.env.DB_SSL === "true" ? { rejectUnauthorized: false } : false,
  });

if (process.env.NODE_ENV !== "production") {
  global._pool = pool;
}

/** A statement parameter. Arrays bind as Postgres arrays (`= ANY($1)`). */
export type QueryParam = string | number | boolean | null | number[];

export async function query<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params?: QueryParam[],
): Promise<T[]> {
  const client = await pool.connect();
  try {
    const result = await client.query<T>(sql, params);
    return result.rows;
  } catch (error) {
    if (error instanceof Error) {
      console.error("🛑 Database query error:", error.message);
    } else {
      console.error("🛑 Database query error: Unexpected error", error);
    }
    throw error;
  } finally {
    client.release();
  }
}

/** Runs statements on the one connection a transaction holds. */
export type TransactionQuery = <T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params?: QueryParam[],
) => Promise<T[]>;

/**
 * Run *work* as one transaction, on one connection.
 *
 * `query()` borrows a pooled connection per statement, so a BEGIN and a
 * COMMIT sent through it land on whichever connections the pool hands out and
 * enclose nothing: every statement in between commits on its own. Here the
 * connection is held from BEGIN to COMMIT, any error rolls the whole thing
 * back and is rethrown, and the connection is always returned. If even the
 * ROLLBACK fails, the connection is discarded rather than handed to the next
 * caller mid-transaction.
 */
export async function withTransaction<T>(
  work: (query: TransactionQuery) => Promise<T>,
  source: Pick<PgPool, "connect"> = pool,
): Promise<T> {
  const client = await source.connect();
  let broken: Error | undefined;
  try {
    await client.query("BEGIN");
    const result = await work(async (sql, params) => {
      const { rows } = await client.query(sql, params);
      return rows;
    });
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      broken =
        rollbackError instanceof Error
          ? rollbackError
          : new Error(String(rollbackError));
    }
    throw error;
  } finally {
    client.release(broken);
  }
}
