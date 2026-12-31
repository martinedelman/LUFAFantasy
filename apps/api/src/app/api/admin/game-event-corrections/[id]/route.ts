import { serviceContainer } from "@/bootstrap/serviceContainer";
import { NextRequest, NextResponse } from "next/server";
import { getSessionTokenFromRequest } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/apiError";
import { invalidateCacheByPrefix } from "@/lib/serverCache";
import { withErrorLog } from "@/lib/errorLog";

const authService = serviceContainer.authService;
const correctionService = serviceContainer.correctionService;
const adminService = serviceContainer.adminService;

async function handlePATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const token = getSessionTokenFromRequest(request);

    if (!token) {
      return NextResponse.json({ success: false, message: "No autenticado" }, { status: 401 });
    }

    const user = await authService.verifyToken(token).catch(() => null);
    if (!user?.isAdmin()) {
      return NextResponse.json({ success: false, message: "No autorizado" }, { status: 403 });
    }

    const body = (await request.json()) as { action?: "approve" | "reject"; note?: string };

    if (body.action === "approve") {
      await correctionService.approveCorrection(id, user);
      invalidateCacheByPrefix(["standings", "rankings", "dashboard"]);
      await adminService.recordAudit(user, {
        action: "live_correction.approved",
        entityType: "game_event_correction",
        entityId: id,
        summary: "Aprobó corrección Live",
      });

      return NextResponse.json({ success: true, message: "Corrección aprobada y aplicada" });
    }

    if (body.action === "reject") {
      await correctionService.rejectCorrection(id, user, body.note);
      await adminService.recordAudit(user, {
        action: "live_correction.rejected",
        entityType: "game_event_correction",
        entityId: id,
        summary: "Rechazó corrección Live",
        metadata: body.note ? { note: body.note } : undefined,
      });

      return NextResponse.json({ success: true, message: "Corrección rechazada" });
    }

    return NextResponse.json({ success: false, message: "Acción inválida" }, { status: 400 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al procesar la corrección";
    const status = message.includes("no encontrada") ? 404 : 400;
    return apiErrorResponse({ request, error, message, status, route: "/api/admin/game-event-corrections/[id]" });
  }
}

export const PATCH = withErrorLog(handlePATCH);
