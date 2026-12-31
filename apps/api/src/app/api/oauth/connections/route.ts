import { NextRequest } from "next/server";
import { McpOAuthError } from "@lufa/identity-institutional";
import { serviceContainer } from "@/bootstrap/serviceContainer";
import { mcpSessionUser, portalResponse } from "@/lib/mcpOAuth";
import { withErrorLog } from "@/lib/errorLog";

async function handleGET(request: NextRequest) {
  return portalResponse(request, "/api/oauth/connections", async () => {
    const user = await mcpSessionUser(request);
    if (!user?.id) throw new McpOAuthError("login_required", "Iniciá sesión para ver tus aplicaciones.", 401);
    return serviceContainer.mcpOAuthService.listConnections(user.id);
  });
}

export const GET = withErrorLog(handleGET);
