import { serviceContainer } from "@/bootstrap/serviceContainer";
import { commerceErrorResponse, noStoreJson, requireCommerceActor } from "@/lib/commerce";
import { NextRequest } from "next/server";
import { withErrorLog } from "@/lib/errorLog";
async function handleGET(request: NextRequest) { try { return noStoreJson(await serviceContainer.commerceService.listActorSellers(await requireCommerceActor(request))); } catch (error) { return commerceErrorResponse(request, error, "/api/commerce/seller/profile"); } }

export const GET = withErrorLog(handleGET);
