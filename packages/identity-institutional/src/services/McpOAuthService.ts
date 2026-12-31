import { createHash, randomBytes } from "node:crypto";
import type { User } from "@lufa/sports/entities/User";
import { allowsRedirect, findMcpClient, isLoopback, type McpClient } from "../mcpClients";
import type { IMcpOAuthRepository, IUserRepository, McpCredentialKind, NewMcpCredential } from "../ports";

export const MCP_SCOPE = "lufa:read";
/** Crear y editar torneos y partidos. Se suma al de lectura, nunca va solo. */
export const MCP_WRITE_SCOPE = "lufa:write";
export const MCP_CODE_TTL_MS = 5 * 60 * 1000;
export const MCP_ACCESS_TTL_MS = 60 * 60 * 1000;
/** Se renueva con cada uso: vence a los 30 días sin usar la conexión. */
export const MCP_REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** Dos renovaciones casi simultáneas de la misma aplicación no son un robo. */
export const MCP_REFRESH_RACE_MS = 30 * 1000;

export interface McpOAuthConfig {
  /** Sitio donde la persona inicia sesión y autoriza. Las aplicaciones lo comparan letra por letra. */
  issuer: string;
  /** URL del servidor MCP: un token sólo sirve para ella. */
  resource: string;
  enabled: boolean;
}

/** Error con código OAuth (RFC 6749). El mensaje puede mostrarse. */
export class McpOAuthError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 400,
  ) {
    super(message);
    this.name = "McpOAuthError";
  }
}

export type McpAuthorizationView =
  | { status: "login" }
  | { status: "redirect"; redirectTo: string }
  | {
      status: "consent" | "forbidden";
      clientName: string;
      redirectHost: string;
      isLocalApp: boolean;
      /** Si la cuenta puede además habilitar la edición. */
      canEdit: boolean;
      account: { name: string; email: string };
    };

export interface McpTokenResponse {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_token: string;
  scope: string;
}

export interface McpAccess {
  connectionId: string;
  userId: string;
  userName: string;
  userEmail: string;
  role: User["role"];
  clientId: string;
  clientName: string;
  scope: string;
  expiresAt: Date;
}

type AuthorizationRequest = {
  client: McpClient;
  redirectUri: string;
  state: string | null;
} & ({ error: McpOAuthError } | { codeChallenge: string });

const sha256 = (value: string, encoding: "hex" | "base64url") => createHash("sha256").update(value).digest(encoding);
/** admin, redes y entrenador_juveniles, con la cuenta activa: los mismos que ven la analítica. */
const canConnect = (user: User | null): user is User & { id: string } => Boolean(user?.id && user.canViewAnalytics());
/** Lo que la conexión puede hacer hoy: si la persona deja de ser admin, pierde la edición pero no la lectura. */
const effectiveScope = (user: User, scope: string) =>
  scope.split(" ").filter((item) => item !== MCP_WRITE_SCOPE || user.canModify()).join(" ");

function readParams(params: URLSearchParams) {
  if (new Set(params.keys()).size !== [...params.keys()].length) {
    throw new McpOAuthError("invalid_request", "La solicitud tiene parámetros repetidos.");
  }
  return (name: string) => params.get(name) || null;
}

/**
 * Servidor OAuth 2.1 del MCP: código de autorización con PKCE para una lista
 * fija de aplicaciones públicas. Los tokens son aleatorios y se validan contra
 * la base, así que cortar una conexión o cambiar un rol tiene efecto inmediato.
 */
export class McpOAuthService {
  constructor(
    private readonly users: Pick<IUserRepository, "findById">,
    private readonly repository: IMcpOAuthRepository,
    private readonly getConfig: () => McpOAuthConfig,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private config() {
    const config = this.getConfig();
    if (!config.enabled) {
      throw new McpOAuthError("temporarily_unavailable", "La conexión con asistentes no está disponible.", 503);
    }
    return config;
  }

  /** RFC 8414. */
  authorizationServerMetadata() {
    const { issuer } = this.config();
    return {
      issuer,
      authorization_endpoint: `${issuer}/oauth/authorize`,
      token_endpoint: `${issuer}/api/oauth/token`,
      revocation_endpoint: `${issuer}/api/oauth/revoke`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      revocation_endpoint_auth_methods_supported: ["none"],
      scopes_supported: [MCP_SCOPE, MCP_WRITE_SCOPE],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    };
  }

  /** RFC 9728. */
  protectedResourceMetadata() {
    const { issuer, resource } = this.config();
    return {
      resource,
      authorization_servers: [issuer],
      scopes_supported: [MCP_SCOPE, MCP_WRITE_SCOPE],
      bearer_methods_supported: ["header"],
      resource_name: "LUFA",
    };
  }

  isIssuerOrigin(origin: string | null) {
    return origin === this.config().issuer;
  }

  private parseAuthorization(query: URLSearchParams): AuthorizationRequest {
    const { resource } = this.config();
    const read = readParams(query);
    const client = findMcpClient(read("client_id"));
    // Hasta validar la aplicación y su dirección no se puede redirigir a ningún lado.
    if (!client) throw new McpOAuthError("invalid_client", "Esta aplicación no está habilitada para conectarse a LUFA.");
    const redirectUri = read("redirect_uri");
    if (!redirectUri || !allowsRedirect(client, redirectUri)) {
      throw new McpOAuthError("invalid_request", `La dirección de retorno no corresponde a ${client.name}.`);
    }

    const request = { client, redirectUri, state: read("state") };
    const fail = (code: string, message: string) => ({ ...request, error: new McpOAuthError(code, message) });
    if (read("response_type") !== "code") return fail("unsupported_response_type", "Only response_type=code is supported");
    const codeChallenge = read("code_challenge");
    if (read("code_challenge_method") !== "S256" || !codeChallenge || !/^[\w-]{43}$/.test(codeChallenge)) {
      return fail("invalid_request", "PKCE with S256 is required");
    }
    // Hay un único recurso: si no lo mandan, el token queda igual atado a él.
    if (read("resource") && read("resource") !== resource) return fail("invalid_target", "Unknown resource");
    const scope = read("scope");
    if (scope && !scope.split(" ").includes(MCP_SCOPE)) return fail("invalid_scope", `The available scope is ${MCP_SCOPE}`);
    return { ...request, codeChallenge };
  }

  private redirectUrl(request: AuthorizationRequest, result: Record<string, string>) {
    const url = new URL(request.redirectUri);
    for (const [key, value] of Object.entries(result)) url.searchParams.set(key, value);
    if (request.state) url.searchParams.set("state", request.state);
    url.searchParams.set("iss", this.config().issuer);
    return url.toString();
  }

  private errorRedirect(request: AuthorizationRequest, error: McpOAuthError) {
    return this.redirectUrl(request, { error: error.code, error_description: error.message });
  }

  /** Qué tiene que mostrar la pantalla de autorización. */
  describeAuthorization(user: User | null, query: URLSearchParams): McpAuthorizationView {
    const request = this.parseAuthorization(query);
    if ("error" in request) return { status: "redirect", redirectTo: this.errorRedirect(request, request.error) };
    if (!user) return { status: "login" };
    return {
      status: canConnect(user) ? "consent" : "forbidden",
      clientName: request.client.name,
      redirectHost: new URL(request.redirectUri).host,
      isLocalApp: isLoopback(request.redirectUri),
      canEdit: canConnect(user) && user.canModify(),
      account: { name: user.name, email: user.email },
    };
  }

  /**
   * Resuelve la decisión y devuelve a dónde volver. La edición la elige la persona
   * en la pantalla, la haya pedido la aplicación o no (RFC 6749, 3.3): el token informa qué se otorgó.
   */
  async decideAuthorization(user: User, query: URLSearchParams, approved: boolean, allowEdit = false): Promise<string> {
    const request = this.parseAuthorization(query);
    if ("error" in request) return this.errorRedirect(request, request.error);
    if (!approved) return this.errorRedirect(request, new McpOAuthError("access_denied", "The user denied access"));
    if (!canConnect(user)) throw new McpOAuthError("access_denied", "Tu cuenta no tiene permiso para conectar asistentes.", 403);
    if (allowEdit && !user.canModify()) {
      throw new McpOAuthError("access_denied", "Sólo una cuenta de administración puede habilitar la edición.", 403);
    }

    const now = this.now();
    const [code, credential] = this.issue("code", MCP_CODE_TTL_MS, now);
    await this.repository.createConnection(
      { userId: user.id, clientId: request.client.id, resource: this.config().resource, scope: allowEdit ? `${MCP_SCOPE} ${MCP_WRITE_SCOPE}` : MCP_SCOPE },
      { ...credential, redirectUri: request.redirectUri, codeChallenge: request.codeChallenge },
      now,
    );
    return this.redirectUrl(request, { code });
  }

  async exchangeToken(form: URLSearchParams): Promise<McpTokenResponse> {
    const { resource } = this.config();
    const read = readParams(form);
    const grantType = read("grant_type");
    if (grantType !== "authorization_code" && grantType !== "refresh_token") {
      throw new McpOAuthError("unsupported_grant_type", "Unsupported grant_type");
    }
    const client = findMcpClient(read("client_id"));
    if (!client) throw new McpOAuthError("invalid_client", "Unknown client_id", 401);
    if (read("resource") && read("resource") !== resource) throw new McpOAuthError("invalid_target", "Unknown resource");

    const kind = grantType === "authorization_code" ? "code" : "refresh";
    const token = read(kind === "code" ? "code" : "refresh_token");
    if (!token) throw new McpOAuthError("invalid_request", "Missing code or refresh_token");
    const invalid = () => new McpOAuthError("invalid_grant", "The code or refresh token is invalid or expired");

    const now = this.now();
    const credential = await this.repository.findCredential(sha256(token, "hex"));
    if (!credential || credential.kind !== kind || credential.expiresAt <= now) throw invalid();
    const { connection } = credential;
    if (connection.clientId !== client.id || connection.resource !== resource) throw invalid();
    if (credential.usedAt) {
      // Alguien más tiene una copia: se corta la conexión entera, también para quien la canjeó primero.
      const race = kind === "refresh" && now.getTime() - credential.usedAt.getTime() < MCP_REFRESH_RACE_MS;
      if (!race) await this.repository.deleteConnection(connection.id);
      throw invalid();
    }
    if (kind === "code") {
      const verifier = read("code_verifier") || "";
      if (!/^[\w.~-]{43,128}$/.test(verifier) || sha256(verifier, "base64url") !== credential.codeChallenge) throw invalid();
      if (read("redirect_uri") && read("redirect_uri") !== credential.redirectUri) throw invalid();
    }
    const user = await this.users.findById(connection.userId);
    if (!canConnect(user)) throw invalid();

    const [accessToken, access] = this.issue("access", MCP_ACCESS_TTL_MS, now);
    const [refreshToken, refresh] = this.issue("refresh", MCP_REFRESH_TTL_MS, now);
    const exchanged = await this.repository.exchange(credential.tokenHash, connection.id, [access, refresh], now);
    if (!exchanged) throw invalid();
    return {
      access_token: accessToken,
      token_type: "Bearer",
      expires_in: MCP_ACCESS_TTL_MS / 1000,
      refresh_token: refreshToken,
      scope: effectiveScope(user, connection.scope),
    };
  }

  /** Valida el token de un pedido al MCP. Vuelve a mirar cuenta y rol cada vez. */
  async verifyAccessToken(token: string): Promise<McpAccess | null> {
    const { resource } = this.config();
    const credential = await this.repository.findCredential(sha256(token, "hex"));
    if (!credential || credential.kind !== "access" || credential.expiresAt <= this.now()) return null;
    const { connection } = credential;
    const client = findMcpClient(connection.clientId);
    if (!client || connection.resource !== resource) return null;
    const user = await this.users.findById(connection.userId);
    if (!canConnect(user)) return null;
    return {
      connectionId: connection.id,
      userId: user.id,
      userName: user.name,
      userEmail: user.email,
      role: user.role,
      clientId: client.id,
      clientName: client.name,
      scope: effectiveScope(user, connection.scope),
      expiresAt: credential.expiresAt,
    };
  }

  /** RFC 7009: no informa si el token existía. */
  async revokeToken(form: URLSearchParams): Promise<void> {
    this.config();
    const read = readParams(form);
    const client = findMcpClient(read("client_id"));
    if (!client) throw new McpOAuthError("invalid_client", "Unknown client_id", 401);
    const token = read("token");
    if (!token) throw new McpOAuthError("invalid_request", "Missing token");
    const credential = await this.repository.findCredential(sha256(token, "hex"));
    if (credential?.connection.clientId === client.id) await this.repository.deleteConnection(credential.connection.id);
  }

  async listConnections(userId: string) {
    this.config();
    const [user, connections] = await Promise.all([
      this.users.findById(userId),
      this.repository.listConnections(userId, this.now()),
    ]);
    return connections.map((connection) => ({
      id: connection.id,
      clientName: findMcpClient(connection.clientId)?.name || "Aplicación",
      canEdit: Boolean(user && effectiveScope(user, connection.scope).split(" ").includes(MCP_WRITE_SCOPE)),
      createdAt: connection.createdAt.toISOString(),
      lastUsedAt: connection.lastUsedAt.toISOString(),
    }));
  }

  async disconnect(userId: string, connectionId: string) {
    this.config();
    if (!(await this.repository.deleteUserConnection(userId, connectionId))) {
      throw new McpOAuthError("not_found", "Esa conexión ya no existe.", 404);
    }
  }

  private issue(kind: McpCredentialKind, ttlMs: number, now: Date): [string, NewMcpCredential] {
    const token = `lufa_${kind}_${randomBytes(32).toString("base64url")}`;
    return [token, { kind, tokenHash: sha256(token, "hex"), expiresAt: new Date(now.getTime() + ttlMs) }];
  }
}
