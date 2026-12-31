import { NextRequest, NextResponse } from "next/server";
import { serviceContainer } from "@/bootstrap/serviceContainer";
import { setFantasySession } from "@/lib/fantasyAuth";
import { checkRateLimit, rateLimitResponse } from "@/lib/rateLimit";
import { fantasyApiErrorResponse } from "@/lib/fantasyApiError";
import { safeTrack } from "@/lib/serverAnalytics";
import { withErrorLog } from "@/lib/errorLog";

async function handlePOST(request: NextRequest) {
  const rate = await checkRateLimit(request, { key: "fantasy:register-verify", limit: 10, windowMs: 60_000 });
  if (!rate.allowed) return rateLimitResponse(rate.resetAt);
  try {
    const body = await request.json();
    const pendingToken = String(body.pendingToken || "");
    // Tope por alta pendiente: el código de 6 dígitos no se puede probar a fuerza bruta.
    const attempts = await checkRateLimit(request, { key: "fantasy:register-code", limit: 5, windowMs: 15 * 60_000 }, pendingToken);
    if (!attempts.allowed) return rateLimitResponse(attempts.resetAt);

    const result = await serviceContainer.fantasyIdentityService.confirmRegistration({
      pendingToken,
      code: String(body.code || ""),
    });
    const response = NextResponse.json({ success: true, data: result.user }, { status: 201 });
    setFantasySession(response, result.token);
    await safeTrack("Fantasy registration completed");
    return response;
  } catch (error) {
    return fantasyApiErrorResponse({
      request,
      error,
      route: "/api/fantasy/v1/auth/register/verify",
      knownMessages: ["Código inválido o vencido", "El email ya está registrado"],
    });
  }
}

export const POST = withErrorLog(handlePOST);
