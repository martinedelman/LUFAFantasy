import { serviceContainer } from "@/bootstrap/serviceContainer";
import { NextRequest, NextResponse } from "next/server";
import { getSessionTokenFromRequest } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/apiError";
import { invalidModalityResponse, parseModality } from "@/lib/modality";
import { buildRequestCacheKey, createCacheHeaders, getCachedValue, invalidateCacheByPrefix } from "@/lib/serverCache";
import { TeamStatus } from "@lufa/sports/entities/Team";
import { getReportingRepository } from "@lufa/database/repositories/reporting";
import { toDivisionResponseDto, toTeamResponseDto } from "@/app/DTOs";
import type { CreateTeamRequestDto } from "@/app/DTOs";
import { withErrorLog } from "@/lib/errorLog";

const teamService = serviceContainer.teamService;
const divisionService = serviceContainer.divisionService;
const authService = serviceContainer.authService;
const reportingRepo = getReportingRepository();
const TEAMS_CACHE_TTL_SECONDS = 1800; // 30 minutos
const TEAM_RELATED_CACHE_PREFIXES = ["teams", "dashboard", "standings", "rankings"];
const PUBLIC_GET_CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function normalizeOptionalText(value: string | null | undefined): string | undefined {
  if (value === null || value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function sanitizeContactForService(contact: CreateTeamRequestDto["contact"]) {
  return {
    email: normalizeOptionalText(contact.email),
    phone: normalizeOptionalText(contact.phone),
    address: normalizeOptionalText(contact.address),
    socialMedia: contact.socialMedia
      ? {
          facebook: normalizeOptionalText(contact.socialMedia.facebook),
          instagram: normalizeOptionalText(contact.socialMedia.instagram),
          x: normalizeOptionalText(contact.socialMedia.x ?? contact.socialMedia.twitter),
          twitter: normalizeOptionalText(contact.socialMedia.twitter),
        }
      : undefined,
  };
}

/**
 * GET /api/teams - Obtiene todos los equipos con filtros y paginación
 */
async function handleGET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const modality = parseModality(searchParams);
    if (!modality) return invalidModalityResponse();
    // v2 invalida respuestas que exponían la división solamente como ID.
    const cacheKey = buildRequestCacheKey("teams:list:v2", searchParams);
    const payload = await getCachedValue(
      cacheKey,
      TEAMS_CACHE_TTL_SECONDS * 1000,
      async () => {
        const division = searchParams.get("division");
        const tournament = searchParams.get("tournament");
        const status = searchParams.get("status") as TeamStatus | null;
        const page = parseInt(searchParams.get("page") || "1");
        const limit = parseInt(searchParams.get("limit") || "10");

        // Construir filtros
        const filters: { tournament?: string; division?: string; status?: TeamStatus; modality: typeof modality } = {
          modality,
        };
        if (tournament) filters.tournament = tournament;
        if (division) filters.division = division;
        if (status) filters.status = status;

        // Obtener equipos
        const allTeams = await teamService.listTeams(filters);

        // Aplicar paginación
        const total = allTeams.length;
        const startIndex = (page - 1) * limit;
        const endIndex = startIndex + limit;
        const paginatedTeams = allTeams.slice(startIndex, endIndex);

        // Convertir a respuesta API
        const responseData = paginatedTeams.map((team) => toTeamResponseDto(team));
        const divisionIds = [...new Set(responseData.flatMap((team) => typeof team.division === "string" ? [team.division] : []))];
        const divisions = await Promise.all(divisionIds.map((divisionId) => divisionService.getDivisionById(divisionId)));
        const divisionsById = new Map(
          divisions.flatMap((division) => division?.id ? [[division.id, toDivisionResponseDto(division)] as const] : []),
        );
        const teamIds = responseData.flatMap((team) => (team._id ? [team._id] : []));
        const activePlayerCountByTeam = await reportingRepo.getActivePlayerCounts(teamIds);

        return {
          data: responseData.map((team) => ({
            ...team,
            division: typeof team.division === "string" ? (divisionsById.get(team.division) ?? team.division) : team.division,
            activePlayerCount: team._id ? (activePlayerCountByTeam[team._id] ?? 0) : 0,
          })),
          pagination: {
            current: page,
            total: Math.ceil(total / limit),
            pages: Math.ceil(total / limit),
            hasNext: endIndex < total,
            hasPrev: page > 1,
          },
        };
      },
      { tags: ["teams"] },
    );

    return NextResponse.json(
      {
        success: true,
        ...payload,
      },
      {
        headers: {
          ...createCacheHeaders(TEAMS_CACHE_TTL_SECONDS),
          ...PUBLIC_GET_CORS_HEADERS,
        },
      },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al obtener equipos";
    return apiErrorResponse({
      request,
      error,
      message,
      status: 500,
      route: "/api/teams",
    });
  }
}

async function handleOPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: PUBLIC_GET_CORS_HEADERS,
  });
}

/**
 * POST /api/teams - Crea un nuevo equipo (solo admin)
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
          message: "No autorizado. Solo administradores pueden crear equipos",
        },
        { status: 403 },
      );
    }

    const body = (await request.json()) as CreateTeamRequestDto;

    // Validación básica
    if (!body.name || !body.division || !body.colors || !body.contact) {
      return NextResponse.json(
        {
          success: false,
          message: "Datos incompletos: name, division, colors y contact son requeridos",
        },
        { status: 400 },
      );
    }

    const team = await teamService.createTeam({
      name: body.name,
      colors: body.colors,
      division: body.division,
      contact: sanitizeContactForService(body.contact),
      coach: body.coach,
      coaches: body.coaches,
      shortName: body.shortName,
      logo: body.logo,
      backgroundImage: body.backgroundImage,
      tournament: body.tournament,
      players: body.players,
      status: body.status,
    });

    invalidateCacheByPrefix(TEAM_RELATED_CACHE_PREFIXES);

    return NextResponse.json(
      {
        success: true,
        message: "Equipo creado exitosamente",
        data: toTeamResponseDto(team),
      },
      { status: 201 },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al crear equipo";
    const status = message.includes("existe") ? 409 : 400;

    return apiErrorResponse({
      request,
      error,
      message,
      status,
      route: "/api/teams",
    });
  }
}

export const GET = withErrorLog(handleGET);
export const OPTIONS = withErrorLog(handleOPTIONS);
export const POST = withErrorLog(handlePOST);
