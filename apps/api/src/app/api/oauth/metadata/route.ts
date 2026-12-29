import { NextRequest } from "next/server";
import { serviceContainer } from "@/bootstrap/serviceContainer";
import { oauthResponse } from "@/lib/mcpOAuth";

export async function GET(request: NextRequest) {
  return oauthResponse(request, "/api/oauth/metadata", () => serviceContainer.mcpOAuthService.authorizationServerMetadata());
}
