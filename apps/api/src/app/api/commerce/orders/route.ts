import { serviceContainer } from "@/bootstrap/serviceContainer";
import { commerceErrorResponse, noStoreJson, requireCommerceActor } from "@/lib/commerce";
import { NextRequest } from "next/server";
import { withErrorLog } from "@/lib/errorLog";

async function handleGET(request: NextRequest) {
  try {
    const actor = await requireCommerceActor(request);
    return noStoreJson(await serviceContainer.commerceService.listBuyerOrders(actor.id));
  } catch (error) {
    return commerceErrorResponse(request, error, "/api/commerce/orders");
  }
}

export const GET = withErrorLog(handleGET);
