import { NextRequest, NextResponse } from "next/server";
import type { CreateDigitalCredentialRequestDto } from "@lufa/contracts";
import { credentialTransaction, issueCredential, normalizeCredentialEmail, upsertMember } from "@lufa/database/repositories/digitalCredentials";
import { credentialRoles } from "@lufa/database/repositories/digitalCredentialEvaluation";
import {
  activeCredentialWhere, actorOf, adminCredentialError, CredentialError, forbidden, listRecentCredentials, rejectExistingCredential, requireAdmin,
} from "@/lib/adminDigitalCredential";
import { serializeCredentialById } from "@/lib/digitalCredential";
import { apiErrorResponse } from "@/lib/apiError";
import { withErrorLog } from "@/lib/errorLog";

async function handleGET(request: NextRequest) {
  try {
    if (!await requireAdmin(request)) return NextResponse.json({ success: false, message: "No autorizado" }, { status: 403 });
    const search = new URL(request.url).searchParams.get("search")?.trim() || "";
    return NextResponse.json({ success: true, data: await listRecentCredentials(search) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiErrorResponse({ request, error, message: "No pudimos obtener las credenciales.", status: 500, route: "/api/admin/digital-credentials" }); }
}

/** Emisión heredada con todos los datos explícitos. El panel usa issue-player / issue-official. */
async function handlePOST(request: NextRequest) {
  try {
    const actor = await requireAdmin(request);
    if (!actor) return forbidden();
    const body = await request.json().catch(() => null) as CreateDigitalCredentialRequestDto | null;
    if (!body || !body.userId || !body.displayName?.trim() || !body.roleLabel?.trim() || !body.organizationName?.trim() || !/^[A-Z]{2}$/.test(body.nationalityCode || "") || !Number.isInteger(body.season)) {
      return NextResponse.json({ success: false, message: "Completá todos los datos obligatorios de la credencial." }, { status: 400 });
    }
    const dateOfBirth = new Date(body.dateOfBirth);
    if (Number.isNaN(dateOfBirth.getTime()) || (body.subjectType !== "player" && body.subjectType !== "official") || (body.subjectType === "player" ? !body.playerId || body.judgeId : !body.judgeId || body.playerId)) {
      return NextResponse.json({ success: false, message: "La identidad vinculada no es válida." }, { status: 400 });
    }
    const roles = credentialRoles({ roleLabel: body.roleLabel, subjectType: body.subjectType });
    const credential = await credentialTransaction(async (tx) => {
      const [user, subject] = await Promise.all([
        tx.user.findUnique({ where: { id: body.userId } }),
        body.subjectType === "player" ? tx.player.findUnique({ where: { id: body.playerId } }) : tx.judge.findUnique({ where: { id: body.judgeId } }),
      ]);
      if (!user || !subject) throw new CredentialError("La cuenta o la ficha seleccionada no existen.", 400);
      rejectExistingCredential(await tx.digitalCredential.findMany({
        where: activeCredentialWhere([{ userId: user.id, playerId: body.playerId, judgeId: body.judgeId, email: normalizeCredentialEmail(user.email) }]),
        select: { id: true },
      }));
      const member = await upsertMember(tx, {
        userId: user.id, playerId: body.playerId || null, judgeId: body.judgeId || null, displayName: body.displayName.trim(),
        dateOfBirth, nationalityCode: body.nationalityCode, profilePicture: body.profilePicture || null,
      });
      rejectExistingCredential(await tx.digitalCredential.findMany({ where: activeCredentialWhere([{ memberId: member.id }]), select: { id: true } }));
      return issueCredential(tx, actorOf(actor), body.season, {
        memberId: member.id, userId: user.id, playerId: body.playerId || null, judgeId: body.judgeId || null,
        subjectType: body.subjectType, displayName: body.displayName.trim(), profilePicture: body.profilePicture || null,
        roles, organizationName: body.organizationName.trim(), nationalityCode: body.nationalityCode, dateOfBirth,
      });
    });
    return NextResponse.json({ success: true, data: await serializeCredentialById(credential.id) }, { status: 201 });
  } catch (error) {
    return adminCredentialError(request, error, "No pudimos emitir la credencial.");
  }
}

export const GET = withErrorLog(handleGET);
export const POST = withErrorLog(handlePOST);
