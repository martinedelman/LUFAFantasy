import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { User, type UserRole } from "@lufa/sports/entities/User";
import { MCP_CLIENTS } from "../mcpClients";
import type { IMcpOAuthRepository, McpConnectionRecord, McpCredentialRecord } from "../ports";
import { MCP_ACCESS_TTL_MS, MCP_CODE_TTL_MS, MCP_REFRESH_TTL_MS, McpOAuthService } from "./McpOAuthService";

const ISSUER = "https://lufa.test";
const RESOURCE = "https://api.lufa.test/api/mcp";
const VERIFIER = "v".repeat(50);
const CHALLENGE = createHash("sha256").update(VERIFIER).digest("base64url");
const [CLAUDE, CLAUDE_CODE, CHATGPT, VSCODE] = MCP_CLIENTS;

/** La atomicidad real se prueba contra PostgreSQL en mcpOAuth.integration.test.ts. */
class MemoryRepository implements IMcpOAuthRepository {
  credentials = new Map<string, McpCredentialRecord>();
  private nextId = 1;

  async createConnection(data: Parameters<IMcpOAuthRepository["createConnection"]>[0], code: Parameters<IMcpOAuthRepository["createConnection"]>[1], now: Date) {
    const connection: McpConnectionRecord = { ...data, id: `c${this.nextId++}`, createdAt: now, lastUsedAt: now };
    this.credentials.set(code.tokenHash, { ...code, connection });
  }
  async findCredential(hash: string) {
    return this.credentials.get(hash) ?? null;
  }
  async exchange(hash: string, _id: string, issued: Parameters<IMcpOAuthRepository["exchange"]>[2], now: Date) {
    const current = this.credentials.get(hash)!;
    if (current.usedAt) return false;
    this.credentials.set(hash, { ...current, usedAt: now });
    for (const item of issued) this.credentials.set(item.tokenHash, { ...item, connection: current.connection });
    return true;
  }
  async listConnections(userId: string) {
    return [...new Set([...this.credentials.values()].map((item) => item.connection))].filter((item) => item.userId === userId);
  }
  async deleteConnection(id: string) {
    for (const [hash, item] of this.credentials) if (item.connection.id === id) this.credentials.delete(hash);
  }
  async deleteUserConnection(userId: string, id: string) {
    if (!(await this.listConnections(userId)).some((item) => item.id === id)) return false;
    await this.deleteConnection(id);
    return true;
  }
}

const makeUser = (role: UserRole = "admin", isActive = true) => new User("ana@lufa.test", "hash", "Ana", role, isActive, "u1");

let now: Date;
let user: User;
let enabled: boolean;
let repository: MemoryRepository;
let service: McpOAuthService;

const advance = (ms: number) => { now = new Date(now.getTime() + ms); };
const query = (overrides: Record<string, string | undefined> = {}) => {
  const params = {
    response_type: "code", client_id: CLAUDE.id, redirect_uri: CLAUDE.redirectUris[0], state: "estado",
    code_challenge: CHALLENGE, code_challenge_method: "S256", resource: RESOURCE, scope: "lufa:read", ...overrides,
  };
  return new URLSearchParams(Object.entries(params).filter((entry): entry is [string, string] => entry[1] !== undefined));
};
const form = (values: Record<string, string>) => new URLSearchParams({ client_id: CLAUDE.id, ...values });
const authorize = async () => new URL(await service.decideAuthorization(user, query(), true)).searchParams.get("code")!;
const redeem = (code: string, overrides: Record<string, string> = {}) =>
  service.exchangeToken(form({ grant_type: "authorization_code", code, code_verifier: VERIFIER, redirect_uri: CLAUDE.redirectUris[0], ...overrides }));
const refresh = (token: string, overrides: Record<string, string> = {}) =>
  service.exchangeToken(form({ grant_type: "refresh_token", refresh_token: token, ...overrides }));
const connect = async () => redeem(await authorize());

beforeEach(() => {
  now = new Date("2026-12-29T12:00:00Z");
  user = makeUser();
  enabled = true;
  repository = new MemoryRepository();
  service = new McpOAuthService({ findById: async () => user }, repository, () => ({ issuer: ISSUER, resource: RESOURCE, enabled }), () => now);
});

describe("autorización", () => {
  it.each([
    [CLAUDE, "https://claude.ai/api/mcp/auth_callback", false],
    [CLAUDE_CODE, "http://localhost:51234/callback", true],
    [CLAUDE_CODE, "http://127.0.0.1:3118/callback", true],
    [CHATGPT, "https://chatgpt.com/connector_platform_oauth_redirect", false],
    [VSCODE, "http://127.0.0.1:33418/", true],
    [VSCODE, "http://127.0.0.1:50000", true],
    [VSCODE, "https://vscode.dev/redirect", false],
  ])("acepta %o en %s", (client, redirect_uri, isLocalApp) => {
    expect(service.describeAuthorization(user, query({ client_id: client.id, redirect_uri }))).toMatchObject({
      status: "consent", clientName: client.name, redirectHost: new URL(redirect_uri).host, isLocalApp,
    });
  });

  it.each([
    [CLAUDE, "https://evil.test/api/mcp/auth_callback"],
    [CLAUDE, "https://claude.ai/api/mcp/auth_callback/"],
    [CLAUDE, "https://claude.ai/api/mcp/auth_callback?x=1"],
    [CLAUDE, "https://claude.ai:8443/api/mcp/auth_callback"],
    [CLAUDE, "http://localhost:3118/callback"],
    [CLAUDE_CODE, "http://localhost:3118/otra"],
    [CLAUDE_CODE, "https://localhost:3118/callback"],
    [CLAUDE_CODE, "http://localhost.evil.test:3118/callback"],
    [CLAUDE_CODE, "http://localhost@evil.test/callback"],
    [CLAUDE_CODE, "http://user:pass@localhost:3118/callback"],
    [CLAUDE_CODE, "http://localhost:3118/callback#x"],
    [VSCODE, "https://vscode.dev/redirect?url=https://evil.test"],
    [CHATGPT, "javascript:alert(1)"],
    [CHATGPT, "no es una url"],
  ])("nunca redirige a una dirección ajena: %o %s", async (client, redirect_uri) => {
    const params = query({ client_id: client.id, redirect_uri });
    expect(() => service.describeAuthorization(user, params)).toThrow("dirección de retorno");
    await expect(service.decideAuthorization(user, params, true)).rejects.toThrow("dirección de retorno");
    await expect(service.decideAuthorization(user, params, false)).rejects.toThrow("dirección de retorno");
  });

  it("rechaza aplicaciones que no están en la lista y parámetros repetidos", () => {
    expect(() => service.describeAuthorization(user, query({ client_id: "https://evil.test/client.json" }))).toThrow("no está habilitada");
    const repeated = query();
    repeated.append("redirect_uri", "https://evil.test");
    expect(() => service.describeAuthorization(user, repeated)).toThrow("repetidos");
  });

  it.each([
    [{ response_type: "token" }, "unsupported_response_type"],
    [{ code_challenge: undefined }, "invalid_request"],
    [{ code_challenge_method: "plain" }, "invalid_request"],
    [{ code_challenge_method: undefined }, "invalid_request"],
    [{ resource: "https://otro.test/mcp" }, "invalid_target"],
    [{ scope: "admin" }, "invalid_scope"],
  ])("devuelve a la aplicación el error de %j, con iss y state", (overrides, error) => {
    const view = service.describeAuthorization(null, query(overrides));
    const url = new URL(view.status === "redirect" ? view.redirectTo : "about:blank");
    expect(url.origin + url.pathname).toBe(CLAUDE.redirectUris[0]);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ error, iss: ISSUER, state: "estado" });
  });

  it("pide iniciar sesión antes de mostrar nada", () => {
    expect(service.describeAuthorization(null, query())).toEqual({ status: "login" });
  });

  it.each([["admin", true], ["redes", true], ["entrenador_juveniles", true], ["juez", false], ["user", false]] as const)(
    "rol %s: puede conectar = %s",
    async (role, allowed) => {
      user = makeUser(role);
      expect(service.describeAuthorization(user, query()).status).toBe(allowed ? "consent" : "forbidden");
      const decision = service.decideAuthorization(user, query(), true);
      if (allowed) await expect(decision).resolves.toContain("code=");
      else await expect(decision).rejects.toMatchObject({ status: 403 });
    },
  );

  it("cancelar vuelve con access_denied y no crea nada", async () => {
    const url = new URL(await service.decideAuthorization(user, query(), false));
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ error: "access_denied", iss: ISSUER, state: "estado" });
    expect(repository.credentials.size).toBe(0);
  });
});

describe("tokens", () => {
  it("completa el login y guarda sólo hashes", async () => {
    const code = await authorize();
    const tokens = await redeem(code);
    expect(tokens).toMatchObject({ token_type: "Bearer", expires_in: 3600, scope: "lufa:read" });
    expect(await service.verifyAccessToken(tokens.access_token)).toMatchObject({ userId: "u1", role: "admin", clientName: "Claude" });
    const stored = JSON.stringify([...repository.credentials]);
    for (const secret of [code, tokens.access_token, tokens.refresh_token]) expect(stored).not.toContain(secret);
  });

  it.each([
    ["otro verificador", { code_verifier: "x".repeat(50) }],
    ["sin verificador", { code_verifier: "" }],
    ["otra aplicación", { client_id: CHATGPT.id }],
    ["otra dirección", { redirect_uri: "https://vscode.dev/redirect" }],
  ])("no canjea un código con %s", async (_name, overrides) => {
    await expect(redeem(await authorize(), overrides)).rejects.toMatchObject({ code: "invalid_grant" });
  });

  it("el código vence", async () => {
    const code = await authorize();
    advance(MCP_CODE_TTL_MS);
    await expect(redeem(code)).rejects.toMatchObject({ code: "invalid_grant" });
  });

  it("reusar un código corta la conexión que había creado", async () => {
    const code = await authorize();
    const tokens = await redeem(code);
    await expect(redeem(code)).rejects.toMatchObject({ code: "invalid_grant" });
    expect(await service.verifyAccessToken(tokens.access_token)).toBeNull();
  });

  it("renueva con rotación, y reusar un token viejo corta la conexión", async () => {
    const first = await connect();
    advance(MCP_ACCESS_TTL_MS);
    expect(await service.verifyAccessToken(first.access_token)).toBeNull();
    const second = await refresh(first.refresh_token);
    expect(await service.verifyAccessToken(second.access_token)).not.toBeNull();
    advance(60_000);
    await expect(refresh(first.refresh_token)).rejects.toMatchObject({ code: "invalid_grant" });
    expect(await service.verifyAccessToken(second.access_token)).toBeNull();
    await expect(refresh(second.refresh_token)).rejects.toMatchObject({ code: "invalid_grant" });
  });

  it("dos renovaciones casi simultáneas no desconectan la aplicación", async () => {
    const first = await connect();
    const second = await refresh(first.refresh_token);
    advance(5_000);
    await expect(refresh(first.refresh_token)).rejects.toMatchObject({ code: "invalid_grant" });
    expect(await service.verifyAccessToken(second.access_token)).not.toBeNull();
  });

  it("vence después de 30 días sin uso", async () => {
    const tokens = await connect();
    advance(MCP_REFRESH_TTL_MS);
    await expect(refresh(tokens.refresh_token)).rejects.toMatchObject({ code: "invalid_grant" });
  });

  it("cada credencial sirve sólo para lo suyo", async () => {
    const code = await authorize();
    await expect(refresh(code)).rejects.toMatchObject({ code: "invalid_grant" });
    const tokens = await redeem(code);
    expect(await service.verifyAccessToken(tokens.refresh_token)).toBeNull();
    await expect(refresh(tokens.access_token)).rejects.toMatchObject({ code: "invalid_grant" });
    await expect(refresh(tokens.refresh_token, { client_id: CHATGPT.id })).rejects.toMatchObject({ code: "invalid_grant" });
    await expect(refresh(tokens.refresh_token, { resource: "https://otro.test" })).rejects.toMatchObject({ code: "invalid_target" });
  });

  it.each([["inactiva", () => makeUser("admin", false)], ["sin el rol", () => makeUser("user")]])(
    "una cuenta %s pierde el acceso enseguida",
    async (_name, change) => {
      const tokens = await connect();
      user = change();
      expect(await service.verifyAccessToken(tokens.access_token)).toBeNull();
      await expect(refresh(tokens.refresh_token)).rejects.toMatchObject({ code: "invalid_grant" });
    },
  );

  it("un token no sirve si cambia el servidor MCP", async () => {
    const tokens = await connect();
    const other = new McpOAuthService({ findById: async () => user }, repository, () => ({ issuer: ISSUER, resource: "https://otro.test", enabled }), () => now);
    expect(await other.verifyAccessToken(tokens.access_token)).toBeNull();
  });

  describe("permiso de edición", () => {
    const connectEditing = async (params = query()) => {
      const url = new URL(await service.decideAuthorization(user, params, true, true));
      return redeem(url.searchParams.get("code")!);
    };

    it("sólo se otorga si la persona lo marca, aunque la aplicación lo pida", async () => {
      const params = query({ scope: "lufa:read lufa:write" });
      const code = new URL(await service.decideAuthorization(user, params, true)).searchParams.get("code")!;
      expect((await redeem(code)).scope).toBe("lufa:read");
    });

    it("un admin lo habilita, se mantiene al renovar y figura en sus aplicaciones", async () => {
      const tokens = await connectEditing();
      expect(tokens.scope).toBe("lufa:read lufa:write");
      expect(await service.verifyAccessToken(tokens.access_token)).toMatchObject({
        scope: "lufa:read lufa:write", userName: "Ana", userEmail: "ana@lufa.test",
      });
      expect((await refresh(tokens.refresh_token)).scope).toBe("lufa:read lufa:write");
      expect(await service.listConnections("u1")).toMatchObject([{ canEdit: true }]);
    });

    it.each([["admin", true], ["redes", false], ["entrenador_juveniles", false], ["user", false]] as const)(
      "rol %s: puede habilitarlo = %s",
      async (role, allowed) => {
        user = makeUser(role);
        expect(service.describeAuthorization(user, query())).toMatchObject({ canEdit: allowed });
        if (allowed) await expect(connectEditing()).resolves.toBeDefined();
        else await expect(connectEditing()).rejects.toMatchObject({ status: 403 });
        expect(repository.credentials.size > 0).toBe(allowed);
      },
    );

    it("si deja de ser admin pierde la edición enseguida y conserva la lectura", async () => {
      const tokens = await connectEditing();
      user = makeUser("redes");
      expect(await service.verifyAccessToken(tokens.access_token)).toMatchObject({ scope: "lufa:read" });
      expect((await refresh(tokens.refresh_token)).scope).toBe("lufa:read");
      expect(await service.listConnections("u1")).toMatchObject([{ canEdit: false }]);
    });
  });

  it("la aplicación puede revocar lo suyo, y nadie más", async () => {
    const tokens = await connect();
    await service.revokeToken(form({ token: tokens.refresh_token, client_id: CHATGPT.id }));
    expect(await service.verifyAccessToken(tokens.access_token)).not.toBeNull();
    await service.revokeToken(form({ token: "inexistente" }));
    await service.revokeToken(form({ token: tokens.refresh_token }));
    expect(await service.verifyAccessToken(tokens.access_token)).toBeNull();
  });

  it("sólo el dueño puede desconectar", async () => {
    const tokens = await connect();
    const [connection] = await service.listConnections("u1");
    expect(connection).toEqual({ id: "c1", clientName: "Claude", canEdit: false, createdAt: now.toISOString(), lastUsedAt: now.toISOString() });
    await expect(service.disconnect("otro", "c1")).rejects.toMatchObject({ status: 404 });
    await service.disconnect("u1", "c1");
    expect(await service.verifyAccessToken(tokens.access_token)).toBeNull();
  });

  it("deshabilitado no atiende nada", async () => {
    const tokens = await connect();
    enabled = false;
    expect(() => service.authorizationServerMetadata()).toThrow();
    expect(() => service.describeAuthorization(user, query())).toThrow();
    await expect(service.verifyAccessToken(tokens.access_token)).rejects.toMatchObject({ status: 503 });
    await expect(refresh(tokens.refresh_token)).rejects.toMatchObject({ status: 503 });
  });
});
