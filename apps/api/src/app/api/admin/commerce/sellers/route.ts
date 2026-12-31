import type { CreateCommerceSellerDto } from "@lufa/contracts";
import { serviceContainer } from "@/bootstrap/serviceContainer";
import { commerceErrorResponse, noStoreJson, requireCommerceActor } from "@/lib/commerce";
import { NextRequest } from "next/server";
import { withErrorLog } from "@/lib/errorLog";
async function handleGET(request: NextRequest) { try { return noStoreJson(await serviceContainer.commerceService.listCommerceSellers(await requireCommerceActor(request))); } catch (error) { return commerceErrorResponse(request, error, "/api/admin/commerce/sellers"); } }
async function handlePOST(request: NextRequest) { try { return noStoreJson(await serviceContainer.commerceService.createSeller(await requireCommerceActor(request), await request.json() as CreateCommerceSellerDto), 201); } catch (error) { return commerceErrorResponse(request, error, "/api/admin/commerce/sellers"); } }

export const GET = withErrorLog(handleGET);
export const POST = withErrorLog(handlePOST);
