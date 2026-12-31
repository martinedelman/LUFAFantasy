import { serviceContainer } from "@/bootstrap/serviceContainer";
import { NextRequest, NextResponse } from "next/server";
import { getSessionTokenFromRequest } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/apiError";
import { safeTrack } from "@/lib/serverAnalytics";
import { PlayerPosition } from "@lufa/sports/entities/Player";
import type { UpdatePlayerRequestDto } from "@/app/DTOs";
import { invalidateCacheByPrefix } from "@/lib/serverCache";
import { adminOnly } from "@/lib/routeAuth";
import { getPlayerViewer, normalizeEmail, PLAYER_RESPONSE_HEADERS, toPlayerDtoFor } from "@/lib/playerAccess";
import { invalidModalityResponse, parseModality } from "@/lib/modality";
import { withErrorLog } from "@/lib/errorLog";

const playerService = serviceContainer.playerService;
const authService = serviceContainer.authService;
const TEAM_RELATED_CACHE_PREFIXES = ["teams", "dashboard", "standings", "rankings"];

function parseOptionalDate(value: unknown, fieldLabel: string): Date | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${fieldLabel} no puede ser nula`);
  }

  const parsedDate = new Date(value);
  if (Number.isNaN(parsedDate.getTime())) {
    throw new Error(`${fieldLabel} inválida`);
  }

  return parsedDate;
}

function normalizeSecondaryPosition(value: unknown): PlayerPosition | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }

  if (typeof value === "string" && value.trim().length === 0) {
    return undefined;
  }

  return value as PlayerPosition;
}

function isJerseyOnlyUpdate(body: UpdatePlayerRequestDto) {
  const allowedFields = new Set(["jerseyNumber"]);
  const fields = Object.keys(body);
  return fields.length === 1 && fields.every((field) => allowedFields.has(field));
}

/**
 * GET /api/players/:id - Obtiene un jugador por ID.
 * Los datos personales sólo se incluyen para un administrador o el propio jugador.
 */
async function handleGET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const modality = parseModality(request.nextUrl.searchParams);
    if (!modality) return invalidModalityResponse();

    const player = await playerService.getPlayerById(id, modality);

    if (!player) {
      return NextResponse.json(
        {
          success: false,
          message: "Jugador no encontrado",
        },
        { status: 404 },
      );
    }

    return NextResponse.json({
      success: true,
      data: {
        ...toPlayerDtoFor(await getPlayerViewer(request), player),
        profiles: await playerService.listModalityProfiles(id),
        homeModality: await playerService.getHomeModality(id),
      },
    }, { headers: PLAYER_RESPONSE_HEADERS });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al obtener jugador";
    return apiErrorResponse({ request, error, message, status: 500, route: "/api/players/[id]" });
  }
}

/**
 * PUT /api/players/:id - Actualiza un jugador
 */
async function handlePUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const modality = parseModality(request.nextUrl.searchParams);
    if (!modality) return invalidModalityResponse();
    const token = getSessionTokenFromRequest(request);

    if (!token) {
      return NextResponse.json(
        {
          success: false,
          message: "No autenticado",
        },
        { status: 401 },
      );
    }

    const user = await authService.verifyToken(token);
    const player = await playerService.getPlayerById(id);

    if (!player) {
      return NextResponse.json(
        {
          success: false,
          message: "Jugador no encontrado",
        },
        { status: 404 },
      );
    }

    const body = (await request.json()) as UpdatePlayerRequestDto;
    const canEdit =
      user.role === "admin" ||
      normalizeEmail(user.email) === normalizeEmail(player.email) ||
      (user.role === "juez" && isJerseyOnlyUpdate(body));
    if (!canEdit) {
      return NextResponse.json(
        {
          success: false,
          message: "No autorizado. Solo el jugador, un administrador o un juez desde Live Match puede editarlo",
        },
        { status: 403 },
      );
    }

    if (body.status !== undefined && user.role !== "admin") {
      return NextResponse.json(
        {
          success: false,
          message: "No autorizado. Solo un administrador puede cambiar el estado del jugador",
        },
        { status: 403 },
      );
    }

    if (body.team !== undefined && user.role !== "admin") {
      return NextResponse.json(
        {
          success: false,
          message: "No autorizado. Solo un administrador puede cambiar el equipo del jugador",
        },
        { status: 403 },
      );
    }

    const dateOfBirth = parseOptionalDate(body.dateOfBirth, "dateOfBirth");

    const updatedPlayer = await playerService.updatePlayer(id, {
      firstName: body.firstName,
      lastName: body.lastName,
      profilePicture: body.profilePicture,
      dateOfBirth,
      registrationDate: body.registrationDate ? new Date(body.registrationDate) : undefined,
      team: body.team,
      email: body.email,
      phone: body.phone,
      jerseyNumber: body.jerseyNumber,
      position: body.position,
      secondaryPosition: normalizeSecondaryPosition(body.secondaryPosition),
      height: body.height,
      weight: body.weight,
      experience: body.experience,
      emergencyContact: body.emergencyContact,
      status: body.status,
    }, modality);

    invalidateCacheByPrefix(TEAM_RELATED_CACHE_PREFIXES);

    if (user.role === "user") {
      await safeTrack("Player updated", {
        playerId: updatedPlayer.id || id,
        teamId: updatedPlayer.team,
        position: updatedPlayer.position,
        status: updatedPlayer.status,
        userRole: user.role,
        changedProfilePicture: body.profilePicture !== undefined && body.profilePicture !== player.profilePicture,
      });
    }

    return NextResponse.json({
      success: true,
      message: "Jugador actualizado exitosamente",
      data: toPlayerDtoFor(user, updatedPlayer),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al actualizar jugador";
    const status = message.includes("no encontrado")
      ? 404
      : message.includes("Token") || message.includes("Usuario")
        ? 401
        : 400;

    return apiErrorResponse({ request, error, message, status, route: "/api/players/[id]" });
  }
}

/**
 * DELETE /api/players/:id - Elimina un jugador (sólo administradores)
 */
async function handleDELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const denied = await adminOnly(request);
    if (denied) return denied;

    const { id } = await params;

    await playerService.deletePlayer(id);

    invalidateCacheByPrefix(TEAM_RELATED_CACHE_PREFIXES);

    return NextResponse.json({
      success: true,
      message: "Jugador eliminado exitosamente",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al eliminar jugador";
    const status = message.includes("no encontrado") ? 404 : 500;

    return apiErrorResponse({ request, error, message, status, route: "/api/players/[id]" });
  }
}

export const GET = withErrorLog(handleGET);
export const PUT = withErrorLog(handlePUT);
export const DELETE = withErrorLog(handleDELETE);
