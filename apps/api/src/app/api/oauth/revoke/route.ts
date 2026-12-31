import { NextRequest } from "next/server";
import { serviceContainer } from "@/bootstrap/serviceContainer";
import { oauthResponse, readForm } from "@/lib/mcpOAuth";
import { withErrorLog } from "@/lib/errorLog";

async function handlePOST(request: NextRequest) {
  return oauthResponse(request, "/api/oauth/revoke", async () => {
    await serviceContainer.mcpOAuthService.revokeToken(await readForm(request));
    return {};
  });
}

export const POST = withErrorLog(handlePOST);
