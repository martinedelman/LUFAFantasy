import { NextResponse } from "next/server";
import { clearFantasySession } from "@/lib/fantasyAuth";
import { withErrorLog } from "@/lib/errorLog";

async function handlePOST() {
  const response = NextResponse.json({ success: true });
  clearFantasySession(response);
  return response;
}

export const POST = withErrorLog(handlePOST);
