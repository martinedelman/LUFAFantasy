import { NextRequest, NextResponse } from "next/server";
import { serviceContainer } from "@/bootstrap/serviceContainer";
import { checkRateLimit, rateLimitResponse } from "@/lib/rateLimit";
import { fantasyApiErrorResponse } from "@/lib/fantasyApiError";
import { withErrorLog } from "@/lib/errorLog";

async function handlePOST(request: NextRequest) {
  const rate = await checkRateLimit(request, { key: "fantasy:register", limit: 5, windowMs: 60_000 });
  if (!rate.allowed) return rateLimitResponse(rate.resetAt);
  const day = 24 * 60 * 60 * 1000;
  const perIp = await checkRateLimit(request, { key: "fantasy:register:day", limit: 10, windowMs: day });
  if (!perIp.allowed) return rateLimitResponse(perIp.resetAt);
  const total = await checkRateLimit(request, { key: "register:all", limit: 60, windowMs: day }, "all");
  if (!total.allowed) return rateLimitResponse(total.resetAt);
  try {
    const body = await request.json();
    const pending = await serviceContainer.fantasyIdentityService.requestRegistration({
      name: String(body.name || ""),
      email: String(body.email || ""),
      password: String(body.password || ""),
    });
    return NextResponse.json({ success: true, data: pending });
  } catch (error) {
    return fantasyApiErrorResponse({
      request,
      error,
      route: "/api/fantasy/v1/auth/register",
      knownMessages: ["Ingresá tu nombre", "Ingresá un email válido", "La contraseña debe", "El email ya está registrado"],
    });
  }
}

export const POST = withErrorLog(handlePOST);
