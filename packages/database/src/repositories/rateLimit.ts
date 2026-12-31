import { getPrismaClient, qualifiedTable } from "@lufa/database/prisma";

export interface RateLimitHit {
  count: number;
  /** Cuánto falta para que venza la ventana, según el reloj de la base. */
  resetInMs: number;
}

/** Suma un pedido a la ventana de `key` en una sola sentencia atómica. */
export async function hitRateLimit(key: string, limit: number, windowMs: number): Promise<RateLimitHit> {
  const db = getPrismaClient();
  const table = qualifiedTable("rate_limits");
  const rows = await db.$queryRaw<Array<{ count: number; reset_in_ms: number }>>`
    INSERT INTO ${table} AS current ("key", "count", "reset_at")
    VALUES (${key}, 1, (now() AT TIME ZONE 'UTC') + ${windowMs}::int * interval '1 millisecond')
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN current."reset_at" <= (now() AT TIME ZONE 'UTC') THEN 1
                     ELSE LEAST(current."count", ${limit}::int) + 1 END,
      "reset_at" = CASE WHEN current."reset_at" <= (now() AT TIME ZONE 'UTC') THEN EXCLUDED."reset_at"
                        ELSE current."reset_at" END
    RETURNING "count",
      (EXTRACT(EPOCH FROM ("reset_at" - (now() AT TIME ZONE 'UTC'))) * 1000)::float8 AS reset_in_ms`;

  // Limpieza oportunista: no hace falta un cron para una tabla de contadores.
  if (Math.random() < 0.01) {
    await db.$executeRaw`DELETE FROM ${table} WHERE "reset_at" <= (now() AT TIME ZONE 'UTC')`;
  }

  return { count: rows[0].count, resetInMs: rows[0].reset_in_ms };
}
