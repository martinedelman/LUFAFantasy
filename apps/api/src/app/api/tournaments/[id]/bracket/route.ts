import { NextRequest, NextResponse } from "next/server";
import { serviceContainer } from "@/bootstrap/serviceContainer";
import { apiErrorResponse } from "@/lib/apiError";

/**
 * GET /api/tournaments/:id/bracket - Fixture, tablas de grupos, llave y
 * posiciones finales de un torneo con formato "groups_playoffs".
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const data = await serviceContainer.tournamentBracketService.getView(id);
    return NextResponse.json({ success: true, data }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al obtener el fixture";
    const status = message.includes("no encontrado") ? 404 : message.includes("formato") || message.includes("estructura") ? 400 : 500;
    return apiErrorResponse({ request, error, message, status, route: "/api/tournaments/[id]/bracket" });
  }
}
