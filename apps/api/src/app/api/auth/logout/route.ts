import { NextResponse } from "next/server";
import { clearSessionCookie } from "@/lib/auth";
import { withErrorLog } from "@/lib/errorLog";

async function handlePOST() {
  const response = NextResponse.json({
    success: true,
    message: "Sesión cerrada correctamente",
  });

  clearSessionCookie(response);
  return response;
}

export const POST = withErrorLog(handlePOST);
