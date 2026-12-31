import { NextRequest, NextResponse } from "next/server";
import { serviceContainer } from "@/bootstrap/serviceContainer";
import { fantasyUserFromRequest } from "@/lib/fantasyAuth";
import { fantasyApiErrorResponse } from "@/lib/fantasyApiError";
import { withErrorLog } from "@/lib/errorLog";

const knownMessages = ["Elegí un jugador o una defensa", "El draft todavía", "El draft ya", "No es tu turno", "Ese jugador", "Esa defensa", "No quedan"];

async function handlePOST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = await fantasyUserFromRequest(request);
  if (!user) return NextResponse.json({ success: false, message: "Iniciá sesión para elegir un jugador" }, { status: 401 });
  try {
    const { id } = await context.params;
    const body = await request.json();
    const league = await serviceContainer.fantasyCompetitionService.makePick(user.id, { leagueId: id, playerId: body.playerId ? String(body.playerId) : undefined, defenseTeamId: body.defenseTeamId ? String(body.defenseTeamId) : undefined });
    await serviceContainer.fantasyIdentityService.recordDraftPick(user.id);
    return NextResponse.json({ success: true, data: league });
  } catch (error) {
    return fantasyApiErrorResponse({ request, error, route: "/api/fantasy/v1/leagues/draft/picks", knownMessages, knownStatus: 409 });
  }
}

export const POST = withErrorLog(handlePOST);
