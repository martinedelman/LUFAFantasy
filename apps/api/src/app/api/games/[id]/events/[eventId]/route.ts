import { serviceContainer } from "@/bootstrap/serviceContainer";
import { NextRequest, NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { getSessionTokenFromRequest } from "@/lib/auth";
import { invalidateCacheByPrefix } from "@/lib/serverCache";
import { toGameResponseDto } from "@/app/DTOs";
import type { GameEventType } from "@lufa/sports/entities/Game";
import { withErrorLog } from "@/lib/errorLog";

const gameService = serviceContainer.gameService;
const correctionService = serviceContainer.correctionService;
const authService = serviceContainer.authService;

interface UpdateGameEventRequest {
  quarter: number;
  type: GameEventType;
  team: string;
  player?: string;
  points?: number;
  details?: unknown;
}

async function handlePATCH(request: NextRequest, { params }: { params: Promise<{ id: string; eventId: string }> }) {
  try {
    const { id, eventId } = await params;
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

    const body = (await request.json()) as UpdateGameEventRequest;
    const eventInput = {
      quarter: Number(body.quarter),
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
        eventId,
        operation: "update",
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

    const updatedGame = await gameService.updateGameEvent(id, eventId, eventInput);
    invalidateCacheByPrefix(["standings", "rankings", "dashboard"]);

    return NextResponse.json({
      success: true,
      message: "Evento actualizado exitosamente",
      data: toGameResponseDto(updatedGame),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al actualizar evento";
    const status = message.includes("no encontrado") ? 404 : 400;

    return apiErrorResponse({ request, error, message, status, route: "/api/games/[id]/events/[eventId]" });
  }
}

async function handleDELETE(request: NextRequest, { params }: { params: Promise<{ id: string; eventId: string }> }) {
  try {
    const { id, eventId } = await params;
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

    const game = await gameService.getGameById(id);
    if (!game) {
      return NextResponse.json({ success: false, message: "Partido no encontrado" }, { status: 404 });
    }

    if (user?.role === "juez" && game.status === "completed") {
      await correctionService.createPendingCorrection({
        game,
        eventId,
        operation: "delete",
        requestedBy: user,
      });

      return NextResponse.json({
        success: true,
        message: "Eliminación enviada. Queda pendiente de aprobación por un administrador.",
        data: toGameResponseDto(game),
        pendingApproval: true,
      });
    }

    const updatedGame = await gameService.removeGameEvent(id, eventId);
    invalidateCacheByPrefix(["standings", "rankings", "dashboard"]);

    return NextResponse.json({
      success: true,
      message: "Evento eliminado exitosamente",
      data: toGameResponseDto(updatedGame),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al eliminar evento";
    const status = message.includes("no encontrado") ? 404 : 400;

    return apiErrorResponse({ request, error, message, status, route: "/api/games/[id]/events/[eventId]" });
  }
}

export const PATCH = withErrorLog(handlePATCH);
export const DELETE = withErrorLog(handleDELETE);
