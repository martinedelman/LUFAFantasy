import { NextRequest } from "next/server";
import { proxyOAuth } from "@/lib/oauth-proxy";

export async function POST(request: NextRequest) {
  return proxyOAuth(request, "revoke");
}
