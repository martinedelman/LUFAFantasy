import { serviceContainer } from "@/bootstrap/serviceContainer";
import { NextRequest, NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { getSessionTokenFromRequest } from "@/lib/auth";
import { invalidateCacheByPrefix } from "@/lib/serverCache";
import { toGameResponseDto } from "@/app/DTOs";
import { formatGameEventTime } from "@/lib/gameEventTime";
import type { GameEventType } from "@lufa/sports/entities/Game";
import { withErrorLog } from "@/lib/errorLog";

const gameService = serviceContainer.gameService;
const correctionService = serviceContainer.correctionService;
const authService = serviceContainer.authService;

interface CreateGameEventRequest {
  quarter: number;
  type: GameEventType;
  team: string;
  player?: string;
  points?: number;
  details?: unknown;
}

async function handlePOST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const token = getSessionTokenFromRequest(request);
    const user = token ? await authService.verifyToken(token).catch(() => null) : null;
    const canUseLiveMatch = Boolean(user?.canUseLiveMatch());

    if (!canUseLiveMatch) {
      return NextResponse.json(
        {
          success: false,
          message: "No autorizado. Solo administradores o jueces pueden usar Live Match",
        },
        { status: token ? 403 : 401 },
      );
    }

    const body = (await request.json()) as CreateGameEventRequest;
    const eventInput = {
      quarter: Number(body.quarter),
      time: formatGameEventTime(),
      type: body.type,
      team: body.team,
      player: body.player,
      points: body.points === undefined || body.points === null ? undefined : Number(body.points),
      details: body.details,
    };

    const game = await gameService.getGameById(id);
    if (!game) {
      return NextResponse.json({ success: false, message: "Partido no encontrado" }, { status: 404 });
    }

    if (user?.role === "juez" && game.status === "completed") {
      await correctionService.createPendingCorrection({
        game,
        operation: "create",
        proposedEvent: eventInput,
        requestedBy: user,
      });

      return NextResponse.json({
        success: true,
        message: "Corrección enviada. Queda pendiente de aprobación por un administrador.",
        data: toGameResponseDto(game),
        pendingApproval: true,
      });
    }

    const updatedGame = await gameService.addGameEvent(id, eventInput);
    invalidateCacheByPrefix(["standings", "rankings", "dashboard"]);

    return NextResponse.json({
      success: true,
      message: "Evento registrado exitosamente",
      data: toGameResponseDto(updatedGame),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al registrar evento";
    const status = message.includes("no encontrado") ? 404 : 400;

    return apiErrorResponse({ request, error, message, status, route: "/api/games/[id]/events" });
  }
}

export const POST = withErrorLog(handlePOST);
