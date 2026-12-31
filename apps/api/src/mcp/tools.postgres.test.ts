import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { disconnectPrisma, getPrismaClient } from "@lufa/database/prisma";
import { serviceContainer } from "@/bootstrap/serviceContainer";
import { createMcpTools } from "./tools";

const prefix = "mcp-test";
const PRIVATE = "PRIVADO";
const ids = { division: `${prefix}-division`, tournament: `${prefix}-torneo`, home: `${prefix}-local`, away: `${prefix}-visitante` };
const tools = createMcpTools(serviceContainer);
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- se valida con expect.
const run = (name: string, input: object): Promise<any> => tools.find((tool) => tool.name === name)!.run(input);

async function removeFixtures() {
  const db = getPrismaClient();
  await db.game.deleteMany({ where: { tournamentId: ids.tournament } });
  await db.standing.deleteMany({ where: { tournamentId: ids.tournament } });
  await db.tournament.deleteMany({ where: { id: ids.tournament } });
  await db.player.deleteMany({ where: { id: { startsWith: prefix } } });
  await db.team.deleteMany({ where: { id: { startsWith: prefix } } });
  await db.division.deleteMany({ where: { id: ids.division } });
}

describe.skipIf(process.env.LUFA_REAL_ID_POSTGRES_TEST !== "1")("herramientas del MCP con PostgreSQL", () => {
  beforeAll(async () => {
    await removeFixtures();
    const db = getPrismaClient();
    const contact = { email: `${PRIVATE}@equipo.test`, phone: PRIVATE };
    const coach = { name: PRIVATE, email: `${PRIVATE}@coach.test`, phone: PRIVATE };
    const registrationDate = new Date("2026-01-01");
    await db.division.create({ data: { id: ids.division, name: "División MCP", category: "mixto" } });
    await db.team.createMany({ data: [
      { id: ids.home, name: "MCP Local", divisionId: ids.division, colors: {}, contact, coach, coaches: [coach], registrationDate },
      { id: ids.away, name: "MCP Visitante", divisionId: ids.division, colors: {}, contact, coach, coaches: [coach], registrationDate },
    ] });
    const player = {
      lastName: "Prueba", position: "WR", registrationDate, dateOfBirth: new Date("2011-03-04"), status: "injured",
      email: `${PRIVATE}@jugador.test`, phone: PRIVATE, height: 1234.5, weight: 5432.1, profilePicture: PRIVATE,
      experience: PRIVATE, emergencyContact: { name: PRIVATE, phone: PRIVATE },
    };
    await db.player.createMany({ data: [
      { ...player, id: `${prefix}-principal`, firstName: "Principal", teamId: ids.home },
      { ...player, id: `${prefix}-miembro`, firstName: "Miembro", teamId: ids.away },
    ] });
    await db.teamPlayer.create({ data: { teamId: ids.home, playerId: `${prefix}-miembro` } });
    await db.tournament.create({ data: {
      id: ids.tournament, name: "Torneo MCP", description: PRIVATE, season: "Prueba", year: 2026, status: "active",
      startDate: new Date("2026-01-01"), endDate: new Date("2026-02-01"),
      divisions: { create: { divisionId: ids.division } },
      teams: { create: [{ teamId: ids.home, ordinal: 0 }, { teamId: ids.away, ordinal: 1 }] },
    } });
    const quarter = (q1: number) => ({ q1, q2: 0, q3: 0, q4: 0, overtime: 0, total: q1 });
    await db.game.create({ data: {
      id: `${prefix}-partido`, tournamentId: ids.tournament, divisionId: ids.division, homeTeamId: ids.home, awayTeamId: ids.away,
      venue: { name: "Cancha MCP", address: PRIVATE }, scheduledDate: new Date("2026-01-10T15:00:00Z"), status: "completed",
      officials: [{ judgeId: PRIVATE, name: PRIVATE, role: "referee" }], notes: PRIVATE, statistics: {},
      score: { home: quarter(6), away: quarter(0) },
      presentPlayers: { create: [{ playerId: `${prefix}-principal`, side: "home" }, { playerId: `${prefix}-miembro`, side: "home" }] },
      events: { create: [
        { teamId: ids.home, playerId: `${prefix}-principal`, quarter: 1, sequence: 0, type: "touchdown", points: 6, description: PRIVATE,
          details: { qb: `${prefix}-miembro`, qbStatValue: 6, playType: "pass", description: PRIVATE } },
        { teamId: ids.home, playerId: `${prefix}-principal`, quarter: 1, sequence: 1, type: "injury", description: PRIVATE },
      ] },
    } });
  });

  afterAll(async () => {
    await removeFixtures();
    await disconnectPrisma();
  });

  it("ninguna herramienta devuelve datos confidenciales guardados en la base", async () => {
    const torneo = ids.tournament;
    const results = await Promise.all([
      run("listar_torneos", {}),
      run("ver_torneo", { torneo }),
      run("listar_partidos", { torneo }),
      run("listar_equipos", { division: ids.division }),
      run("ver_partido", { partido_id: `${prefix}-partido` }),
      run("tabla_posiciones", { torneo }),
      run("ver_equipo", { equipo: ids.home }),
      run("buscar_jugadores", { nombre: "principal prueba" }),
      run("consultar_estadisticas", { torneo, metrica: "jugadas", agrupar_por: "jugador" }),
    ]);
    expect(results).toHaveLength(tools.length);
    expect(results[7].jugadores).toHaveLength(1);
    expect(JSON.stringify(results)).not.toMatch(/PRIVADO|2011-03-04|1234\.5|5432\.1|injur|lesi[oó]n/i);
  });

  it("consultar la tabla no crea filas", async () => {
    const { tablas } = await run("tabla_posiciones", { torneo: ids.tournament });
    expect(tablas[0].filas).toHaveLength(2);
    expect(await getPrismaClient().standing.count({ where: { tournamentId: ids.tournament } })).toBe(0);
  });

  it("el plantel suma equipo principal y membresías", async () => {
    const { plantel } = await run("ver_equipo", { equipo: "mcp local" });
    expect(plantel.map((item: { id: string }) => item.id).sort()).toEqual([`${prefix}-miembro`, `${prefix}-principal`]);
  });

  it("acredita el touchdown a quien anota y a quien lanza", async () => {
    const query = { torneo: ids.tournament, metrica: "puntos", agrupar_por: "jugador" };
    expect((await run("consultar_estadisticas", query)).filas).toEqual([{ id: `${prefix}-principal`, nombre: "Principal Prueba", valor: 6 }]);
    expect((await run("consultar_estadisticas", { ...query, rol: "quarterback" })).filas).toMatchObject([{ id: `${prefix}-miembro`, valor: 6 }]);
  });
});
