import { NextRequest, NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { invalidModalityResponse, parseModality } from "@/lib/modality";
import { getPublicSiteSettings } from "@/lib/siteSettings";
import { withErrorLog } from "@/lib/errorLog";

async function handleGET(request: NextRequest) {
  try {
    const modality = parseModality(request.nextUrl.searchParams);
    if (!modality) return invalidModalityResponse();

    const settings = await getPublicSiteSettings(modality);

    return NextResponse.json({
      success: true,
      data: settings,
    });
  } catch (error) {
    return apiErrorResponse({
      request,
      error,
      message: "Error al obtener configuración pública",
      status: 500,
      route: "/api/site-settings",
    });
  }
}

export const GET = withErrorLog(handleGET);
