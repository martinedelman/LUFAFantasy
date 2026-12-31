import { NextRequest } from "next/server";
import { serviceContainer } from "@/bootstrap/serviceContainer";
import { oauthResponse } from "@/lib/mcpOAuth";
import { withErrorLog } from "@/lib/errorLog";

async function handleGET(request: NextRequest) {
  return oauthResponse(request, "/api/oauth/protected-resource", () =>
    serviceContainer.mcpOAuthService.protectedResourceMetadata(),
  );
}

export const GET = withErrorLog(handleGET);
