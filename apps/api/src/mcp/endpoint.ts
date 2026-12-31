import {
  createMcpHandler,
  McpServer,
  OAuthError,
  OAuthErrorCode,
  requireBearerAuth,
  type CallToolResult,
} from "@modelcontextprotocol/server";
import { MCP_SCOPE, type McpAccess, type McpOAuthService } from "@lufa/identity-institutional";
import type { IMcpAccessLog, McpCallStatus } from "@lufa/identity-institutional/ports";
import { McpToolError, type McpTool } from "./tools";

export const MCP_CALLS_PER_MINUTE = 60;
export const MCP_LOG_RETENTION_DAYS = 90;
const MINUTE_MS = 60_000;

const INSTRUCTIONS = [
  "Datos de LUFA, la Liga Uruguaya de Football Americano (flag y tackle). Sólo lectura.",
  "Los torneos, equipos y jugadores se pueden buscar por nombre; si hay varios resultados, repetí la consulta con el id.",
  "Las fechas y horas son de Uruguay. Contale a la persona los avisos: que falten datos no significa cero.",
  "No hay datos de contacto, edad ni salud de los jugadores.",
].join(" ");

interface Dependencies {
  oauth: Pick<McpOAuthService, "protectedResourceMetadata" | "verifyAccessToken">;
  accessLog: IMcpAccessLog;
  tools: McpTool[];
  now?: () => Date;
}

const failure = (text: string): CallToolResult => ({ isError: true, content: [{ type: "text", text }] });

/** Endpoint del MCP: exige un token de LUFA, limita las consultas por persona y registra su uso. */
export function createMcpEndpoint({ oauth, accessLog, tools, now = () => new Date() }: Dependencies) {
  async function call(tool: McpTool, input: unknown, access: McpAccess): Promise<CallToolResult> {
    const at = now();
    const { id, recentCalls } = await accessLog.begin(
      { userId: access.userId, clientId: access.clientId, tool: tool.name, at },
      {
        windowStart: new Date(at.getTime() - MINUTE_MS),
        keepAfter: new Date(at.getTime() - MCP_LOG_RETENTION_DAYS * 24 * 60 * MINUTE_MS),
      },
    );
    // Si falla el cierre del registro, la consulta ya quedó anotada: no se pierde la respuesta por eso.
    const finish = (status: McpCallStatus) =>
      accessLog
        .finish(id, status, now().getTime() - at.getTime())
        .catch((error) => console.error("[mcp] No se pudo cerrar el registro", error));

    if (recentCalls > MCP_CALLS_PER_MINUTE) {
      await finish("limited");
      return failure(`Llegaste al límite de ${MCP_CALLS_PER_MINUTE} consultas por minuto. Esperá un minuto antes de seguir.`);
    }
    try {
      const result = await tool.run(input);
      await finish("ok");
      return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
    } catch (error) {
      await finish("error");
      if (error instanceof McpToolError) return failure(error.message);
      throw error;
    }
  }

  const handler = createMcpHandler(
    ({ authInfo }) => {
      const access = authInfo?.extra?.access as McpAccess | undefined;
      if (!access) throw new Error("Pedido sin autenticar");
      const server = new McpServer({ name: "lufa", title: "LUFA", version: "1.0.0" }, { instructions: INSTRUCTIONS });
      for (const tool of tools) {
        server.registerTool(
          tool.name,
          {
            title: tool.title,
            description: tool.description,
            inputSchema: tool.inputSchema,
            outputSchema: tool.outputSchema,
            annotations: tool.annotations,
            // ChatGPT necesita que cada herramienta declare que requiere iniciar sesión.
            _meta: { securitySchemes: [{ type: "oauth2", scopes: [MCP_SCOPE] }] },
          },
          async (input) => {
            try {
              return await call(tool, input, access);
            } catch (error) {
              console.error(`[mcp] ${tool.name}`, error);
              return failure("No se pudo completar la consulta.");
            }
          },
        );
      }
      return server;
    },
    // La lista de herramientas no cambia: no hace falta dejar conexiones abiertas esperando avisos.
    { maxSubscriptions: 0, maxRequestBodySize: 64 * 1024 },
  );

  return async function handle(request: Request): Promise<Response> {
    const { resource } = oauth.protectedResourceMetadata();
    const authenticate = requireBearerAuth({
      requiredScopes: [MCP_SCOPE],
      expectedResource: new URL(resource),
      resourceMetadataUrl: new URL("/api/oauth/protected-resource", resource).href,
      verifier: {
        async verifyAccessToken(token) {
          const access = await oauth.verifyAccessToken(token);
          if (!access) throw new OAuthError(OAuthErrorCode.InvalidToken, "Invalid or expired token");
          return {
            token,
            clientId: access.clientId,
            scopes: access.scope.split(" "),
            expiresAt: Math.floor(access.expiresAt.getTime() / 1000),
            // verifyAccessToken ya comprobó que el token es para este recurso.
            resource: new URL(resource),
            extra: { access },
          };
        },
      },
    });
    const authInfo = await authenticate(request);
    return authInfo instanceof Response ? authInfo : handler.fetch(request, { authInfo });
  };
}
