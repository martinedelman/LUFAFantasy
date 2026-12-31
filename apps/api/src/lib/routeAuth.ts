import { NextRequest, NextResponse } from "next/server";
import { serviceContainer } from "@/bootstrap/serviceContainer";
import { getSessionTokenFromRequest } from "@/lib/auth";

function deny(status: 401 | 403, message: string) {
  return NextResponse.json({ success: false, message }, { status });
}

/** Returns an error response unless the session belongs to an active admin. */
export async function adminOnly(request: NextRequest): Promise<NextResponse | null> {
  const token = getSessionTokenFromRequest(request);
  if (!token) return deny(401, "No autenticado");
  const isAdmin = await serviceContainer.authService.verifyAdmin(token);
  return isAdmin ? null : deny(403, "No autorizado. Solo administradores");
}

/** Returns an error response unless the session belongs to an admin or a judge. */
export async function liveMatchOnly(request: NextRequest): Promise<NextResponse | null> {
  const token = getSessionTokenFromRequest(request);
  if (!token) return deny(401, "No autenticado");
  const allowed = await serviceContainer.authService.verifyLiveMatchAccess(token);
  return allowed ? null : deny(403, "No autorizado. Solo administradores o jueces");
}
