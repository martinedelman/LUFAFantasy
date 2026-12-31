import { serviceContainer } from "@/bootstrap/serviceContainer";
import { NextRequest, NextResponse } from "next/server";
import { checkRateLimit, rateLimitResponse } from "@/lib/rateLimit";
import { apiErrorResponse } from "@/lib/apiError";
import { safeTrack } from "@/lib/serverAnalytics";
import { toRegisteredUserResponseDto } from "@/app/DTOs";
import type { UserRegistrationRequestDto } from "@/app/DTOs";
import { withErrorLog } from "@/lib/errorLog";
import { registrationReturnTo, registrationVerificationUrl } from "@/lib/authReturnTo";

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
    const { name, email, password, returnTo } = (await request.json()) as UserRegistrationRequestDto & { returnTo?: unknown };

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

    const returnDestination = registrationReturnTo(returnTo);

    const day = 24 * 60 * 60 * 1000;
    const perIp = await checkRateLimit(request, { key: "auth:register:day", limit: 10, windowMs: day });
    if (!perIp.allowed) return rateLimitResponse(perIp.resetAt);
    const total = await checkRateLimit(request, { key: "register:all", limit: 60, windowMs: day }, "all");
    if (!total.allowed) return rateLimitResponse(total.resetAt);

    // Crear usuario a través del servicio (siempre como 'user'). Los clientes
    // legacy no envían returnTo y conservan el link de verificación de Flag.
    const user = await authService.register({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      password,
      role: "user",
      verificationUrlFactory: returnDestination
        ? (token) => registrationVerificationUrl(token, returnDestination)
        : undefined,
    });

    await safeTrack("Registration requested", {
      userRole: user.role,
    });

    return NextResponse.json(
      {
        success: true,
        message: "Te enviamos un link y un código para verificar tu cuenta",
        data: toRegisteredUserResponseDto(user),
      },
      { status: 201 },
    );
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
