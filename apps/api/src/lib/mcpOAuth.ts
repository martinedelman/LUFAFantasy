import { NextRequest, NextResponse } from "next/server";
import { McpOAuthError } from "@lufa/identity-institutional";
import { logApiError } from "@/lib/apiError";
import { currentUserFromRequest } from "@/lib/currentUser";

const NO_STORE = { "Cache-Control": "no-store", Pragma: "no-cache" };

export async function mcpSessionUser(request: NextRequest) {
  return currentUserFromRequest(request).catch(() => null);
}

function toOAuthError(request: NextRequest, error: unknown, route: string) {
  if (error instanceof McpOAuthError) return error;
  logApiError({ request, error, message: "OAuth", status: 500, route });
  return new McpOAuthError("server_error", "No pudimos completar la operación. Probá nuevamente.", 500);
}

export function oauthErrorResponse(request: NextRequest, route: string, caught: unknown) {
  const error = toOAuthError(request, caught, route);
  return NextResponse.json({ error: error.code, error_description: error.message }, { status: error.status, headers: NO_STORE });
}

/** Respuestas con el formato que define OAuth, para las aplicaciones. */
export async function oauthResponse(request: NextRequest, route: string, run: () => object | Promise<object>) {
  try {
    return NextResponse.json(await run(), { headers: NO_STORE });
  } catch (error) {
    return oauthErrorResponse(request, route, error);
  }
}

/** Respuestas con el formato habitual de LUFA, para las pantallas. */
export async function portalResponse(request: NextRequest, route: string, run: () => unknown) {
  try {
    return NextResponse.json({ success: true, data: await run() }, { headers: NO_STORE });
  } catch (caught) {
    const error = toOAuthError(request, caught, route);
    return NextResponse.json({ success: false, message: error.message }, { status: error.status, headers: NO_STORE });
  }
}

export const readForm = async (request: NextRequest) => new URLSearchParams(await request.text());
