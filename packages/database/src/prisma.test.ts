import { describe, expect, it } from "vitest";
import { Prisma } from "./generated/prisma/client";
import { isRetryableTransactionConflict } from "./prisma";

function prismaError(code: string, meta?: Record<string, unknown>) {
  return new Prisma.PrismaClientKnownRequestError("error", { code, clientVersion: "test", meta });
}

function rawQueryFailure(cause: Record<string, unknown>) {
  return prismaError("P2010", { driverAdapterError: { cause } });
}

/** Así llega un conflicto detectado en el COMMIT: el error del adapter sin envolver. */
function commitFailure(cause: Record<string, unknown>) {
  return Object.assign(new Error("TransactionWriteConflict"), { name: "DriverAdapterError", cause });
}

describe("isRetryableTransactionConflict", () => {
  it("retries write conflicts reported by Prisma", () => {
    expect(isRetryableTransactionConflict(prismaError("P2034"))).toBe(true);
  });

  it("retries Postgres errors that expose the SQLSTATE as code", () => {
    expect(isRetryableTransactionConflict(Object.assign(new Error("conflict"), { code: "40001" }))).toBe(true);
    expect(isRetryableTransactionConflict(Object.assign(new Error("deadlock"), { code: "40P01" }))).toBe(true);
  });

  it("retries serialization failures and deadlocks raised by raw queries", () => {
    expect(isRetryableTransactionConflict(rawQueryFailure({ originalCode: "40001", kind: "TransactionWriteConflict" }))).toBe(true);
    expect(isRetryableTransactionConflict(rawQueryFailure({ originalCode: "40P01", kind: "postgres" }))).toBe(true);
  });

  it("retries conflicts raised at commit as bare driver adapter errors", () => {
    expect(isRetryableTransactionConflict(commitFailure({ originalCode: "40001", kind: "TransactionWriteConflict" }))).toBe(true);
    expect(isRetryableTransactionConflict(commitFailure({ originalCode: "40P01", kind: "postgres" }))).toBe(true);
  });

  it("does not retry unique violations", () => {
    expect(isRetryableTransactionConflict(prismaError("P2002"))).toBe(false);
    expect(isRetryableTransactionConflict(rawQueryFailure({ originalCode: "23505", kind: "UniqueConstraintViolation" }))).toBe(false);
  });

  it("does not retry other failures", () => {
    expect(isRetryableTransactionConflict(rawQueryFailure({ originalCode: "42P01", kind: "TableDoesNotExist" }))).toBe(false);
    expect(isRetryableTransactionConflict(commitFailure({ originalCode: "42P01", kind: "TableDoesNotExist" }))).toBe(false);
    expect(isRetryableTransactionConflict(prismaError("P2010"))).toBe(false);
    expect(isRetryableTransactionConflict(new Error("boom"))).toBe(false);
    expect(isRetryableTransactionConflict(undefined)).toBe(false);
  });
});
