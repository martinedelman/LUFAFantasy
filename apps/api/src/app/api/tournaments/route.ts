import { serviceContainer } from "@/bootstrap/serviceContainer";
import { NextRequest, NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { invalidModalityResponse, parseModality, resolveModality } from "@/lib/modality";
import { TournamentStatus } from "@lufa/sports/entities/Tournament";
import { getSessionTokenFromRequest } from "@/lib/auth";
import { toDivisionResponseDto, toTournamentResponseDto } from "@/app/DTOs";
import type { CreateTournamentRequestDto, TournamentResponseDto } from "@/app/DTOs";
import type { Tournament } from "@lufa/sports/entities/Tournament";
import { withErrorLog } from "@/lib/errorLog";

const tournamentService = serviceContainer.tournamentService;
const divisionService = serviceContainer.divisionService;
const authService = serviceContainer.authService;

async function toPopulatedTournamentResponse(tournament: Tournament): Promise<TournamentResponseDto> {
  const divisions = await Promise.all(
    tournament.divisions.map((divisionId) => divisionService.getDivisionById(divisionId)),
  );

  return {
    ...toTournamentResponseDto(tournament),
    divisions: divisions.filter((division): division is NonNullable<typeof division> => division !== null).map(toDivisionResponseDto),
  };
}

/**
 * GET /api/tournaments - Obtiene todos los torneos con filtros y paginación
 */
async function handleGET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status") as TournamentStatus | null;
    const year = searchParams.get("year");
    const page = parseInt(searchParams.get("page") || "1");
    const limit = parseInt(searchParams.get("limit") || "10");
    const modality = parseModality(searchParams);
    if (!modality) return invalidModalityResponse();

    // Construir filtros
    const filters: { status?: TournamentStatus; year?: number; modality: typeof modality } = { modality };
    if (status) filters.status = status;
    if (year) filters.year = parseInt(year);

    // Obtener torneos
    const allTournaments = await tournamentService.listTournaments(filters);

    // Aplicar paginación
    const total = allTournaments.length;
    const startIndex = (page - 1) * limit;
    const endIndex = startIndex + limit;
    const paginatedTournaments = allTournaments.slice(startIndex, endIndex);

    // Convertir a respuesta API
    const responseData = await Promise.all(paginatedTournaments.map(toPopulatedTournamentResponse));

    return NextResponse.json({
      success: true,
      data: responseData,
      pagination: {
        current: page,
        total,
        pages: Math.ceil(total / limit),
        hasNext: endIndex < total,
        hasPrev: page > 1,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al obtener torneos";
    return apiErrorResponse({ request, error, message, status: 500, route: "/api/tournaments" });
  }
}

/**
 * POST /api/tournaments - Crea un nuevo torneo (solo admin)
 */
async function handlePOST(request: NextRequest) {
  try {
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

    const isAdmin = await authService.verifyAdmin(token);
    if (!isAdmin) {
      return NextResponse.json(
        {
          success: false,
          message: "No autorizado. Solo administradores pueden crear torneos",
        },
        { status: 403 },
      );
    }

    const body = (await request.json()) as CreateTournamentRequestDto;
    // The site's modality comes in the query; an explicit body value wins.
    const modality = resolveModality(body.modality, request.nextUrl.searchParams);
    if (!modality) return invalidModalityResponse();

    // Validación básica
    if (!body.name || !body.season || !body.year || !body.startDate || !body.endDate || !body.status || !body.format) {
      return NextResponse.json(
        {
          success: false,
          message: "Datos incompletos: name, season, year, startDate, endDate, status y format son requeridos",
        },
        { status: 400 },
      );
    }

    const tournament = await tournamentService.createTournament({
      name: body.name,
      season: body.season,
      year: body.year,
      startDate: new Date(body.startDate),
      endDate: new Date(body.endDate),
      status: body.status,
      format: body.format,
      playoffCriteria: body.playoffCriteria,
      description: body.description,
      registrationDeadline: body.registrationDeadline ? new Date(body.registrationDeadline) : undefined,
      divisions: body.divisions,
      participatingTeams: body.participatingTeams,
      rules: body.rules,
      prizes: body.prizes,
      modality,
    });

    return NextResponse.json(
      {
        success: true,
        message: "Torneo creado exitosamente",
        data: toTournamentResponseDto(tournament),
      },
      { status: 201 },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al crear torneo";
    const status = message.includes("existe") ? 409 : 400;

    return apiErrorResponse({ request, error, message, status, route: "/api/tournaments" });
  }
}

export const GET = withErrorLog(handleGET);
export const POST = withErrorLog(handlePOST);
