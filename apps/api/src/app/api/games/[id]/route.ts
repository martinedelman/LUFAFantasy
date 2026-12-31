import { serviceContainer } from "@/bootstrap/serviceContainer";
import { NextRequest, NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { adminOnly, liveMatchOnly } from "@/lib/routeAuth";
import { invalidateCacheByPrefix } from "@/lib/serverCache";
import { toGameResponseDto } from "@/app/DTOs";
import type { UpdateGameScoreRequestDto } from "@/app/DTOs";
import { withErrorLog } from "@/lib/errorLog";

const gameService = serviceContainer.gameService;

/**
 * GET /api/games/:id - Obtiene un partido por ID
 */
async function handleGET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;

    const game = await gameService.getGameById(id);

    if (!game) {
      return NextResponse.json(
        {
          success: false,
          message: "Partido no encontrado",
        },
        { status: 404 },
      );
    }

    return NextResponse.json({
      success: true,
      data: toGameResponseDto(game),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al obtener partido";
    return apiErrorResponse({ request, error, message, status: 500, route: "/api/games/[id]" });
  }
}

/**
 * PUT /api/games/:id - Actualiza el score de un partido
 */
async function handlePUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const denied = await liveMatchOnly(request);
    if (denied) return denied;
    const { id } = await params;
    const body = (await request.json()) as UpdateGameScoreRequestDto;

    if (!body.score) {
      return NextResponse.json(
        {
          success: false,
          message: "Score es requerido",
        },
        { status: 400 },
      );
    }

    // Validar estructura básica del score
    if (!body.score.home || !body.score.away) {
      return NextResponse.json(
        {
          success: false,
          message: "Score debe incluir home y away",
        },
        { status: 400 },
      );
    }

    // Actualizar score usando el servicio
    const updatedGame = await gameService.updateGameScore(id, {
      home: body.score.home,
      away: body.score.away,
    });

    // Si se especifica el estado completed, marcar como completado
    if (body.status === "completed") {
      await gameService.completeGame(id);
    }

    invalidateCacheByPrefix(["standings", "rankings"]);

    return NextResponse.json({
      success: true,
      message: "Score actualizado exitosamente",
      data: toGameResponseDto(updatedGame),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al actualizar score";
    const status = message.includes("no encontrado") ? 404 : 400;

    return apiErrorResponse({ request, error, message, status, route: "/api/games/[id]" });
  }
}

/**
 * DELETE /api/games/:id - Elimina un partido
 */
async function handleDELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const denied = await adminOnly(request);
    if (denied) return denied;
    const { id } = await params;

    await gameService.deleteGame(id);

    return NextResponse.json({
      success: true,
      message: "Partido eliminado exitosamente",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al eliminar partido";
    const status = message.includes("no encontrado") ? 404 : message.includes("completado") ? 409 : 400;

    return apiErrorResponse({ request, error, message, status, route: "/api/games/[id]" });
  }
}

export const GET = withErrorLog(handleGET);
export const PUT = withErrorLog(handlePUT);
export const DELETE = withErrorLog(handleDELETE);
