import { NextRequest, NextResponse } from "next/server";
import type { GameStatus } from "@lufa/sports/entities/Game";
import { serviceContainer } from "@/bootstrap/serviceContainer";
import { apiErrorResponse } from "@/lib/apiError";
import { adminOnly } from "@/lib/routeAuth";
import { invalidateCacheByPrefix } from "@/lib/serverCache";
import { withErrorLog } from "@/lib/errorLog";

/**
 * PUT /api/games/:id/result - Carga el marcador final y el estado de un partido
 * de un torneo "groups_playoffs" y actualiza los cruces (solo admin).
 * Body: { homeScore, awayScore, status }.
 */
async function handlePUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const denied = await adminOnly(request);
    if (denied) return denied;
    const { id } = await params;
    const body = (await request.json()) as { homeScore?: unknown; awayScore?: unknown; status?: unknown };
    const data = await serviceContainer.tournamentBracketService.recordResult(id, {
      homeScore: Number(body.homeScore),
      awayScore: Number(body.awayScore),
      status: String(body.status || "completed") as GameStatus,
    });
    invalidateCacheByPrefix(["standings", "rankings"]);
    return NextResponse.json({ success: true, data, message: "Resultado guardado" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al guardar el resultado";
    const status = message.includes("no encontrado") ? 404 : 400;
    return apiErrorResponse({ request, error, message, status, route: "/api/games/[id]/result" });
  }
}

export const PUT = withErrorLog(handlePUT);
