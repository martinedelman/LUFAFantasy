import { describe, expect, it } from "vitest";
import { Prisma } from "../generated/prisma/client";
import { isRetryableCredentialConflict } from "./digitalCredentials";

function prismaError(code: string, meta?: Record<string, unknown>) {
  return new Prisma.PrismaClientKnownRequestError("error", { code, clientVersion: "test", meta });
}

function rawQueryFailure(originalCode: string) {
  return prismaError("P2010", { driverAdapterError: { cause: { originalCode } } });
}

/** Así llega un conflicto detectado en el COMMIT: el error del adapter sin envolver. */
function commitFailure(cause: Record<string, unknown>) {
  return Object.assign(new Error("TransactionWriteConflict"), { name: "DriverAdapterError", cause });
}

describe("isRetryableCredentialConflict", () => {
  it("retries unique and write conflicts", () => {
    expect(isRetryableCredentialConflict(prismaError("P2002"))).toBe(true);
    expect(isRetryableCredentialConflict(prismaError("P2034"))).toBe(true);
  });

  it("retries serialization failures and deadlocks raised by raw queries", () => {
    expect(isRetryableCredentialConflict(rawQueryFailure("40001"))).toBe(true);
    expect(isRetryableCredentialConflict(rawQueryFailure("40P01"))).toBe(true);
  });

  it("retries conflicts raised at commit as bare driver adapter errors", () => {
    expect(isRetryableCredentialConflict(commitFailure({ originalCode: "40001", kind: "TransactionWriteConflict" }))).toBe(true);
    expect(isRetryableCredentialConflict(commitFailure({ originalCode: "40P01", kind: "postgres" }))).toBe(true);
  });

  it("does not retry other failures", () => {
    expect(isRetryableCredentialConflict(rawQueryFailure("42P01"))).toBe(false);
    expect(isRetryableCredentialConflict(commitFailure({ originalCode: "42P01", kind: "TableDoesNotExist" }))).toBe(false);
    expect(isRetryableCredentialConflict(prismaError("P2010"))).toBe(false);
    expect(isRetryableCredentialConflict(prismaError("P2025"))).toBe(false);
    expect(isRetryableCredentialConflict(new Error("boom"))).toBe(false);
  });
});
