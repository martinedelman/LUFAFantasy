import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { disconnectPrisma, getPrismaClient } from "@lufa/database/prisma";
import { serviceContainer } from "@/bootstrap/serviceContainer";
import { PrismaGameRepository } from "./PrismaGameRepository";
import { PrismaTournamentRepository } from "./PrismaTournamentRepository";

const prefix = "gp-int";
const tournamentId = `${prefix}-tournament`;
const divisionId = `${prefix}-division`;
const team = (code: string) => `${prefix}-${code}`;
const codes = ["A1", "A2", "B1", "B2", "X"];

async function cleanup() {
  const db = getPrismaClient();
  await db.standing.deleteMany({ where: { tournamentId } });
  await db.game.deleteMany({ where: { tournamentId } });
  await db.tournamentTeam.deleteMany({ where: { tournamentId } });
  await db.tournamentDivision.deleteMany({ where: { tournamentId } });
  await db.tournament.deleteMany({ where: { id: tournamentId } });
  await db.team.deleteMany({ where: { id: { in: codes.map(team) } } });
  await db.division.deleteMany({ where: { id: divisionId } });
}

function gameRow(code: string, hour: number, extra: Record<string, unknown>) {
  return {
    id: `${prefix}-${code}`,
    tournamentId,
    divisionId,
    venue: { name: "Cancha 1", address: "Montevideo" },
    scheduledDate: new Date(Date.UTC(2026, 11, 5, hour)),
    status: "scheduled",
    officials: [],
    score: { home: { q1: 0, q2: 0, q3: 0, q4: 0, overtime: 0, total: 0 }, away: { q1: 0, q2: 0, q3: 0, q4: 0, overtime: 0, total: 0 } },
    statistics: { home: {}, away: {} },
    formatCode: code,
    fieldNumber: 1,
    ...extra,
  };
}

describe("groups_playoffs format on PostgreSQL", () => {
  const service = serviceContainer.tournamentBracketService;

  beforeAll(async () => {
    await cleanup();
    const db = getPrismaClient();
    await db.division.create({ data: { id: divisionId, name: "GP", category: "mixto", modality: "flag" } });
    for (const code of codes) {
      await db.team.create({
        data: { id: team(code), name: `Equipo ${code}`, colors: {}, contact: {}, divisionId, registrationDate: new Date() },
      });
    }
    await db.tournament.create({
      data: {
        id: tournamentId,
        name: "GP integración",
        season: "Diciembre",
        year: 2026,
        startDate: new Date("2026-12-05T12:00:00Z"),
        endDate: new Date("2026-12-13T21:00:00Z"),
        status: "active",
        format: "groups_playoffs",
        modality: "flag",
        structure: {
          fields: ["Cancha 1"],
          timezone: "America/Montevideo",
          matchDurationMinutes: 60,
          groups: [
            { code: "A", name: "Grupo A" },
            { code: "B", name: "Grupo B" },
          ],
          breaks: [],
          tiebreakers: ["wins", "head_to_head_if_two_tied", "point_differential", "fewest_points_against", "manual_draw"],
          allowGroupTies: true,
        },
        divisions: { create: [{ divisionId }] },
        teams: {
          create: codes.map((code, ordinal) => ({
            teamId: team(code),
            ordinal,
            code,
            groupCode: code === "X" ? null : code[0],
            isGuest: code === "X",
            fixedFinalPosition: code === "X" ? 5 : null,
          })),
        },
      },
    });
    await db.game.createMany({
      data: [
        gameRow("G1", 16, { stage: "group", groupCode: "A", homeTeamId: team("A1"), awayTeamId: team("A2") }),
        gameRow("G2", 17, { stage: "group", groupCode: "B", homeTeamId: team("B1"), awayTeamId: team("B2") }),
        gameRow("G3", 18, { stage: "guest", countsForStandings: false, homeTeamId: team("X"), awayTeamId: team("A1") }),
        gameRow("SF1", 19, {
          stage: "semifinal_gold",
          phase: "playoff",
          homeSource: { type: "group_position", group: "A", position: 1 },
          awaySource: { type: "group_position", group: "B", position: 2 },
          label: "Semi 1",
        }),
        gameRow("FINAL", 20, {
          stage: "final",
          phase: "final",
          homeSource: { type: "winner_of", code: "SF1" },
          awaySource: { type: "loser_of", code: "SF1" },
          decidesPlaces: [1, 2],
          exclusiveSlot: true,
          label: "Final",
        }),
      ],
    });
  });

  afterAll(async () => {
    await cleanup();
    await disconnectPrisma();
  });

  it("maps format columns and keeps them when a game is edited", async () => {
    const games = new PrismaGameRepository();
    const final = await games.findById(`${prefix}-FINAL`);
    expect(final?.format).toMatchObject({
      code: "FINAL",
      stage: "final",
      homeSource: { type: "winner_of", code: "SF1" },
      decidesPlaces: [1, 2],
      exclusiveSlot: true,
    });
    await serviceContainer.gameService.updateGame(`${prefix}-G1`, { week: 1 });
    expect((await games.findById(`${prefix}-G1`))?.format).toMatchObject({ code: "G1", stage: "group", groupCode: "A" });
  });

  it("fills playoff games from results and ignores guest games in the tables", async () => {
    await service.recordResult(`${prefix}-G3`, { homeScore: 40, awayScore: 0, status: "completed" });
    await service.recordResult(`${prefix}-G1`, { homeScore: 21, awayScore: 14, status: "completed" });
    let view = await service.getView(tournamentId);
    expect(view.groups[0].rows.map((row) => row.teamId)).toEqual([team("A1"), team("A2")]);
    expect(view.groups[0].rows[0]).toMatchObject({ wins: 1, losses: 0, pointsAgainst: 14 });
    // Group A is complete (one game), group B not yet.
    const early = view.games.find((game) => game.code === "SF1")!;
    expect([early.homeTeamId, early.awayTeamId]).toEqual([team("A1"), null]);

    await service.recordResult(`${prefix}-G2`, { homeScore: 7, awayScore: 14, status: "completed" });
    view = await service.getView(tournamentId);
    const semi = view.games.find((game) => game.code === "SF1")!;
    expect([semi.homeTeamId, semi.awayTeamId]).toEqual([team("A1"), team("B1")]);

    await expect(service.recordResult(semi.id, { homeScore: 7, awayScore: 7, status: "completed" })).rejects.toThrow(/empate/);
    await service.recordResult(semi.id, { homeScore: 7, awayScore: 20, status: "completed" });
    view = await service.getView(tournamentId);
    const final = view.games.find((game) => game.code === "FINAL")!;
    expect([final.homeTeamId, final.awayTeamId]).toEqual([team("B1"), team("A1")]);

    const standings = await getPrismaClient().standing.findMany({ where: { tournamentId, teamId: team("A1") } });
    expect(standings[0]).toMatchObject({ wins: 1, losses: 0 });
  });

  it("keeps group data when the tournament is edited", async () => {
    const tournaments = new PrismaTournamentRepository();
    const tournament = (await tournaments.findById(tournamentId))!;
    await tournaments.update(tournamentId, tournament);
    const membership = await getPrismaClient().tournamentTeam.findFirst({ where: { tournamentId, teamId: team("X") } });
    expect(membership).toMatchObject({ isGuest: true, fixedFinalPosition: 5, code: "X" });
  });
});
