/** RLS, rate limiting y códigos de Fantasy contra PostgreSQL. Correr sólo contra la base local. */
import { afterAll, describe, expect, it } from "vitest";
import { disconnectPrisma, getPrismaClient } from "@lufa/database/prisma";
import { PrismaFantasyIdentityRepository } from "@lufa/database/repositories/fantasy";
import { hitRateLimit } from "@lufa/database/repositories/rateLimit";

const EMAIL = "reset-attempts-integration@lufa.test";
const KEY = "integration:rate-limit";

describe("Seguridad en PostgreSQL", () => {
  const prisma = getPrismaClient();
  const identity = new PrismaFantasyIdentityRepository();
  const newReset = async () => {
    await prisma.fantasyUser.deleteMany({ where: { email: EMAIL } });
    const user = await prisma.fantasyUser.create({ data: { name: "Reset", email: EMAIL, passwordHash: "x" } });
    await identity.createPasswordReset({ userId: user.id, codeHash: "right", expiresAt: new Date(Date.now() + 60_000) });
    return (codeHash: string) => identity.consumePasswordReset({ userId: user.id, codeHash, now: new Date() });
  };

  afterAll(async () => {
    await prisma.fantasyUser.deleteMany({ where: { email: EMAIL } });
    await prisma.rateLimit.deleteMany({ where: { key: KEY } });
    await disconnectPrisma();
  });

  it("todas las tablas del schema tienen RLS activado", async () => {
    const schema = new URL(process.env.DATABASE_URL!).searchParams.get("schema") || "public";
    const unprotected = await prisma.$queryRaw<Array<{ relname: string }>>`
      SELECT c.relname::text AS relname FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = ${schema} AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity`;
    expect(unprotected).toEqual([]);
  });

  it("acepta el código correcto en el quinto intento", async () => {
    const attempt = await newReset();
    for (let i = 0; i < 4; i++) expect(await attempt("wrong")).toBe(false);
    expect(await attempt("right")).toBe(true);
    expect(await attempt("right")).toBe(false);
  });

  it("anula el código tras cinco errores, también en paralelo", async () => {
    const attempt = await newReset();
    await Promise.all(Array.from({ length: 20 }, () => attempt("wrong")));
    expect(await attempt("right")).toBe(false);
  });

  it("cuenta pedidos simultáneos sin perder ninguno y reinicia la ventana", async () => {
    await prisma.rateLimit.deleteMany({ where: { key: KEY } });
    const hits = await Promise.all(Array.from({ length: 10 }, () => hitRateLimit(KEY, 100, 60_000)));
    expect(hits.map((hit) => hit.count).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(hits[0].resetInMs).toBeGreaterThan(50_000);
    expect(hits[0].resetInMs).toBeLessThanOrEqual(60_100);
    expect((await hitRateLimit(KEY, 3, 60_000)).count).toBe(4);
    await prisma.rateLimit.update({ where: { key: KEY }, data: { resetAt: new Date(Date.now() - 1000) } });
    expect((await hitRateLimit(KEY, 3, 60_000)).count).toBe(1);
  });
});
