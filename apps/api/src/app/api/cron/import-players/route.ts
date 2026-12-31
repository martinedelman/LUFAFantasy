import { serviceContainer } from "@/bootstrap/serviceContainer";
import { NextRequest, NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { withErrorLog } from "@/lib/errorLog";

const playerImportService = serviceContainer.playerImportService;

async function handleGET(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  if (!authHeader) {
    return NextResponse.json(
      {
        success: false,
        message: "No autorizado",
      },
      { status: 401 },
    );
  }

  if (!process.env.CRON_SECRET) {
    return NextResponse.json(
      {
        success: false,
        message: "Falta configurar la autenticación de procesos programados",
      },
      { status: 500 },
    );
  }

  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json(
      {
        success: false,
        message: "No autorizado",
      },
      { status: 401 },
    );
  }

  try {
    const { searchParams } = new URL(request.url);
    const dryRun = searchParams.get("dryRun") === "true";
    const result = await playerImportService.importFromGoogleSheet({ dryRun });

    return NextResponse.json({
      success: true,
      data: result,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al importar jugadores";
    return apiErrorResponse({
      request,
      error,
      message,
      status: 500,
      route: "/api/cron/import-players",
    });
  }
}

export const GET = withErrorLog(handleGET);
