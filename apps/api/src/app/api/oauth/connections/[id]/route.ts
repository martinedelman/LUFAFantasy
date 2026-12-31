import { NextRequest } from "next/server";
import { McpOAuthError } from "@lufa/identity-institutional";
import { serviceContainer } from "@/bootstrap/serviceContainer";
import { mcpSessionUser, portalResponse } from "@/lib/mcpOAuth";
import { withErrorLog } from "@/lib/errorLog";

async function handleDELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return portalResponse(request, "/api/oauth/connections/:id", async () => {
    const user = await mcpSessionUser(request);
    if (!user?.id) throw new McpOAuthError("login_required", "Iniciá sesión para administrar tus aplicaciones.", 401);
    await serviceContainer.mcpOAuthService.disconnect(user.id, (await params).id);
    return null;
  });
}

export const DELETE = withErrorLog(handleDELETE);
