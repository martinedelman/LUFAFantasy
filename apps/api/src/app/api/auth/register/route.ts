import { serviceContainer } from "@/bootstrap/serviceContainer";
import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit, rateLimitResponse } from "@/lib/rateLimit";
import { apiErrorResponse } from "@/lib/apiError";
import { safeTrack } from "@/lib/serverAnalytics";
import { setSessionCookie } from "@/lib/auth";
import { toUserResponseDto } from "@/app/DTOs";
import type { UserRegistrationRequestDto } from "@/app/DTOs";
import { withErrorLog } from "@/lib/errorLog";

const authService = serviceContainer.authService;

// POST /api/auth/register - Registrar nuevo usuario
async function handlePOST(request: NextRequest) {
  const rateLimit = await checkRateLimit(request, {
    key: "auth:register",
    limit: 4,
    windowMs: 60 * 1000,
  });

  if (!rateLimit.allowed) {
    return rateLimitResponse(rateLimit.resetAt);
  }

  try {
    const { name, email, password } = (await request.json()) as UserRegistrationRequestDto;

    // Validaciones básicas
    if (!name || !email || !password) {
      return NextResponse.json(
        {
          success: false,
          message: "Todos los campos son requeridos",
        },
        { status: 400 },
      );
    }

    if (password.length < 6) {
      return NextResponse.json(
        {
          success: false,
          message: "La contraseña debe tener al menos 6 caracteres",
        },
        { status: 400 },
      );
    }

    // Crear usuario a través del servicio (siempre como 'user'). La cuenta
    // queda activa sin verificar el email y la sesión se inicia al registrarse.
    const { user, token } = await authService.register({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      password,
      role: "user",
    });

    await safeTrack("Registration completed", {
      userRole: user.role,
    });

    const response = NextResponse.json(
      {
        success: true,
        message: "Cuenta creada correctamente",
        data: toUserResponseDto(user),
      },
      { status: 201 },
    );
    setSessionCookie(response, token);
    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error desconocido";
    const status = message.includes("ya está registrado") ? 400 : 500;

    return apiErrorResponse({
      request,
      error,
      message,
      status,
      route: "/api/auth/register",
    });
  }
}

export const POST = withErrorLog(handlePOST);
