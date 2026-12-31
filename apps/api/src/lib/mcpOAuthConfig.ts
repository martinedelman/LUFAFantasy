import type { McpOAuthConfig } from "@lufa/identity-institutional";

type Env = Record<string, string | undefined>;

const clean = (value: string | undefined) => value?.trim().replace(/\/+$/, "") || "";

/**
 * El emisor es el portal de LUFA, donde vive la sesión. En los sitios publicados
 * no hay valores por defecto: sin ambas URL, y con https, queda deshabilitado.
 */
export function resolveMcpOAuthConfig(env: Env, enabled: boolean): McpOAuthConfig {
  const local = env.NODE_ENV !== "production";
  const issuer = clean(env.LUFA_PUBLIC_APP_URL) || (local ? "http://localhost:3003" : "");
  const resource = clean(env.MCP_RESOURCE_URL) || (local ? "http://localhost:3001/api/mcp" : "");
  const valid = (url: string) => url.startsWith("https://") || (local && url.startsWith("http://localhost:"));
  return { issuer, resource, enabled: enabled && valid(issuer) && valid(resource) };
}
