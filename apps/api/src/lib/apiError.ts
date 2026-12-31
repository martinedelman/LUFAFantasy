import { NextRequest, NextResponse } from "next/server";

interface ApiErrorResponseOptions {
  request: NextRequest;
  error: unknown;
  message: string;
  status: number;
  route: string;
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

/** El detalle interno de lo que falló. La línea `[HTTP_xxx]` la agrega `withErrorLog`. */
export function logApiError({ request, error, message, status, route }: ApiErrorResponseOptions) {
  if (status < 400) return;
  const log = status >= 500 ? console.error : console.warn;
  log(`[API_ERROR_${status}] ${request.method} ${route} - ${getErrorMessage(error)}`, {
    message,
    requestId: request.headers.get("x-vercel-id") || request.headers.get("x-request-id"),
    userAgent: request.headers.get("user-agent"),
  });
  // El objeto completo trae stack, código de Prisma y causa.
  if (error instanceof Error) log(error);
}

/** Muestra los mensajes de negocio; los errores de base de datos quedan sólo en el log. */
export function userMessage(error: unknown, fallback: string) {
  if (!(error instanceof Error) || /^(Prisma|Mongo|CastError|ValidationError)/.test(error.name)) return fallback;
  return error.message;
}

export function apiErrorResponse(options: ApiErrorResponseOptions) {
  logApiError(options);

  return NextResponse.json({ success: false, message: options.message }, { status: options.status });
}
