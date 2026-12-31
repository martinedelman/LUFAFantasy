import { serviceContainer } from "@/bootstrap/serviceContainer";
import { NextRequest, NextResponse } from "next/server";
import { getSessionTokenFromRequest } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/apiError";
import { invalidModalityResponse, parseModality } from "@/lib/modality";
import { withErrorLog } from "@/lib/errorLog";

const adminService = serviceContainer.adminService;
const authService = serviceContainer.authService;

async function handleGET(request: NextRequest) {
  try {
    const token = getSessionTokenFromRequest(request);

    if (!token) {
      return NextResponse.json({ success: false, message: "No autenticado" }, { status: 401 });
    }

    const user = await authService.verifyToken(token);
    if (!user.isAdmin()) {
      return NextResponse.json({ success: false, message: "No autorizado" }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const modality = parseModality(searchParams);
    if (!modality) return invalidModalityResponse();
    const interests = await adminService.listFlagInterests({
      interestType: searchParams.get("interestType") || undefined,
      modality,
    });

    return NextResponse.json({ success: true, data: interests });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al obtener inscripciones";
    return apiErrorResponse({ request, error, message, status: 500, route: "/api/admin/flag-interests" });
  }
}

export const GET = withErrorLog(handleGET);
