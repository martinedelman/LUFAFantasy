import { serviceContainer } from "@/bootstrap/serviceContainer";
import { NextRequest, NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { invalidModalityResponse, parseModality } from "@/lib/modality";
import { PlayerPosition, PlayerStatus } from "@lufa/sports/entities/Player";
import { toPlayerResponseDto } from "@/app/DTOs";
import type { CreatePlayerRequestDto } from "@/app/DTOs";
import { invalidateCacheByPrefix } from "@/lib/serverCache";
import { adminOnly } from "@/lib/routeAuth";
import { canViewPrivateData, getPlayerViewer, PLAYER_RESPONSE_HEADERS, toPlayerDtoFor } from "@/lib/playerAccess";
import { withErrorLog } from "@/lib/errorLog";

const playerService = serviceContainer.playerService;
const TEAM_RELATED_CACHE_PREFIXES = ["teams", "dashboard", "standings", "rankings"];

function parseRequiredDate(value: unknown, fieldLabel: string): Date {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${fieldLabel} es requerida`);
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

/**
 * GET /api/players - Obtiene todos los jugadores con filtros y paginación.
 * Los datos personales sólo se incluyen para un administrador o el propio jugador.
 */
async function handleGET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const email = searchParams.get("email");
    const team = searchParams.get("team");
    const position = searchParams.get("position") as PlayerPosition | null;
    const status = searchParams.get("status") as PlayerStatus | null;
    const search = searchParams.get("search");
    const page = parseInt(searchParams.get("page") || "1");
    const limit = parseInt(searchParams.get("limit") || "20");
    const returnAll = searchParams.get("all") === "true";
    const modality = parseModality(searchParams);
    if (!modality) return invalidModalityResponse();

    const viewer = await getPlayerViewer(request);

    if (email) {
      // Buscar por email revelaría a quién pertenece: sólo el propio usuario o un administrador.
      if (!canViewPrivateData(viewer, email)) {
        return NextResponse.json(
          { success: false, message: viewer ? "No autorizado" : "No autenticado" },
          { status: viewer ? 403 : 401 },
        );
      }

      const player = await playerService.getPlayerByEmail(email, modality);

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
        data: toPlayerDtoFor(viewer, player),
      }, { headers: PLAYER_RESPONSE_HEADERS });
    }

    // Construir filtros
    const filters: {
      team?: string;
      position?: PlayerPosition;
      status?: PlayerStatus;
      search?: string;
      modality: typeof modality;
    } = { modality };
    if (team) filters.team = team;
    if (position) filters.position = position;
    if (status) filters.status = status;
    if (search) filters.search = search;

    // Obtener jugadores
    const allPlayers = await playerService.listPlayers(filters);

    // Aplicar paginación
    const total = allPlayers.length;
    const startIndex = returnAll ? 0 : (page - 1) * limit;
    const endIndex = returnAll ? total : startIndex + limit;
    const paginatedPlayers = returnAll ? allPlayers : allPlayers.slice(startIndex, endIndex);
    const totalPages = returnAll ? 1 : Math.ceil(total / limit);

    // Convertir a respuesta API
    const responseData = paginatedPlayers.map((player) => toPlayerDtoFor(viewer, player));

    return NextResponse.json({
      success: true,
      data: responseData,
      pagination: {
        current: returnAll ? 1 : page,
        total: totalPages,
        pages: totalPages,
        hasNext: returnAll ? false : endIndex < total,
        hasPrev: returnAll ? false : page > 1,
      },
    }, { headers: PLAYER_RESPONSE_HEADERS });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al obtener jugadores";
    return apiErrorResponse({ request, error, message, status: 500, route: "/api/players" });
  }
}

/**
 * POST /api/players - Crea un nuevo jugador (sólo administradores)
 */
async function handlePOST(request: NextRequest) {
  try {
    const denied = await adminOnly(request);
    if (denied) return denied;

    const body = (await request.json()) as CreatePlayerRequestDto;
    const modality = parseModality(request.nextUrl.searchParams);
    if (!modality) return invalidModalityResponse();

    // Validación básica
    if (!body.firstName || !body.lastName || !body.dateOfBirth || !body.team || !body.position) {
      return NextResponse.json(
        {
          success: false,
          message: "Datos incompletos: firstName, lastName, dateOfBirth, team y position son requeridos",
        },
        { status: 400 },
      );
    }

    const dateOfBirth = parseRequiredDate(body.dateOfBirth, "dateOfBirth");

    const player = await playerService.createPlayer({
      firstName: body.firstName,
      lastName: body.lastName,
      profilePicture: body.profilePicture,
      dateOfBirth,
      team: body.team,
      jerseyNumber: body.jerseyNumber,
      position: body.position,
      secondaryPosition: normalizeSecondaryPosition(body.secondaryPosition),
      email: body.email,
      phone: body.phone,
      height: body.height,
      weight: body.weight,
      experience: body.experience,
      emergencyContact: body.emergencyContact,
      status: body.status,
    }, modality);

    invalidateCacheByPrefix(TEAM_RELATED_CACHE_PREFIXES);

    return NextResponse.json(
      {
        success: true,
        message: "Jugador creado exitosamente",
        data: toPlayerResponseDto(player),
      },
      { status: 201 },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al crear jugador";
    const status = message.includes("existe") ? 409 : 400;

    return apiErrorResponse({ request, error, message, status, route: "/api/players" });
  }
}

export const GET = withErrorLog(handleGET);
export const POST = withErrorLog(handlePOST);
