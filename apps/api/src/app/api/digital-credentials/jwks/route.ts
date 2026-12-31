import { NextResponse } from "next/server";
import { credentialJwks } from "@/lib/digitalCredential";
import { withErrorLog } from "@/lib/errorLog";

/** Clave pública con la que federaciones y verificadores comprueban la firma de una Real ID sin conexión. */
async function handleGET() {
  return NextResponse.json(credentialJwks(), { headers: { "Cache-Control": "public, max-age=3600" } });
}

export const GET = withErrorLog(handleGET);
