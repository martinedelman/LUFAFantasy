import { NextRequest, NextResponse } from "next/server";
import { serviceContainer } from "@/bootstrap/serviceContainer";
import { apiErrorResponse } from "@/lib/apiError";
import { adminOnly } from "@/lib/routeAuth";
import { invalidateCacheByPrefix } from "@/lib/serverCache";
import { withErrorLog } from "@/lib/errorLog";

/** POST /api/tournaments/:id/bracket/resolve - Recalcula los cruces de playoffs (solo admin). */
async function handlePOST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const denied = await adminOnly(request);
    if (denied) return denied;
    const { id } = await params;
    const data = await serviceContainer.tournamentBracketService.resolve(id);
    invalidateCacheByPrefix(["standings", "rankings"]);
    return NextResponse.json({ success: true, data, message: "Cruces actualizados" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al actualizar los cruces";
    const status = message.includes("no encontrado") ? 404 : 400;
    return apiErrorResponse({ request, error, message, status, route: "/api/tournaments/[id]/bracket/resolve" });
  }
}

export const POST = withErrorLog(handlePOST);
