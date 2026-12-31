import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_GROUP_TIEBREAKERS, type FormatTeam } from "@lufa/sports/entities/GroupsPlayoffsFormat";
import {
  assertResultAllowed,
  computeFinalPositions,
  computeGroupStandings,
  computeGuestRecord,
  resolveBracket,
  type FormatGameSnapshot,
} from "./groupsPlayoffs";
import { parseGroupsPlayoffsSeed, zonedTimeToUtc, type SeedSpec } from "./groupsPlayoffsSeed";

const spec = JSON.parse(
  readFileSync(new URL("../../../../scripts/data/flag-december-2026.json", import.meta.url), "utf8"),
) as SeedSpec;
const seed = parseGroupsPlayoffsSeed(spec);

// Team ids are the fixture codes (A1…X) to keep the tests readable.
const teams: FormatTeam[] = seed.teams.map((team) => ({
  teamId: team.code,
  name: team.name,
  code: team.code,
  groupCode: team.groupCode,
  isGuest: team.isGuest,
  fixedFinalPosition: team.fixedFinalPosition,
}));

function freshGames(): FormatGameSnapshot[] {
  return seed.games.map((game) => ({
    id: game.code,
    code: game.code,
    stage: game.stage,
    groupCode: game.groupCode,
    countsForStandings: game.countsForStandings,
    scheduledDate: game.scheduledDate,
    fieldNumber: game.fieldNumber,
    homeTeamId: game.homeCode,
    awayTeamId: game.awayCode,
    homeScore: 0,
    awayScore: 0,
    status: "scheduled",
    homeSource: game.homeSource,
    awaySource: game.awaySource,
    decidesPlaces: game.decidesPlaces,
    assignmentLocked: false,
    label: game.label,
  }));
}

const rules = { tiebreakers: DEFAULT_GROUP_TIEBREAKERS, pointDiffCapPerGame: null, manualGroupOrder: {} };

function play(games: FormatGameSnapshot[], code: string, homeScore: number, awayScore: number) {
  const game = games.find((item) => item.code === code)!;
  game.homeScore = homeScore;
  game.awayScore = awayScore;
  game.status = "completed";
}

/** Applies resolveBracket changes like the service does. */
function applyResolution(games: FormatGameSnapshot[], manual = {}) {
  const standings = ["A", "B"].map((group) =>
    computeGroupStandings(group, teams, games, { ...rules, manualGroupOrder: manual }),
  );
  const resolution = resolveBracket(games, standings);
  for (const change of resolution.changes) {
    const game = games.find((item) => item.id === change.gameId)!;
    game.homeTeamId = change.homeTeamId;
    game.awayTeamId = change.awayTeamId;
  }
  return { standings, resolution };
}

/** Group results where the lower code always wins by `margin`: A1 > A2 > A3 > A4. */
function playGroupsInOrder(games: FormatGameSnapshot[]) {
  for (const game of games.filter((item) => item.stage === "group")) {
    const homeBetter = game.homeTeamId! < game.awayTeamId!;
    play(games, game.code, homeBetter ? 21 : 7, homeBetter ? 7 : 21);
  }
}

// Crear un formateador es caro y la prueba exhaustiva los usa cientos de miles de veces.
const hourFormat = new Intl.DateTimeFormat("en-US", { timeZone: "America/Montevideo", hour: "2-digit", hourCycle: "h23" });
const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Montevideo" });
const localHour = (date: Date) => Number(hourFormat.format(date));
const localDay = (date: Date) => dayFormat.format(date);

describe("seed spec (§9)", () => {
  it("has 18 group-stage games: 12 internal and 6 for Charruas", () => {
    const groupStage = seed.games.filter((game) => game.stage === "group" || game.stage === "guest");
    const internal = groupStage.filter((game) => game.stage === "group");
    const guest = groupStage.filter((game) => game.stage === "guest");
    expect(groupStage).toHaveLength(18);
    expect(internal).toHaveLength(12);
    expect(internal.every((game) => game.countsForStandings)).toBe(true);
    expect(guest).toHaveLength(6);
    expect(guest.every((game) => !game.countsForStandings && game.homeCode === "X")).toBe(true);
  });

  it("plays every in-group pair exactly once", () => {
    for (const group of ["A", "B"]) {
      const pairs = seed.games
        .filter((game) => game.stage === "group" && game.groupCode === group)
        .map((game) => [game.homeCode, game.awayCode].sort().join("-"));
      expect(new Set(pairs).size).toBe(6);
      expect(pairs).toHaveLength(6);
    }
  });

  it("gives Charruas 3 games against each group and none on 13/12", () => {
    const guest = seed.games.filter((game) => game.stage === "guest");
    expect(guest.filter((game) => game.awayCode!.startsWith("A"))).toHaveLength(3);
    expect(guest.filter((game) => game.awayCode!.startsWith("B"))).toHaveLength(3);
    expect(guest.some((game) => game.date === "2026-12-13")).toBe(false);
    expect(guest.some((game) => ["A1", "B1"].includes(game.awayCode!))).toBe(false);
  });

  it("has 12 playoff games", () => {
    const stages = seed.games.filter((game) => game.date === "2026-12-13").map((game) => game.stage);
    expect(stages).toHaveLength(12);
    expect(stages.filter((stage) => stage === "quarterfinal")).toHaveLength(4);
    expect(stages.filter((stage) => stage === "semifinal_gold")).toHaveLength(2);
    expect(stages.filter((stage) => stage === "semifinal_silver")).toHaveLength(2);
  });

  it("stores Montevideo times as UTC-3", () => {
    expect(zonedTimeToUtc("2026-12-05", "13:00", "America/Montevideo").toISOString()).toBe("2026-12-05T16:00:00.000Z");
    expect(seed.games.find((game) => game.code === "FINAL")!.scheduledDate.toISOString()).toBe(
      "2026-12-13T20:00:00.000Z",
    );
  });

  it("never gives a team more than 3 games a day or back-to-back hours in the group stage", () => {
    const byTeamDay = new Map<string, number[]>();
    for (const game of seed.games.filter((item) => item.homeCode && item.awayCode)) {
      for (const team of [game.homeCode!, game.awayCode!]) {
        const key = `${team}|${game.date}`;
        byTeamDay.set(key, [...(byTeamDay.get(key) || []), Number(game.time.slice(0, 2))]);
      }
    }
    for (const [key, hours] of byTeamDay) {
      expect(hours.length, key).toBeLessThanOrEqual(3);
      const sorted = [...hours].sort((a, b) => a - b);
      sorted.slice(1).forEach((hour, index) => expect(hour - sorted[index], key).toBeGreaterThan(1));
    }
  });

  it("keeps the playoff day rules for every possible result", () => {
    const base = freshGames();
    playGroupsInOrder(base);
    applyResolution(base);
    const playoffCodes = ["CF1", "CF2", "CF3", "CF4", "SO1", "SP1", "SO2", "SP2", "P7", "P5", "P3", "FINAL"];

    for (let mask = 0; mask < 1 << playoffCodes.length; mask += 1) {
      const games = base.map((game) => ({ ...game }));
      playoffCodes.forEach((code, bit) => {
        applyResolution(games);
        const homeWins = (mask >> bit) & 1;
        play(games, code, homeWins ? 14 : 7, homeWins ? 7 : 14);
      });
      const hoursByTeam = new Map<string, number[]>();
      for (const game of games.filter((item) => localDay(item.scheduledDate) === "2026-12-13")) {
        expect(game.homeTeamId && game.awayTeamId, game.code).toBeTruthy();
        for (const team of [game.homeTeamId!, game.awayTeamId!]) {
          hoursByTeam.set(team, [...(hoursByTeam.get(team) || []), localHour(game.scheduledDate)]);
        }
      }
      expect(hoursByTeam.size).toBe(8);
      for (const [team, hours] of hoursByTeam) {
        expect(hours.length, team).toBe(3);
        const sorted = [...hours].sort((a, b) => a - b);
        sorted.slice(1).forEach((hour, index) => expect(hour - sorted[index], team).toBeGreaterThan(1));
      }
      const positions = computeFinalPositions(games, teams);
      expect(positions.map((item) => item.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
      expect(new Set(positions.map((item) => item.teamId)).size).toBe(9);
    }
  });
});

describe("computeGroupStandings", () => {
  it("orders by wins and ignores Charruas games", () => {
    const games = freshGames();
    playGroupsInOrder(games);
    play(games, "G02", 40, 0); // Charruas beats Sisnajo: must not count
    const table = computeGroupStandings("A", teams, games, rules);
    expect(table.rows.map((row) => row.teamId)).toEqual(["A1", "A2", "A3", "A4"]);
    expect(table.rows[1]).toMatchObject({ played: 3, wins: 2, losses: 1, pointsFor: 49, pointsAgainst: 35 });
    expect(table.complete).toBe(true);
    expect(table.resolved).toBe(true);
  });

  it("counts a tie as half a win", () => {
    const games = freshGames();
    play(games, "G01", 14, 14); // A3 - A4
    play(games, "G05", 7, 21); // A1 loses to A3
    const table = computeGroupStandings("A", teams, games, rules);
    const a3 = table.rows.find((row) => row.teamId === "A3")!;
    expect(a3).toMatchObject({ wins: 1, ties: 1, winValue: 1.5 });
    expect(table.rows[0].teamId).toBe("A3");
    expect(table.complete).toBe(false);
  });

  it("uses head-to-head only when exactly two teams are tied", () => {
    const games = freshGames();
    // A2 and A3 finish 2-1; A2 beat A3 head to head but has the worse differential.
    play(games, "G01", 30, 0); // A3 beats A4
    play(games, "G05", 0, 30); // A3 beats A1
    play(games, "G06", 7, 0); // A2 beats A4
    play(games, "G09", 7, 6); // A2 beats A3
    play(games, "G11", 14, 0); // A1 beats A4
    play(games, "G16", 14, 7); // A1 beats A2
    // A1: 2-1, A2: 2-1, A3: 2-1 → three-way tie: head-to-head is skipped, differential decides.
    const table = computeGroupStandings("A", teams, games, rules);
    expect(table.rows.map((row) => row.teamId)).toEqual(["A3", "A2", "A1", "A4"]);

    const twoWay = freshGames();
    play(twoWay, "G01", 30, 0); // A3 beats A4
    play(twoWay, "G05", 0, 30); // A3 beats A1
    play(twoWay, "G06", 7, 0); // A2 beats A4
    play(twoWay, "G09", 7, 6); // A2 beats A3
    play(twoWay, "G11", 0, 14); // A4 beats A1
    play(twoWay, "G16", 0, 14); // A2 beats A1 → A2 3-0, A3 2-1, A4 1-2, A1 0-3
    const t = computeGroupStandings("A", teams, twoWay, rules);
    expect(t.rows.map((row) => row.teamId)).toEqual(["A2", "A3", "A4", "A1"]);
  });

  it("breaks two-way ties head to head even when the differential says otherwise", () => {
    const games = freshGames();
    play(games, "G01", 7, 0); // A3 > A4
    play(games, "G05", 7, 0); // A1 > A3
    play(games, "G06", 7, 0); // A2 > A4
    play(games, "G09", 0, 7); // A3 > A2
    play(games, "G11", 0, 7); // A4 > A1
    play(games, "G16", 0, 7); // A2 > A1
    // Records: A1 1-2, A2 2-1, A3 2-1, A4 1-2. A2/A3 two-way tie → A3 beat A2 head to head.
    const table = computeGroupStandings("A", teams, games, rules);
    expect(table.rows.slice(0, 2).map((row) => row.teamId)).toEqual(["A3", "A2"]);
    // A1/A4: A4 beat A1 head to head.
    expect(table.rows.slice(2).map((row) => row.teamId)).toEqual(["A4", "A1"]);
    expect(table.resolved).toBe(true);
  });

  it("needs a manual draw when every criterion is equal, and applies it", () => {
    const games = freshGames();
    // Cycle A1 > A2 > A3 > A1 by 7, and all three beat A4 by 7: three-way tie with equal DIF and PC.
    play(games, "G16", 7, 0); // A1 > A2
    play(games, "G09", 7, 0); // A2 > A3
    play(games, "G05", 0, 7); // A3 > A1
    play(games, "G11", 7, 0); // A1 > A4
    play(games, "G06", 7, 0); // A2 > A4
    play(games, "G01", 7, 0); // A3 > A4
    const tied = computeGroupStandings("A", teams, games, rules);
    expect(tied.complete).toBe(true);
    expect(tied.resolved).toBe(false);
    expect(tied.rows.filter((row) => row.needsDraw).map((row) => row.teamId).sort()).toEqual(["A1", "A2", "A3"]);

    const drawn = computeGroupStandings("A", teams, games, { ...rules, manualGroupOrder: { A: ["A2", "A3", "A1", "A4"] } });
    expect(drawn.resolved).toBe(true);
    expect(drawn.rows.map((row) => row.teamId)).toEqual(["A2", "A3", "A1", "A4"]);
    expect(drawn.rows[0].decidedByDraw).toBe(true);
  });

  it("uses fewest points against when wins and differential are equal", () => {
    const games = freshGames();
    play(games, "G01", 28, 21); // A3 > A4 by 7, A3 PC 21
    play(games, "G05", 0, 0); // A1 - A3 tie
    play(games, "G06", 14, 7); // A2 > A4 by 7, A2 PC 7
    play(games, "G09", 0, 0); // A2 - A3 tie
    play(games, "G11", 0, 0); // A1 - A4 tie
    play(games, "G16", 0, 0); // A1 - A2 tie
    // A2 and A3: 1 win 2 ties, DIF +7 each; A2 allowed fewer points.
    const table = computeGroupStandings("A", teams, games, rules);
    expect(table.rows.slice(0, 2).map((row) => row.teamId)).toEqual(["A2", "A3"]);
  });

  it("caps the differential a single game adds when configured", () => {
    const games = freshGames();
    play(games, "G01", 50, 0);
    const table = computeGroupStandings("A", teams, games, { ...rules, pointDiffCapPerGame: 21 });
    expect(table.rows.find((row) => row.teamId === "A3")!.pointDifferential).toBe(21);
  });
});

describe("resolveBracket", () => {
  it("leaves placeholders until a group is complete", () => {
    const games = freshGames();
    play(games, "G01", 14, 7);
    const { resolution } = applyResolution(games);
    expect(resolution.changes).toEqual([]);
  });

  it("fills the quarterfinals from both tables and propagates winners and losers", () => {
    const games = freshGames();
    playGroupsInOrder(games);
    applyResolution(games);
    const byCode = (code: string) => games.find((game) => game.code === code)!;
    expect([byCode("CF1").homeTeamId, byCode("CF1").awayTeamId]).toEqual(["A1", "B4"]);
    expect([byCode("CF2").homeTeamId, byCode("CF2").awayTeamId]).toEqual(["B2", "A3"]);
    expect([byCode("CF3").homeTeamId, byCode("CF3").awayTeamId]).toEqual(["B1", "A4"]);
    expect([byCode("CF4").homeTeamId, byCode("CF4").awayTeamId]).toEqual(["A2", "B3"]);
    expect(byCode("SO1").homeTeamId).toBeNull();

    play(games, "CF1", 14, 7); // A1 wins
    play(games, "CF2", 7, 14); // A3 wins
    applyResolution(games);
    expect([byCode("SO1").homeTeamId, byCode("SO1").awayTeamId]).toEqual(["A1", "A3"]);
    expect([byCode("SP1").homeTeamId, byCode("SP1").awayTeamId]).toEqual(["B4", "B2"]);
  });

  it("clears downstream scheduled games when a result is edited, but never touches started games", () => {
    const games = freshGames();
    playGroupsInOrder(games);
    applyResolution(games);
    play(games, "CF1", 14, 7);
    play(games, "CF2", 7, 14);
    applyResolution(games);
    const so1 = games.find((game) => game.code === "SO1")!;
    expect(so1.homeTeamId).toBe("A1");

    // CF1 result is reverted: SO1 home goes back to the placeholder.
    const cf1 = games.find((game) => game.code === "CF1")!;
    cf1.status = "scheduled";
    applyResolution(games);
    expect(so1.homeTeamId).toBeNull();
    expect(so1.awayTeamId).toBe("A3");

    // Once SO1 starts, a conflicting change only warns.
    play(games, "CF1", 14, 7);
    applyResolution(games);
    so1.status = "in_progress";
    play(games, "CF1", 7, 14); // now B4 wins CF1
    const { resolution } = applyResolution(games);
    expect(so1.homeTeamId).toBe("A1");
    expect(resolution.warnings[0]).toContain("Semi Oro 1");
  });

  it("leaves admin-forced matchups alone", () => {
    const games = freshGames();
    playGroupsInOrder(games);
    const cf1 = games.find((game) => game.code === "CF1")!;
    cf1.homeTeamId = "A2";
    cf1.awayTeamId = "B4";
    cf1.assignmentLocked = true;
    applyResolution(games);
    expect(cf1.homeTeamId).toBe("A2");
  });
});

describe("results", () => {
  it("rejects ties in playoffs but allows them in groups", () => {
    expect(() => assertResultAllowed("final", 7, 7, "completed", true)).toThrow(/empate/);
    expect(() => assertResultAllowed("group", 7, 7, "completed", true)).not.toThrow();
    expect(() => assertResultAllowed("group", 7, 7, "completed", false)).toThrow();
    expect(() => assertResultAllowed("final", 7, 7, "in_progress", true)).not.toThrow();
  });

  it("keeps a separate record for the guest team", () => {
    const games = freshGames();
    play(games, "G02", 21, 14);
    play(games, "G08", 7, 14);
    expect(computeGuestRecord("X", games)).toMatchObject({ played: 2, wins: 1, losses: 1, pointsFor: 28 });
  });
});
