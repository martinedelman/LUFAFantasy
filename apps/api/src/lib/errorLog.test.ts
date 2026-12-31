import { afterEach, describe, expect, it, vi } from "vitest";
import { withErrorLog } from "./errorLog";

const request = new Request("http://localhost/api/x?token=secreto", { method: "POST" });

describe("withErrorLog", () => {
  afterEach(() => vi.restoreAllMocks());

  it("loguea un 4xx con ruta y motivo, sin query string, y no toca la respuesta", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const response = await withErrorLog(async (_request: Request) => Response.json({ message: "Faltan campos" }, { status: 400 }))(request);

    expect(warn.mock.calls[0]![0]).toBe("[HTTP_400] POST /api/x - Faltan campos");
    await expect(response.json()).resolves.toEqual({ message: "Faltan campos" });
  });

  it("loguea como error una excepción sin atrapar y la vuelve a lanzar", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const failure = new Error("se rompió");

    await expect(withErrorLog(async (_request: Request): Promise<Response> => { throw failure; })(request)).rejects.toBe(failure);

    expect(log.mock.calls[0]).toContain(failure);
  });

  it("no loguea las respuestas correctas", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    await withErrorLog(async (_request: Request) => Response.json({}))(request);

    expect(warn).not.toHaveBeenCalled();
  });
});
