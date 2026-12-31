import { NextRequest } from "next/server";
import { serviceContainer } from "@/bootstrap/serviceContainer";
import { oauthErrorResponse } from "@/lib/mcpOAuth";
import { checkRateLimit, rateLimitResponse } from "@/lib/rateLimit";
import { createMcpEndpoint } from "@/mcp/endpoint";
import { invalidateCacheByPrefix } from "@/lib/serverCache";
import { createMcpEditTools } from "@/mcp/editTools";
import { createMcpTools } from "@/mcp/tools";
import { withErrorLog } from "@/lib/errorLog";

const endpoint = createMcpEndpoint({
  oauth: serviceContainer.mcpOAuthService,
  accessLog: serviceContainer.mcpAccessLog,
  tools: [
    ...createMcpTools(serviceContainer),
    ...createMcpEditTools(serviceContainer, () => invalidateCacheByPrefix(["dashboard", "standings", "rankings"])),
  ],
});

async function handle(request: NextRequest) {
  // Freno por instancia contra pedidos sin sesión; el límite por persona está en el endpoint.
  const rateLimit = await checkRateLimit(request, { key: "mcp", limit: 300, windowMs: 60 * 1000 });
  if (!rateLimit.allowed) return rateLimitResponse(rateLimit.resetAt);
  try {
    const response = await endpoint(request);
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (error) {
    return oauthErrorResponse(request, "/api/mcp", error);
  }
}

async function handlePOST(request: NextRequest) {
  return handle(request);
}

/** No hay sesiones que retomar, pero sin token tiene que responder cómo iniciar sesión. */
async function handleGET(request: NextRequest) {
  return handle(request);
}

export const POST = withErrorLog(handlePOST);
export const GET = withErrorLog(handleGET);
