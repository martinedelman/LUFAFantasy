import { NextRequest } from "next/server";
import { proxyOAuth } from "@/lib/oauth-proxy";

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return proxyOAuth(request, `connections/${encodeURIComponent(id)}`, { forwardSession: true });
}
