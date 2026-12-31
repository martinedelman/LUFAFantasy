import { NextRequest, NextResponse } from "next/server";
import { serviceContainer } from "@/bootstrap/serviceContainer";
import { fantasyUserFromRequest } from "@/lib/fantasyAuth";
import { withErrorLog } from "@/lib/errorLog";

async function handleGET(request: NextRequest) {
  const user = await fantasyUserFromRequest(request);
  if (!user) return NextResponse.json({ success: false, message: "No autenticado" }, { status: 401 });
  const bootstrap = await serviceContainer.fantasyIdentityService.bootstrap(user.id);
  return NextResponse.json({ success: true, data: { user, ...bootstrap } });
}

export const GET = withErrorLog(handleGET);
