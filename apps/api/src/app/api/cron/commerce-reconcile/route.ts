import { serviceContainer } from "@/bootstrap/serviceContainer";
import { commerceErrorResponse, noStoreJson } from "@/lib/commerce";
import { NextRequest, NextResponse } from "next/server";
import { withErrorLog } from "@/lib/errorLog";

async function handleGET(request: NextRequest) {
  if (!process.env.CRON_SECRET || request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) return NextResponse.json({ success: false, message: "No autorizado" }, { status: 401 });
  try { return noStoreJson(await serviceContainer.commerceService.reconcilePending()); }
  catch (error) { return commerceErrorResponse(request, error, "/api/cron/commerce-reconcile"); }
}

export const GET = withErrorLog(handleGET);
