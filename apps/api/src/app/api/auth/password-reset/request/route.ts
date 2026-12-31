import { serviceContainer } from "@/bootstrap/serviceContainer";
import { NextRequest, NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/apiError";
import { checkRateLimit, rateLimitResponse } from "@/lib/rateLimit";
import { withErrorLog } from "@/lib/errorLog";

const authService = serviceContainer.authService;

async function handlePOST(request: NextRequest) {
  const rateLimit = await checkRateLimit(request, {
    key: "auth:password-reset:request",
    limit: 3,
    windowMs: 60 * 1000,
  });

  if (!rateLimit.allowed) {
    return rateLimitResponse(rateLimit.resetAt);
  }

  try {
    // Pocos pedidos por día desde una misma IP: limita los rebotes con cuentas de emails inventados.
    const daily = await checkRateLimit(request, { key: "auth:password-reset:day", limit: 10, windowMs: 24 * 60 * 60 * 1000 });
    if (!daily.allowed) return rateLimitResponse(daily.resetAt);
    const body = (await request.json()) as { email?: string };
    const email = body.email?.trim().toLowerCase();

    if (!email) {
      return NextResponse.json(
        {
          success: false,
          message: "Email requerido",
        },
        { status: 400 },
      );
    }

    // Tope por cuenta: cada código nuevo trae intentos nuevos.
    const perAccount = await checkRateLimit(request, { key: "auth:password-reset:account", limit: 5, windowMs: 60 * 60 * 1000 }, email);
    if (!perAccount.allowed) return rateLimitResponse(perAccount.resetAt);

    await authService.requestPasswordReset(email);

    return NextResponse.json({
      success: true,
      message: "Si existe una cuenta con ese email, enviamos un código de recuperación.",
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error al solicitar recuperación";
    return apiErrorResponse({ request, error, message, status: 500, route: "/api/auth/password-reset/request" });
  }
}

export const POST = withErrorLog(handlePOST);
