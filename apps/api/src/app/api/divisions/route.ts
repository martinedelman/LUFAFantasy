import { serviceContainer } from "@/bootstrap/serviceContainer";
import { NextRequest, NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { adminOnly } from "@/lib/routeAuth";
import { invalidModalityResponse, parseModality, resolveModality } from "@/lib/modality";
import { DivisionCategory } from "@lufa/sports/entities/Division";
import { toDivisionResponseDto } from "@/app/DTOs";
import type { CreateDivisionRequestDto } from "@/app/DTOs";
import { withErrorLog } from "@/lib/errorLog";

const divisionService = serviceContainer.divisionService;

/**
 * GET /api/divisions - Obtiene todas las divisiones con filtros y paginación
 */
async function handleGET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const tournament = searchParams.get("tournament");
    const category = searchParams.get("category") as DivisionCategory | null;
    const page = parseInt(searchParams.get("page") || "1");
    const limit = parseInt(searchParams.get("limit") || "10");
    const modality = parseModality(searchParams);
    if (!modality) return invalidModalityResponse();

    // Construir filtros
    const filters: { tournament?: string; category?: DivisionCategory; modality: typeof modality } = { modality };
    if (tournament) filters.tournament = tournament;
    if (category) filters.category = category;

    // Obtener divisiones
    const allDivisions = await divisionService.listDivisions(filters);

    // Aplicar paginación
    const total = allDivisions.length;
    const startIndex = (page - 1) * limit;
    const endIndex = startIndex + limit;
    const paginatedDivisions = allDivisions.slice(startIndex, endIndex);

    // Convertir a respuesta API
    const responseData = paginatedDivisions.map((division) => toDivisionResponseDto(division));

    return NextResponse.json({
      success: true,
      data: responseData,
      pagination: {
        current: page,
        total: Math.ceil(total / limit),
        pages: Math.ceil(total / limit),
        hasNext: endIndex < total,
        hasPrev: page > 1,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al obtener divisiones";
    return apiErrorResponse({ request, error, message, status: 500, route: "/api/divisions" });
  }
}

/**
 * POST /api/divisions - Crea una nueva división (sólo administradores)
 */
async function handlePOST(request: NextRequest) {
  try {
    const denied = await adminOnly(request);
    if (denied) return denied;

    const body = (await request.json()) as CreateDivisionRequestDto;
    const modality = resolveModality(body.modality, request.nextUrl.searchParams);
    if (!modality) return invalidModalityResponse();

    // Validación básica
    if (!body.name || !body.category) {
      return NextResponse.json(
        {
          success: false,
          message: "Datos incompletos: name y category son requeridos",
        },
        { status: 400 },
      );
    }

    const division = await divisionService.createDivision({
      name: body.name,
      category: body.category,
      ageGroup: body.ageGroup,
      tournament: body.tournament,
      maxTeams: body.maxTeams,
      teams: body.teams,
      modality,
    });

    return NextResponse.json(
      {
        success: true,
        message: "División creada exitosamente",
        data: toDivisionResponseDto(division),
      },
      { status: 201 },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al crear división";
    const status = message.includes("existe") ? 409 : 400;

    return apiErrorResponse({ request, error, message, status, route: "/api/divisions" });
  }
}

export const GET = withErrorLog(handleGET);
export const POST = withErrorLog(handlePOST);
