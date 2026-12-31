import { NextRequest } from "next/server";
import { McpOAuthError } from "@lufa/identity-institutional";
import { serviceContainer } from "@/bootstrap/serviceContainer";
import { mcpSessionUser, portalResponse } from "@/lib/mcpOAuth";
import { withErrorLog } from "@/lib/errorLog";

const ROUTE = "/api/oauth/authorization";

/** Qué mostrar en la pantalla de autorización. */
async function handleGET(request: NextRequest) {
  return portalResponse(request, ROUTE, async () =>
    serviceContainer.mcpOAuthService.describeAuthorization(await mcpSessionUser(request), request.nextUrl.searchParams),
  );
}

/** Autoriza o rechaza. Devuelve la dirección de la aplicación a la que hay que volver. */
async function handlePOST(request: NextRequest) {
  return portalResponse(request, ROUTE, async () => {
    // La cookie de sesión se comparte con otros sitios de LUFA: sólo vale una decisión tomada en la pantalla.
    if (!serviceContainer.mcpOAuthService.isIssuerOrigin(request.headers.get("origin"))) {
      throw new McpOAuthError("access_denied", "La solicitud no es válida.", 403);
    }
    const user = await mcpSessionUser(request);
    if (!user) throw new McpOAuthError("login_required", "Tu sesión venció. Recargá la página para volver a ingresar.", 401);
    const body = (await request.json().catch(() => null)) as { approve?: unknown; allowEdit?: unknown } | null;
    if (typeof body?.approve !== "boolean") throw new McpOAuthError("invalid_request", "La solicitud no es válida.");
    return {
      redirectTo: await serviceContainer.mcpOAuthService.decideAuthorization(
        user,
        request.nextUrl.searchParams,
        body.approve,
        body.allowEdit === true,
      ),
    };
  });
}

export const GET = withErrorLog(handleGET);
export const POST = withErrorLog(handlePOST);
