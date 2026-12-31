import { serviceContainer } from "@/bootstrap/serviceContainer";
import { NextRequest, NextResponse } from "next/server";
import { getSessionTokenFromRequest } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/apiError";
import { safeTrack } from "@/lib/serverAnalytics";
import { invalidateCacheByPrefix } from "@/lib/serverCache";
import { toTeamResponseDto } from "@/app/DTOs";
import type { UpdateTeamRequestDto } from "@/app/DTOs";
import type { Team } from "@lufa/sports/entities/Team";
import type { UserRole } from "@lufa/sports/entities/User";
import { withErrorLog } from "@/lib/errorLog";

const teamService = serviceContainer.teamService;
const authService = serviceContainer.authService;
const TEAM_RELATED_CACHE_PREFIXES = ["teams", "dashboard", "standings", "rankings"];

function normalizeEmail(email?: string | null) {
  return email?.trim().toLowerCase() || "";
}

function getTeamCoachEmails(team: Team) {
  const coaches = team.coaches && team.coaches.length > 0 ? team.coaches : team.coach ? [team.coach] : [];
  return coaches.map((coach) => normalizeEmail(coach?.email)).filter(Boolean);
}

function canUserEditTeam(user: { email: string; role: UserRole }, team: Team) {
  const userEmail = normalizeEmail(user.email);

  return (
    user.role === "admin" ||
    userEmail === normalizeEmail(team.contact?.email) ||
    getTeamCoachEmails(team).includes(userEmail)
  );
}

function normalizeOptionalText(value: string | null | undefined): string | undefined {
  if (value === null || value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function sanitizeContactForService(contact?: UpdateTeamRequestDto["contact"]) {
  if (!contact) return undefined;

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
 * GET /api/teams/:id - Obtiene un equipo por ID
 */
async function handleGET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;

    const team = await teamService.getTeamById(id);

    if (!team) {
      return NextResponse.json(
        {
          success: false,
          message: "Equipo no encontrado",
        },
        { status: 404 },
      );
    }

    const apiResponse = toTeamResponseDto(team);
    const token = getSessionTokenFromRequest(request);

    if (token) {
      try {
        const user = await authService.verifyToken(token);
        apiResponse.canEdit = canUserEditTeam(user, team);
      } catch {
        apiResponse.canEdit = false;
      }
    }

    return NextResponse.json({
      success: true,
      data: apiResponse,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al obtener equipo";
    return apiErrorResponse({
      request,
      error,
      message,
      status: 500,
      route: "/api/teams/[id]",
    });
  }
}

/**
 * PUT /api/teams/:id - Actualiza un equipo
 */
async function handlePUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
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
    const team = await teamService.getTeamById(id);

    if (!team) {
      return NextResponse.json(
        {
          success: false,
          message: "Equipo no encontrado",
        },
        { status: 404 },
      );
    }

    const canEdit = canUserEditTeam(user, team);

    if (!canEdit) {
      return NextResponse.json(
        {
          success: false,
          message: "No autorizado. Solo el contacto del equipo, el entrenador o un administrador pueden editarlo",
        },
        { status: 403 },
      );
    }

    const body = (await request.json()) as UpdateTeamRequestDto;

    const isChangingTeamMedia =
      (typeof body.logo === "string" && body.logo !== (team.logo || "")) ||
      (typeof body.backgroundImage === "string" && body.backgroundImage !== (team.backgroundImage || ""));

    if (user.role !== "admin" && isChangingTeamMedia) {
      return NextResponse.json(
        {
          success: false,
          message: "No autorizado. Solo administradores pueden modificar fotos de equipos",
        },
        { status: 403 },
      );
    }

    const updatedTeam = await teamService.updateTeam(id, {
      name: body.name,
      colors: body.colors,
      shortName: body.shortName,
      logo: body.logo,
      backgroundImage: body.backgroundImage,
      contact: sanitizeContactForService(body.contact),
      coach: body.coach,
      coaches: body.coaches,
      status: body.status,
      players: body.players,
    });

    invalidateCacheByPrefix(TEAM_RELATED_CACHE_PREFIXES);
    if (user.role !== "admin") {
      await safeTrack("Team updated", {
        teamId: updatedTeam.id || id,
        teamName: updatedTeam.name,
        divisionId: updatedTeam.division,
        status: updatedTeam.status,
        userRole: user.role,
        changedMedia: isChangingTeamMedia,
      });
    }

    return NextResponse.json({
      success: true,
      message: "Equipo actualizado exitosamente",
      data: toTeamResponseDto(updatedTeam),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al actualizar equipo";
    const status = message.includes("no encontrado")
      ? 404
      : message.includes("Token") || message.includes("Usuario")
        ? 401
        : 400;

    return apiErrorResponse({
      request,
      error,
      message,
      status,
      route: "/api/teams/[id]",
    });
  }
}

/**
 * DELETE /api/teams/:id - Eliminar equipo (no permitido)
 */
async function handleDELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  void request;
  void params;

  return NextResponse.json(
    {
      success: false,
      message: "No permitido. Los equipos no se pueden eliminar",
    },
    { status: 405 },
  );
}

export const GET = withErrorLog(handleGET);
export const PUT = withErrorLog(handlePUT);
export const DELETE = withErrorLog(handleDELETE);
