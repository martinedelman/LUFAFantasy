import { serviceContainer } from "@/bootstrap/serviceContainer";
import { commerceErrorResponse, noStoreJson, requireCommerceActor } from "@/lib/commerce";
import { NextRequest } from "next/server";
import { withErrorLog } from "@/lib/errorLog";

async function handleGET(request: NextRequest) {
  try {
    return noStoreJson(await serviceContainer.commerceService.listTournamentOptions(await requireCommerceActor(request)));
  } catch (error) {
    return commerceErrorResponse(request, error, "/api/commerce/seller/tournaments");
  }
}

export const GET = withErrorLog(handleGET);
