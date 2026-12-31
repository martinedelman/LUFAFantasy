import { serviceContainer } from "@/bootstrap/serviceContainer";
import { NextRequest, NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { invalidModalityResponse, parseModality } from "@/lib/modality";
import { getSessionTokenFromRequest } from "@/lib/auth";
import { getAuxiliaryRepository } from "@lufa/database/repositories/auxiliary";
import { withErrorLog } from "@/lib/errorLog";

const authService = serviceContainer.authService;
const adminService = serviceContainer.adminService;
const auxiliaryRepo = getAuxiliaryRepository();
const allowedRoles = new Set(["admin", "entrenador_juveniles"]);

interface PlayerRegistrationDocument {
  _id: unknown;
  interestType: string;
  interestLabel: string;
  name: string;
  ageRange: string;
  location: string;
  whatsapp: string;
  whatsappDigits: string;
  experience?: string;
  createdAt: Date;
}

function toRegistrationResponse(doc: PlayerRegistrationDocument) {
  return {
    id: String(doc._id),
    interestType: doc.interestType,
    interestLabel: doc.interestLabel,
    name: doc.name,
    ageRange: doc.ageRange,
    location: doc.location,
    whatsapp: doc.whatsapp,
    whatsappDigits: doc.whatsappDigits,
    experience: doc.experience || "",
    createdAt: doc.createdAt.toISOString(),
  };
}

async function handleGET(request: NextRequest) {
  try {
    const token = getSessionTokenFromRequest(request);

    if (!token) {
      return NextResponse.json({ success: false, message: "No autenticado" }, { status: 401 });
    }

    const user = await authService.verifyToken(token);

    if (!allowedRoles.has(user.role)) {
      return NextResponse.json(
        {
          success: false,
          message: "No autorizado. Solo entrenadores juveniles o administradores pueden ver inscripciones.",
        },
        { status: 403 },
      );
    }

    const modality = parseModality(request.nextUrl.searchParams);
    if (!modality) return invalidModalityResponse();

    const docs = (await auxiliaryRepo.listFlagInterests({
      playerRegistrationsOnly: true,
      modality,
    })) as unknown as PlayerRegistrationDocument[];

    const settings = await adminService.getSiteSettings(modality);

    return NextResponse.json({
      success: true,
      data: docs.map(toRegistrationResponse),
      settings: {
        whatsappMessageTemplate: settings.whatsappMessageTemplate,
      },
    });
  } catch (error) {
    return apiErrorResponse({
      request,
      error,
      message: "Error al obtener jugadores inscriptos",
      status: 500,
      route: "/api/flag-interest/player-registrations",
    });
  }
}

export const GET = withErrorLog(handleGET);
