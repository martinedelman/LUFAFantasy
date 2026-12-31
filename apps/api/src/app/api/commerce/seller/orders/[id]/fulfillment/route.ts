import type { CommerceFulfillmentStatus } from "@lufa/contracts";
import { serviceContainer } from "@/bootstrap/serviceContainer";
import { commerceErrorResponse, noStoreJson, requireCommerceActor } from "@/lib/commerce";
import { NextRequest } from "next/server";
import { withErrorLog } from "@/lib/errorLog";
async function handlePATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) { try { const body = await request.json() as { status?: CommerceFulfillmentStatus }; return noStoreJson(await serviceContainer.commerceService.updateFulfillment(await requireCommerceActor(request), (await params).id, body.status as CommerceFulfillmentStatus)); } catch (error) { return commerceErrorResponse(request, error, "/api/commerce/seller/orders/[id]/fulfillment"); } }

export const PATCH = withErrorLog(handlePATCH);
