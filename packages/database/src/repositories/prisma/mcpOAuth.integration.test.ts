/** Login OAuth del MCP contra PostgreSQL. Correr sólo contra la base local (ver test:postgres). */
import { createHash } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { McpOAuthService } from "@lufa/identity-institutional";
import { disconnectPrisma, getPrismaClient } from "@lufa/database/prisma";
import { PrismaMcpAccessLog } from "@lufa/database/repositories/mcpAccessLog";
import { PrismaMcpOAuthRepository } from "@lufa/database/repositories/mcpOAuth";
import { PrismaUserRepository } from ".";

const USER_ID = "mcp-oauth-integration-user";
const CLIENT_ID = "https://claude.ai/oauth/mcp-oauth-client-metadata";
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
const VERIFIER = "integracion".repeat(5);

describe("OAuth del MCP en PostgreSQL", () => {
  const prisma = getPrismaClient();
  const users = new PrismaUserRepository();
  let offset = 0;
  const service = new McpOAuthService(
    users,
    new PrismaMcpOAuthRepository(),
    () => ({ issuer: "http://localhost:3003", resource: "http://localhost:3001/api/mcp", enabled: true }),
    () => new Date(Date.now() + offset),
  );

  const authorize = async () => {
    const query = new URLSearchParams({
      response_type: "code",
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT,
      code_challenge: createHash("sha256").update(VERIFIER).digest("base64url"),
      code_challenge_method: "S256",
    });
    const url = await service.decideAuthorization((await users.findById(USER_ID))!, query, true);
    return new URL(url).searchParams.get("code")!;
  };
  const redeem = (code: string) =>
    service.exchangeToken(new URLSearchParams({ grant_type: "authorization_code", client_id: CLIENT_ID, code, code_verifier: VERIFIER }));
  const refresh = (token: string) =>
    service.exchangeToken(new URLSearchParams({ grant_type: "refresh_token", client_id: CLIENT_ID, refresh_token: token }));

  beforeEach(async () => {
    offset = 0;
    await prisma.user.deleteMany({ where: { id: USER_ID } });
    await prisma.user.create({
      data: { id: USER_ID, name: "MCP Test", email: "mcp-oauth-integration@lufa.test", passwordHash: "x", role: "redes" },
    });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: USER_ID } });
    await disconnectPrisma();
  });

  it("guarda la conexión sin ningún secreto en claro", async () => {
    const code = await authorize();
    expect(await service.listConnections(USER_ID)).toEqual([]);
    const tokens = await redeem(code);
    expect(await service.verifyAccessToken(tokens.access_token)).toMatchObject({ userId: USER_ID, role: "redes" });
    expect(await service.listConnections(USER_ID)).toMatchObject([{ clientName: "Claude" }]);
    const rows = JSON.stringify(await prisma.mcpCredential.findMany({ where: { connection: { userId: USER_ID } } }));
    for (const secret of [code, tokens.access_token, tokens.refresh_token]) expect(rows).not.toContain(secret);
  });

  it("de varias renovaciones simultáneas sólo una obtiene tokens", async () => {
    const { refresh_token } = await redeem(await authorize());
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => refresh(refresh_token)));
    const [winner, ...rest] = results.filter((result) => result.status === "fulfilled");
    expect(rest).toEqual([]);
    expect(await service.verifyAccessToken(winner!.value.access_token)).not.toBeNull();
    expect(await prisma.mcpCredential.count({ where: { kind: "refresh", usedAt: null, connection: { userId: USER_ID } } })).toBe(1);
  });

  it("cambiar el rol o borrar la cuenta corta el acceso", async () => {
    const tokens = await redeem(await authorize());
    await prisma.user.update({ where: { id: USER_ID }, data: { role: "user" } });
    expect(await service.verifyAccessToken(tokens.access_token)).toBeNull();
    await prisma.user.delete({ where: { id: USER_ID } });
    expect(await prisma.mcpConnection.count({ where: { userId: USER_ID } })).toBe(0);
  });

  it("limpia las conexiones vencidas al autorizar de nuevo", async () => {
    await redeem(await authorize());
    offset = 31 * 24 * 60 * 60 * 1000;
    expect(await service.listConnections(USER_ID)).toEqual([]);
    await authorize();
    expect(await prisma.mcpConnection.count({ where: { userId: USER_ID } })).toBe(1);
  });

  it("el registro cuenta las consultas simultáneas, no las rechazadas, y borra las viejas", async () => {
    const log = new PrismaMcpAccessLog();
    const at = new Date();
    const range = { windowStart: new Date(at.getTime() - 60_000), keepAfter: new Date(at.getTime() - 90 * 86_400_000) };
    const begin = (when = at) => log.begin({ userId: USER_ID, clientId: CLIENT_ID, tool: "listar_torneos", at: when }, range);
    await begin(new Date(at.getTime() - 91 * 86_400_000));
    await begin(new Date(at.getTime() - 120_000));

    const calls = await Promise.all(Array.from({ length: 5 }, () => begin()));
    expect(Math.max(...calls.map((call) => call.recentCalls))).toBe(5);
    await log.finish(calls[0]!.id, "limited", 1);
    expect((await begin()).recentCalls).toBe(5);
    expect(await prisma.mcpToolCall.count({ where: { userId: USER_ID } })).toBe(7);
  });
});
