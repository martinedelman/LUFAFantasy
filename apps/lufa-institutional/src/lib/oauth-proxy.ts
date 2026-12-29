import { NextRequest, NextResponse } from "next/server";
import { getInstitutionalApiUrl, requestSessionHeader } from "@/lib/institutional-auth";

/** Reenvía un pedido OAuth a la API sin interpretarlo: el formato de cada respuesta lo define ella. */
export async function proxyOAuth(request: NextRequest, path: string, options: { forwardSession?: boolean } = {}) {
  const contentType = request.headers.get("content-type");
  const origin = request.headers.get("origin");
  try {
    const upstream = await fetch(`${getInstitutionalApiUrl()}/api/oauth/${path}${request.nextUrl.search}`, {
      method: request.method,
      cache: "no-store",
      headers: {
        Accept: "application/json",
        ...(contentType ? { "Content-Type": contentType } : {}),
        // La API sólo acepta decisiones tomadas desde esta página.
        ...(origin ? { Origin: origin } : {}),
        ...(options.forwardSession ? requestSessionHeader(request) : {}),
      },
      ...(request.method === "POST" ? { body: await request.text() } : {}),
    });
    return new NextResponse(await upstream.text(), {
      status: upstream.status,
      headers: {
        "Content-Type": upstream.headers.get("content-type") || "application/json",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return NextResponse.json(
      { success: false, message: "El servicio no está disponible ahora. Probá más tarde.", error: "temporarily_unavailable" },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
