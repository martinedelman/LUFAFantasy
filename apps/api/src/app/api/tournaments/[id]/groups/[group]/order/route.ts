import { NextRequest, NextResponse } from "next/server";
import { serviceContainer } from "@/bootstrap/serviceContainer";
import { apiErrorResponse } from "@/lib/apiError";
import { adminOnly } from "@/lib/routeAuth";
import { invalidateCacheByPrefix } from "@/lib/serverCache";
import { withErrorLog } from "@/lib/errorLog";

/**
 * PUT /api/tournaments/:id/groups/:group/order - Guarda el orden de un grupo
 * definido por sorteo (solo admin). Body: { teamIds: string[] } (vacío borra el sorteo).
 */
async function handlePUT(request: NextRequest, { params }: { params: Promise<{ id: string; group: string }> }) {
  try {
    const denied = await adminOnly(request);
    if (denied) return denied;
    const { id, group } = await params;
    const body = (await request.json()) as { teamIds?: unknown };
    const teamIds = Array.isArray(body.teamIds) ? body.teamIds.map(String) : [];
    const data = await serviceContainer.tournamentBracketService.setManualGroupOrder(id, group, teamIds);
    invalidateCacheByPrefix(["standings", "rankings"]);
    return NextResponse.json({ success: true, data, message: "Sorteo guardado" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al guardar el sorteo";
    const status = message.includes("no encontrado") ? 404 : 400;
    return apiErrorResponse({ request, error, message, status, route: "/api/tournaments/[id]/groups/[group]/order" });
  }
}

export const PUT = withErrorLog(handlePUT);
