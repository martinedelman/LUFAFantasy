import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { McpAccess } from "@lufa/identity-institutional";
import { disconnectPrisma, getPrismaClient } from "@lufa/database/prisma";
import { serviceContainer } from "@/bootstrap/serviceContainer";
import { createMcpEditTools } from "./editTools";

const prefix = "mcp-edit";
const ids = { user: `${prefix}-user`, division: `${prefix}-division`, tournament: `${prefix}-torneo`, a: `${prefix}-a`, b: `${prefix}-b`, c: `${prefix}-c`, game: `${prefix}-partido` };
const tools = createMcpEditTools(serviceContainer, () => {}, () => new Date("2026-06-01T12:00:00Z"));
const access: McpAccess = {
  connectionId: "c", userId: ids.user, userName: "Admin MCP", userEmail: `${prefix}@lufa.test`, role: "admin", clientId: "x",
  clientName: "Claude", scope: "lufa:read lufa:write", expiresAt: new Date(),
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- se valida con expect.
const run = (name: string, input: object): Promise<any> => tools.find((tool) => tool.name === name)!.run(input, access);
const db = () => getPrismaClient();
const total = (value: number) => ({ q1: value, q2: 0, q3: 0, q4: 0, overtime: 0, total: value });

async function removeFixtures() {
  await db().adminAuditLog.deleteMany({ where: { actorId: ids.user } });
  const own = { OR: [{ id: ids.tournament }, { name: { startsWith: "MCP Edición" } }] };
  await db().game.deleteMany({ where: { tournament: own } });
  await db().standing.deleteMany({ where: { tournament: own } });
  await db().tournament.deleteMany({ where: own });
  await db().player.deleteMany({ where: { id: { startsWith: prefix } } });
  await db().team.deleteMany({ where: { id: { startsWith: prefix } } });
  await db().division.deleteMany({ where: { id: ids.division } });
  await db().user.deleteMany({ where: { id: ids.user } });
}

describe.skipIf(process.env.LUFA_REAL_ID_POSTGRES_TEST !== "1")("edición del MCP con PostgreSQL", () => {
  beforeAll(async () => {
    await removeFixtures();
    const registrationDate = new Date("2026-01-01");
    const person = { email: "x@lufa.test", phone: "0" };
    await db().user.create({ data: { id: ids.user, email: access.userEmail, passwordHash: "hash", name: "Admin MCP", role: "admin" } });
    await db().division.create({ data: { id: ids.division, name: "División MCP edición", category: "mixto" } });
    await db().team.createMany({ data: [[ids.a, "MCP Alfa"], [ids.b, "MCP Beta"], [ids.c, "MCP Gama"]].map(([id, name]) => ({
      id, name, divisionId: ids.division, colors: {}, contact: person, coach: { name: "x", ...person }, coaches: [], registrationDate,
    })) });
    await db().player.createMany({ data: ["a", "b"].flatMap((side) => [0, 1, 2, 3].map((n) => ({
      id: `${prefix}-${side}-${n}`, firstName: "Jugador", lastName: `${side}${n}`, position: "WR", registrationDate,
      dateOfBirth: registrationDate, email: `${prefix}-${side}-${n}@lufa.test`, phone: "0", teamId: `${prefix}-${side}`,
      height: 170, weight: 70, emergencyContact: {},
    }))) });
    await db().tournament.create({ data: {
      id: ids.tournament, name: "MCP Edición Base", season: "Prueba", year: 2026, status: "active", playoffCriteria: "SEMIFINAL",
      startDate: new Date("2026-05-01"), endDate: new Date("2026-07-30"),
      divisions: { create: { divisionId: ids.division } },
      teams: { create: [ids.a, ids.b, ids.c].map((teamId, ordinal) => ({ teamId, ordinal })) },
    } });
  });
  beforeEach(async () => {
    await db().game.deleteMany({ where: { tournamentId: ids.tournament } });
    await db().standing.deleteMany({ where: { tournamentId: ids.tournament } });
    await db().game.create({ data: {
      id: ids.game, tournamentId: ids.tournament, divisionId: ids.division, homeTeamId: ids.a, awayTeamId: ids.b,
      venue: { name: "Cancha MCP edición", address: "Calle 1" }, scheduledDate: new Date("2026-06-20T15:00:00Z"),
      officials: [{ name: "Juez", role: "referee" }], notes: "nota", statistics: { marca: 1 }, score: { home: total(0), away: total(0) },
    } });
  });
  afterAll(async () => {
    await removeFixtures();
    await disconnectPrisma();
  });

  it("reprograma sin tocar jueces, notas, marcador ni estadísticas, y deja registro", async () => {
    const before = await db().game.findUniqueOrThrow({ where: { id: ids.game } });
    await run("editar_partido", { partido_id: ids.game, fecha: "2026-06-27", hora: "10:30", semana: 4, estado: "postergado" });
    const after = await db().game.findUniqueOrThrow({ where: { id: ids.game } });
    expect(after).toEqual({
      ...before, scheduledDate: new Date("2026-06-27T13:30:00Z"), week: 4, status: "postponed", updatedAt: after.updatedAt,
    });
    expect(await db().adminAuditLog.findFirst({ where: { entityId: ids.game }, orderBy: { createdAt: "desc" } })).toMatchObject({
      actorId: ids.user, action: "game.updated", metadata: { source: "mcp", client: "Claude" },
    });
  });

  it("la base rechaza el cambio si el partido empezó o tiene jugadas, aunque la lectura previa lo mostrara programado", async () => {
    const stale = await serviceContainer.gameService.getGameById(ids.game);
    vi.spyOn(serviceContainer.gameService, "getGameById").mockResolvedValue(stale);
    const attempt = () => run("editar_partido", { partido_id: ids.game, estado: "cancelado" });

    await db().game.update({ where: { id: ids.game }, data: { status: "in_progress", actualStartTime: new Date(), score: { home: total(6), away: total(0) } } });
    const live = await db().game.findUniqueOrThrow({ where: { id: ids.game } });
    await expect(attempt()).rejects.toThrow("ya empezó o terminó");
    expect(await db().game.findUniqueOrThrow({ where: { id: ids.game } })).toEqual(live);

    await db().game.update({ where: { id: ids.game }, data: { status: "scheduled", actualStartTime: null } });
    await db().gameEvent.create({ data: { gameId: ids.game, teamId: ids.a, quarter: 1, sequence: 0, type: "touchdown", points: 6 } });
    await expect(attempt()).rejects.toThrow("ya empezó o terminó");
    vi.restoreAllMocks();
  });

  it("si el Live Match arranca a la vez, gana uno solo: nunca queda cancelado un partido iniciado", async () => {
    const present = { home: [0, 1, 2, 3].map((n) => `${prefix}-a-${n}`), away: [0, 1, 2, 3].map((n) => `${prefix}-b-${n}`) };
    for (let round = 0; round < 15; round++) {
      await db().game.update({ where: { id: ids.game }, data: { status: "scheduled", actualStartTime: null } });
      const [start, cancel] = await Promise.allSettled([
        serviceContainer.gameService.startGame(ids.game, present),
        run("editar_partido", { partido_id: ids.game, estado: "cancelado" }),
      ]);
      const game = await db().game.findUniqueOrThrow({ where: { id: ids.game } });
      expect([start.status, cancel.status].sort()).toEqual(["fulfilled", "rejected"]);
      expect(game.status).toBe(start.status === "fulfilled" ? "in_progress" : "cancelled");
      expect(game.actualStartTime !== null).toBe(start.status === "fulfilled");
    }
  });

  it("crea una fecha completa y la tabla sigue en cero", async () => {
    const base = { sede: "cancha mcp edicion", semana: 2 };
    const { partidos } = await run("crear_partidos", { torneo: ids.tournament, partidos: [
      { ...base, fecha: "2026-07-04", hora: "10:00", local: "MCP Alfa", visitante: "MCP Gama" },
      { ...base, fecha: "2026-07-04", hora: "12:00", local: "MCP Beta", visitante: "MCP Gama" },
      { ...base, fecha: "2026-07-25", hora: "12:00", cruce: "final" },
    ] });
    expect(partidos).toHaveLength(3);
    const saved = await db().game.findMany({ where: { tournamentId: ids.tournament, week: 2 }, orderBy: { scheduledDate: "asc" } });
    expect(saved.map((item) => item.status)).toEqual(["scheduled", "scheduled", "scheduled"]);
    expect(saved[0].venue).toEqual({ name: "Cancha MCP edición", address: "Calle 1" });
    expect(saved[2]).toMatchObject({ phase: "final", playoffSlot: "final", homeTeamId: null });
    const table = await serviceContainer.standingService.readStandings(ids.tournament, ids.division);
    expect(table.every((row) => row.wins + row.losses + row.ties === 0)).toBe(true);
  });

  it("crea un torneo, le saca un equipo y éste desaparece de la tabla", async () => {
    const { torneo } = await run("crear_torneo", {
      nombre: "MCP Edición Nuevo", modalidad: "flag", temporada: "Prueba", fecha_inicio: "2026-08-01", fecha_fin: "2026-09-01",
      divisiones: [ids.division], equipos: [ids.a, ids.b, ids.c],
    });
    expect(await db().standing.count({ where: { tournamentId: torneo.id } })).toBe(3);
    const { cambios } = await run("editar_torneo", { torneo: torneo.id, quitar_equipos: ["MCP Gama"], estado: "activo" });
    expect(cambios).toEqual(["estado: proximo → activo", "equipos quitados: MCP Gama"]);
    const rows = await serviceContainer.standingService.readStandings(torneo.id, ids.division);
    expect(rows).toHaveLength(2);
    const saved = await db().tournament.findUniqueOrThrow({ where: { id: torneo.id }, include: { teams: true } });
    expect(saved.teams.map((item) => item.teamId).sort()).toEqual([ids.a, ids.b]);
    expect(saved).toMatchObject({ status: "active", rules: { quarters: 4 } });
    // Los equipos en sí no cambiaron.
    expect(await db().team.count({ where: { id: { startsWith: prefix } } })).toBe(3);
  });
});
