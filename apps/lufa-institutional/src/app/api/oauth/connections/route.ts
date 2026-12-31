import { NextRequest } from "next/server";
import { proxyOAuth } from "@/lib/oauth-proxy";

export async function GET(request: NextRequest) {
  return proxyOAuth(request, "connections", { forwardSession: true });
}
