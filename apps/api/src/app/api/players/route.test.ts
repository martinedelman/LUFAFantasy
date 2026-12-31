import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  token: vi.fn(),
  verifyToken: vi.fn(),
  verifyAdmin: vi.fn(),
  listPlayers: vi.fn(),
  getPlayerByEmail: vi.fn(),
  getPlayerById: vi.fn(),
  createPlayer: vi.fn(),
  updatePlayer: vi.fn(),
  deletePlayer: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getSessionTokenFromRequest: mocks.token }));
vi.mock("@/lib/serverAnalytics", () => ({ safeTrack: vi.fn() }));
vi.mock("@/lib/serverCache", () => ({ invalidateCacheByPrefix: vi.fn() }));
vi.mock("@/bootstrap/serviceContainer", () => ({
  serviceContainer: {
    authService: { verifyToken: mocks.verifyToken, verifyAdmin: mocks.verifyAdmin },
    playerService: {
      listPlayers: mocks.listPlayers,
      getPlayerByEmail: mocks.getPlayerByEmail,
      getPlayerById: mocks.getPlayerById,
      createPlayer: mocks.createPlayer,
      updatePlayer: mocks.updatePlayer,
      deletePlayer: mocks.deletePlayer,
      listModalityProfiles: vi.fn(async () => []),
      getHomeModality: vi.fn(async () => "flag"),
    },
  },
}));

import { GET, POST } from "./route";
import { DELETE, GET as GET_ONE, PUT } from "./[id]/route";

const PRIVATE_FIELDS = ["email", "phone", "dateOfBirth", "weight", "emergencyContact"];
const URL_BASE = "http://localhost/api/players";
const params = { params: Promise.resolve({ id: "p1" }) };

function player(overrides = {}) {
  return {
    id: "p1",
    firstName: "Ana",
    lastName: "Paz",
    email: "Ana@example.com",
    phone: "099",
    dateOfBirth: new Date("2000-01-02"),
    weight: 60,
    emergencyContact: { name: "Eva", phone: "098" },
    team: "t1",
    position: "QB",
    registrationDate: new Date("2025-01-01"),
    status: "active",
    ...overrides,
  };
}

function signIn(user: { email: string; role: string }) {
  mocks.token.mockReturnValue("token");
  mocks.verifyToken.mockResolvedValue(user);
  mocks.verifyAdmin.mockResolvedValue(user.role === "admin");
}

function expectPublic(data: object) {
  for (const field of PRIVATE_FIELDS) expect(data).not.toHaveProperty(field);
}

describe("acceso a jugadores", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.listPlayers.mockResolvedValue([player(), player({ id: "p2", email: "otra@example.com" })]);
    mocks.getPlayerById.mockResolvedValue(player());
    mocks.getPlayerByEmail.mockResolvedValue(player());
    mocks.updatePlayer.mockResolvedValue(player());
  });

  it("no expone datos personales a visitantes", async () => {
    const list = await GET(new NextRequest(`${URL_BASE}?all=true`));
    const { data } = await list.json();
    expect(data).toHaveLength(2);
    data.forEach(expectPublic);
    expect(data[0]).toMatchObject({ firstName: "Ana", age: expect.any(Number) });
    expect(list.headers.get("cache-control")).toBe("private, no-store");

    expectPublic((await (await GET_ONE(new NextRequest(`${URL_BASE}/p1`), params)).json()).data);
  });

  it("trata una sesión inválida como visitante", async () => {
    mocks.token.mockReturnValue("vencido");
    mocks.verifyToken.mockRejectedValue(new Error("Token inválido o expirado"));
    const response = await GET(new NextRequest(URL_BASE));
    expect(response.status).toBe(200);
    (await response.json()).data.forEach(expectPublic);
  });

  it("muestra a cada jugador sólo sus propios datos", async () => {
    signIn({ email: " ana@EXAMPLE.com", role: "user" });
    const { data } = await (await GET(new NextRequest(URL_BASE))).json();
    expect(data[0]).toMatchObject({ email: "Ana@example.com", phone: "099" });
    expectPublic(data[1]);
  });

  it("no confunde emails vacíos", async () => {
    signIn({ email: "", role: "user" });
    mocks.getPlayerById.mockResolvedValue(player({ email: undefined }));
    expectPublic((await (await GET_ONE(new NextRequest(`${URL_BASE}/p1`), params)).json()).data);
  });

  it("muestra todo a un administrador", async () => {
    signIn({ email: "admin@example.com", role: "admin" });
    const { data } = await (await GET(new NextRequest(URL_BASE))).json();
    data.forEach((item: object) => PRIVATE_FIELDS.forEach((field) => expect(item).toHaveProperty(field)));
  });

  it("no inventa la edad si la fecha es desconocida", async () => {
    mocks.getPlayerById.mockResolvedValue(player({ dateOfBirth: new Date("1900-01-01") }));
    expect((await (await GET_ONE(new NextRequest(`${URL_BASE}/p1`), params)).json()).data.age).toBeNull();
  });

  it("limita la búsqueda por email al propio usuario", async () => {
    const request = () => new NextRequest(`${URL_BASE}?email=ana%40example.com`);
    expect((await GET(request())).status).toBe(401);
    signIn({ email: "otra@example.com", role: "user" });
    expect((await GET(request())).status).toBe(403);
    expect(mocks.getPlayerByEmail).not.toHaveBeenCalled();
    signIn({ email: "ana@example.com", role: "user" });
    expect((await GET(request())).status).toBe(200);
  });

  it("no devuelve datos personales al juez que cambia una camiseta", async () => {
    signIn({ email: "juez@example.com", role: "juez" });
    const response = await PUT(
      new NextRequest(`${URL_BASE}/p1`, { method: "PUT", body: JSON.stringify({ jerseyNumber: 7 }) }),
      params,
    );
    expect(response.status).toBe(200);
    expectPublic((await response.json()).data);
  });

  it("reserva el alta y la baja a administradores", async () => {
    const create = () => POST(new NextRequest(URL_BASE, {
      method: "POST",
      body: JSON.stringify({ firstName: "Ana", lastName: "Paz", dateOfBirth: "2000-01-02", team: "t1", position: "QB" }),
    }));
    const remove = () => DELETE(new NextRequest(`${URL_BASE}/p1`, { method: "DELETE" }), params);

    expect((await create()).status).toBe(401);
    expect((await remove()).status).toBe(401);
    signIn({ email: "ana@example.com", role: "user" });
    expect((await create()).status).toBe(403);
    expect((await remove()).status).toBe(403);
    expect(mocks.createPlayer).not.toHaveBeenCalled();
    expect(mocks.deletePlayer).not.toHaveBeenCalled();

    signIn({ email: "admin@example.com", role: "admin" });
    mocks.createPlayer.mockResolvedValue(player());
    expect((await create()).status).toBe(201);
    expect((await remove()).status).toBe(200);
  });
});
