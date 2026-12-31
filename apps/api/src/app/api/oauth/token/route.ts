import { NextRequest } from "next/server";
import { serviceContainer } from "@/bootstrap/serviceContainer";
import { oauthResponse, readForm } from "@/lib/mcpOAuth";

export async function POST(request: NextRequest) {
  return oauthResponse(request, "/api/oauth/token", async () =>
    serviceContainer.mcpOAuthService.exchangeToken(await readForm(request)),
  );
}
