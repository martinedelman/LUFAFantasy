import { describe, expect, it, vi } from "vitest";
import { Prisma } from "../../generated/prisma/client";
import { PrismaCommerceRepository } from "./PrismaCommerceRepository";

function prismaError(code: string, meta?: Record<string, unknown>) {
  return new Prisma.PrismaClientKnownRequestError("error", { code, clientVersion: "test", meta });
}

const conflictCause = { originalCode: "40001", kind: "TransactionWriteConflict" };
const commitConflict = () => Object.assign(new Error("TransactionWriteConflict"), { name: "DriverAdapterError", cause: conflictCause });
const rawQueryConflict = () => prismaError("P2010", { driverAdapterError: { cause: conflictCause } });

/** `cancelCreation` es el camino más corto por la unidad de trabajo: la orden no existe y no hay nada que liberar. */
function setup(failures: Error[]) {
  const tx = { commerceOrder: { findUnique: vi.fn().mockResolvedValue(null) } };
  const transaction = vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => {
    const result = await work(tx);
    const failure = failures.shift();
    if (failure) throw failure;
    return result;
  });
  const repository = new PrismaCommerceRepository({ $transaction: transaction } as never);
  return { transaction, run: () => repository.cancelCreation("order", "test") };
}

describe("PrismaCommerceRepository unit of work", () => {
  it.each([
    ["P2034", () => prismaError("P2034")],
    ["a bare driver adapter error at commit", commitConflict],
    ["a P2010 raised by a raw query", rawQueryConflict],
  ])("retries a conflict that arrives as %s", async (_form, conflict) => {
    const { transaction, run } = setup([conflict()]);
    await expect(run()).resolves.toBeUndefined();
    expect(transaction).toHaveBeenCalledTimes(2);
    expect(transaction).toHaveBeenLastCalledWith(expect.any(Function), expect.objectContaining({ isolationLevel: "Serializable" }));
  });

  it("gives up after three attempts and surfaces the conflict", async () => {
    const last = commitConflict();
    const { transaction, run } = setup([commitConflict(), rawQueryConflict(), last]);
    await expect(run()).rejects.toBe(last);
    expect(transaction).toHaveBeenCalledTimes(3);
  });

  it.each([
    ["unique violations", () => prismaError("P2002")],
    ["other failures", () => new Error("boom")],
  ])("does not retry %s", async (_kind, failure) => {
    const error = failure();
    const { transaction, run } = setup([error]);
    await expect(run()).rejects.toBe(error);
    expect(transaction).toHaveBeenCalledTimes(1);
  });
});
