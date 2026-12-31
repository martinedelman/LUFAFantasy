import { serviceContainer } from "@/bootstrap/serviceContainer";
import { NextRequest, NextResponse } from "next/server";
import { setSessionCookie } from "@/lib/auth";
import { checkRateLimit, rateLimitResponse } from "@/lib/rateLimit";
import { apiErrorResponse } from "@/lib/apiError";
import { safeTrack } from "@/lib/serverAnalytics";
import { toUserResponseDto } from "@/app/DTOs";
import type { LoginRequestDto } from "@/app/DTOs";
import { withErrorLog } from "@/lib/errorLog";

const authService = serviceContainer.authService;

async function handlePOST(request: NextRequest) {
  const rateLimit = await checkRateLimit(request, {
    key: "auth:login",
    limit: 4,
    windowMs: 60 * 1000,
  });

  if (!rateLimit.allowed) {
    return rateLimitResponse(rateLimit.resetAt);
  }

  try {
    const { email, password } = (await request.json()) as LoginRequestDto;

    if (!email || !password) {
      return NextResponse.json(
        {
          success: false,
          message: "Email y contraseña son requeridos",
        },
        { status: 400 },
      );
    }

    const { user, token } = await authService.login(email, password);

    const response = NextResponse.json({
      success: true,
      message: "Sesión iniciada correctamente",
      data: toUserResponseDto(user),
    });

    setSessionCookie(response, token);
    if (user.role === "user") {
      await safeTrack("Login completed", {
        userRole: user.role,
      });
    }
    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error desconocido";
    const status =
      message.includes("Credenciales") || message.includes("inactivo") || message.includes("pendiente")
        ? 401
        : 500;

    return apiErrorResponse({
      request,
      error,
      message,
      status,
      route: "/api/auth/login",
    });
  }
}

export const POST = withErrorLog(handlePOST);
