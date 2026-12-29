import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ token: vi.fn(), verifyAdmin: vi.fn(), createDivision: vi.fn() }));

vi.mock("@/lib/auth", () => ({ getSessionTokenFromRequest: mocks.token }));
vi.mock("@/bootstrap/serviceContainer", () => ({
  serviceContainer: {
    authService: { verifyAdmin: mocks.verifyAdmin },
    divisionService: { createDivision: mocks.createDivision },
  },
}));
vi.mock("@/app/DTOs", () => ({ toDivisionResponseDto: (division: unknown) => division }));

import { POST } from "./route";

describe("POST /api/divisions", () => {
  beforeEach(() => vi.resetAllMocks());

  it("reserva el alta a administradores", async () => {
    const create = () => POST(new NextRequest("http://localhost/api/divisions", {
      method: "POST",
      body: JSON.stringify({ name: "Serie A", category: "mixto" }),
    }));

    expect((await create()).status).toBe(401);
    mocks.token.mockReturnValue("token");
    mocks.verifyAdmin.mockResolvedValue(false);
    expect((await create()).status).toBe(403);
    expect(mocks.createDivision).not.toHaveBeenCalled();

    mocks.verifyAdmin.mockResolvedValue(true);
    mocks.createDivision.mockResolvedValue({ name: "Serie A" });
    expect((await create()).status).toBe(201);
  });
});
