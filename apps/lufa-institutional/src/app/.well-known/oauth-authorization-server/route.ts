import { NextRequest } from "next/server";
import { proxyOAuth } from "@/lib/oauth-proxy";

/** Descubrimiento OAuth (RFC 8414): dónde iniciar sesión y canjear tokens para usar el MCP de LUFA. */
export async function GET(request: NextRequest) {
  return proxyOAuth(request, "metadata");
}
