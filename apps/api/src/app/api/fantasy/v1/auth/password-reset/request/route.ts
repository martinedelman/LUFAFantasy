import { NextRequest, NextResponse } from "next/server";
import { serviceContainer } from "@/bootstrap/serviceContainer";
import { checkRateLimit, rateLimitResponse } from "@/lib/rateLimit";
import { fantasyApiErrorResponse } from "@/lib/fantasyApiError";
import { withErrorLog } from "@/lib/errorLog";

async function handlePOST(request: NextRequest) {
  const rate = await checkRateLimit(request, { key: "fantasy:password-reset", limit: 4, windowMs: 60_000 });
  if (!rate.allowed) return rateLimitResponse(rate.resetAt);
  try {
    // Pocos pedidos por día desde una misma IP: limita los rebotes con cuentas de emails inventados.
    const daily = await checkRateLimit(request, { key: "fantasy:password-reset:day", limit: 10, windowMs: 24 * 60 * 60 * 1000 });
    if (!daily.allowed) return rateLimitResponse(daily.resetAt);
    const body = await request.json();
    const email = String(body.email || "");
    // Tope por cuenta: cada código nuevo trae intentos nuevos.
    const perAccount = await checkRateLimit(request, { key: "fantasy:password-reset:account", limit: 5, windowMs: 60 * 60_000 }, email);
    if (!perAccount.allowed) return rateLimitResponse(perAccount.resetAt);
    await serviceContainer.fantasyIdentityService.requestPasswordReset(email);
    return NextResponse.json({ success: true, message: "Si el email existe, vas a recibir un código." });
  } catch (error) {
    return fantasyApiErrorResponse({ request, error, route: "/api/fantasy/v1/auth/password-reset/request" });
  }
}

export const POST = withErrorLog(handlePOST);
