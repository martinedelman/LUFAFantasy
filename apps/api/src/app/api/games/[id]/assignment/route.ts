import { NextRequest, NextResponse } from "next/server";
import { serviceContainer } from "@/bootstrap/serviceContainer";
import { apiErrorResponse } from "@/lib/apiError";
import { adminOnly } from "@/lib/routeAuth";
import { withErrorLog } from "@/lib/errorLog";

/**
 * PATCH /api/games/:id/assignment - Fuerza o libera un cruce de playoffs (solo admin).
 * Body: { homeTeamId, awayTeamId } para forzar, o { release: true } para volver al cálculo automático.
 */
async function handlePATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const denied = await adminOnly(request);
    if (denied) return denied;
    const { id } = await params;
    const body = (await request.json()) as { homeTeamId?: string | null; awayTeamId?: string | null; release?: boolean };
    const service = serviceContainer.tournamentBracketService;
    const data = body.release
      ? await service.releaseAssignment(id)
      : await service.forceAssignment(id, body.homeTeamId || null, body.awayTeamId || null);
    return NextResponse.json({ success: true, data, message: body.release ? "Cruce liberado" : "Cruce forzado" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al actualizar el cruce";
    const status = message.includes("no encontrado") ? 404 : 400;
    return apiErrorResponse({ request, error, message, status, route: "/api/games/[id]/assignment" });
  }
}

export const PATCH = withErrorLog(handlePATCH);
