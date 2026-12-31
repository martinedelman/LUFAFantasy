import { NextRequest, NextResponse } from "next/server";
import { serviceContainer } from "@/bootstrap/serviceContainer";
import { fantasyApiErrorResponse } from "@/lib/fantasyApiError";
import { checkRateLimit, rateLimitResponse } from "@/lib/rateLimit";
import { withErrorLog } from "@/lib/errorLog";

async function handlePOST(request: NextRequest) {
  const rate = await checkRateLimit(request, { key: "fantasy:password-reset:confirm", limit: 5, windowMs: 60_000 });
  if (!rate.allowed) return rateLimitResponse(rate.resetAt);
  try {
    const body = await request.json();
    await serviceContainer.fantasyIdentityService.resetPassword({
      email: String(body.email || ""),
      code: String(body.code || ""),
      password: String(body.password || ""),
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    return fantasyApiErrorResponse({
      request,
      error,
      route: "/api/fantasy/v1/auth/password-reset/confirm",
      knownMessages: ["Código inválido o vencido", "La contraseña debe"],
    });
  }
}

export const POST = withErrorLog(handlePOST);
