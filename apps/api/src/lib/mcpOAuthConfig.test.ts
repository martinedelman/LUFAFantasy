import { describe, expect, it } from "vitest";
import { resolveMcpOAuthConfig } from "./mcpOAuthConfig";

const production = {
  NODE_ENV: "production",
  LUFA_PUBLIC_APP_URL: "https://lufa.com.uy/",
  MCP_RESOURCE_URL: "https://flag.lufa.com.uy/api/mcp",
};

describe("resolveMcpOAuthConfig", () => {
  it("usa las URL configuradas, sin barra final", () => {
    expect(resolveMcpOAuthConfig(production, true)).toEqual({
      issuer: "https://lufa.com.uy",
      resource: "https://flag.lufa.com.uy/api/mcp",
      enabled: true,
    });
  });

  it.each([
    { ...production, MCP_RESOURCE_URL: undefined },
    { ...production, LUFA_PUBLIC_APP_URL: undefined },
    { ...production, LUFA_PUBLIC_APP_URL: "http://lufa.com.uy" },
    { ...production, LUFA_PUBLIC_APP_URL: "http://localhost:3003" },
  ])("queda deshabilitado en producción con una configuración incompleta: %j", (env) => {
    expect(resolveMcpOAuthConfig(env, true).enabled).toBe(false);
  });

  it("funciona en local sin configurar nada, y nunca sin PostgreSQL", () => {
    expect(resolveMcpOAuthConfig({ NODE_ENV: "development" }, true).enabled).toBe(true);
    expect(resolveMcpOAuthConfig({ NODE_ENV: "development" }, false).enabled).toBe(false);
  });
});
