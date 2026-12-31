import { describe, expect, it, vi } from "vitest";
import { Game } from "../entities/Game";
import type { GameFormatInfo, TournamentStructure } from "../entities/GroupsPlayoffsFormat";
import { GameScore, QuarterScore } from "../entities/valueObjects/Score";
import { Venue } from "../entities/valueObjects/Venue";
import type { IGameRepository, ITeamRepository, ITournamentFormatRepository, TournamentFormatRecord } from "../ports";
import { GameService } from "./GameService";
import type { StandingService } from "./StandingService";
import { TournamentBracketService } from "./TournamentBracketService";

const structure: TournamentStructure = {
  fields: ["Cancha 1", "Cancha 2"],
  timezone: "America/Montevideo",
  matchDurationMinutes: 60,
  groups: [{ code: "A", name: "Grupo A" }],
  breaks: [],
  tiebreakers: ["wins", "head_to_head_if_two_tied", "point_differential", "fewest_points_against", "manual_draw"],
  allowGroupTies: true,
  manualGroupOrder: {},
};

const record: TournamentFormatRecord = {
  tournamentId: "t1",
  name: "Torneo",
  format: "groups_playoffs",
  status: "active",
  modality: "flag",
  structure,
  teams: [
    { teamId: "a", name: "A", groupCode: "A", isGuest: false },
    { teamId: "b", name: "B", groupCode: "A", isGuest: false },
  ],
};

function makeGame(
  id: string,
  format: Partial<GameFormatInfo>,
  options: { status?: Game["status"]; home?: string | null; away?: string | null; score?: [number, number] } = {},
) {
  const [home, away] = options.score || [0, 0];
  return new Game(
    "t1",
    "d1",
    new Venue("Cancha 1", ""),
    new Date("2026-12-05T16:00:00.000Z"),
    options.status || "scheduled",
    format.stage === "group" ? "regular" : "final",
    options.home === undefined ? "a" : options.home,
    options.away === undefined ? "b" : options.away,
    [],
    new GameScore(new QuarterScore(home, 0, 0, 0, 0), new QuarterScore(away, 0, 0, 0, 0)),
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    id,
    undefined,
    undefined,
    {
      code: id,
      stage: "group",
      groupCode: "A",
      countsForStandings: true,
      exclusiveSlot: false,
      assignmentLocked: false,
      ...format,
    },
  );
}

function setup(games: Game[]) {
  const gameRepo = {
    findById: vi.fn(async (id: string) => games.find((game) => game.id === id) || null),
    findByTournament: vi.fn(async () => games),
    updateScore: vi.fn(async () => games[0]),
    updateStatus: vi.fn(async () => games[0]),
  } as unknown as IGameRepository;
  const formatRepo = {
    findByTournament: vi.fn(async () => record),
    saveStructure: vi.fn(),
    setGameTeams: vi.fn(),
  } as unknown as ITournamentFormatRepository;
  const standingService = { recalculateForTeam: vi.fn() } as unknown as StandingService;
  return { service: new TournamentBracketService(gameRepo, formatRepo, standingService), gameRepo, formatRepo, standingService };
}

describe("TournamentBracketService", () => {
  it("records a final score and recalculates the group", async () => {
    const group = makeGame("G1", { stage: "group" });
    const { service, gameRepo, standingService } = setup([group]);
    await service.recordResult("G1", { homeScore: 21, awayScore: 14, status: "completed" });
    expect(gameRepo.updateScore).toHaveBeenCalledWith("G1", expect.any(GameScore));
    expect(gameRepo.updateStatus).toHaveBeenCalledWith("G1", "completed");
    expect(standingService.recalculateForTeam).toHaveBeenCalledTimes(2);
  });

  it("rejects a tied final", async () => {
    const final = makeGame("FINAL", { stage: "final", groupCode: null, countsForStandings: false });
    const { service, gameRepo } = setup([final]);
    await expect(service.recordResult("FINAL", { homeScore: 7, awayScore: 7, status: "completed" })).rejects.toThrow(
      /empate/,
    );
    expect(gameRepo.updateScore).not.toHaveBeenCalled();
  });

  it("refuses to overwrite a score built from live events", async () => {
    const group = makeGame("G1", { stage: "group" }, { status: "in_progress", score: [7, 0] });
    Object.assign(group, { events: [{ type: "touchdown" }] });
    const { service } = setup([group]);
    await expect(service.recordResult("G1", { homeScore: 14, awayScore: 0, status: "completed" })).rejects.toThrow(
      /en vivo/,
    );
  });

  it("validates a manual draw order", async () => {
    const { service, formatRepo } = setup([makeGame("G1", { stage: "group" })]);
    await expect(service.setManualGroupOrder("t1", "A", ["a"])).rejects.toThrow(/todos los equipos/);
    await service.setManualGroupOrder("t1", "A", ["b", "a"]);
    expect(formatRepo.saveStructure).toHaveBeenCalledWith(
      "t1",
      expect.objectContaining({ manualGroupOrder: { A: ["b", "a"] } }),
    );
  });

  it("forces a matchup and locks it", async () => {
    const quarter = makeGame("CF1", { stage: "quarterfinal", groupCode: null, countsForStandings: false }, {
      home: null,
      away: null,
    });
    const { service, formatRepo } = setup([quarter]);
    await service.forceAssignment("CF1", "b", "a");
    expect(formatRepo.setGameTeams).toHaveBeenCalledWith("CF1", "b", "a", true);
  });
});

describe("GameService with format hooks", () => {
  it("does not complete a tied playoff game from the live screen", async () => {
    const final = makeGame("FINAL", { stage: "final", groupCode: null, countsForStandings: false }, {
      status: "in_progress",
      score: [7, 7],
    });
    const { service: bracket } = setup([final]);
    const gameRepo = {
      findById: vi.fn(async () => final),
      updateStatus: vi.fn(),
    } as unknown as IGameRepository;
    const gameService = new GameService(
      gameRepo,
      {} as ITeamRepository,
      { recalculateForTeam: vi.fn() } as unknown as StandingService,
      bracket,
    );
    await expect(gameService.completeGame("FINAL")).rejects.toThrow(/empate/);
    expect(gameRepo.updateStatus).not.toHaveBeenCalled();
  });
});
