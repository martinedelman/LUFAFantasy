import { describe, expect, it } from "vitest";
import type { BracketGame, BracketView } from "../tournaments/groupsPlayoffs/model";
import { toGroupStandingsTables } from "./groupStandings";

const game = (code: string, home: string, away: string, score: [number, number], extra: Partial<BracketGame> = {}): BracketGame => ({
  id: code,
  code,
  stage: "group",
  groupCode: "A",
  countsForStandings: true,
  fieldNumber: 1,
  scheduledDate: `2026-12-05T1${code.slice(-1)}:00:00.000Z`,
  status: "completed",
  label: null,
  homeTeamId: home,
  awayTeamId: away,
  homeScore: score[0],
  awayScore: score[1],
  homePlaceholder: "",
  awayPlaceholder: "",
  homeSource: null,
  awaySource: null,
  decidesPlaces: null,
  exclusiveSlot: false,
  assignmentLocked: false,
  hasLiveEvents: false,
  ...extra,
});

const view: BracketView = {
  tournament: { id: "t", name: "Torneo", status: "active", modality: "flag" },
  structure: {
    fields: ["Cancha 1"],
    timezone: "America/Montevideo",
    matchDurationMinutes: 60,
    groups: [
      { code: "A", name: "Grupo A" },
      { code: "B", name: "Grupo B" },
    ],
    breaks: [],
    allowGroupTies: true,
  },
  teams: [
    { teamId: "a1", name: "Uno", groupCode: "A", isGuest: false, colors: { primary: "#111111" } },
    { teamId: "a2", name: "Dos", groupCode: "A", isGuest: false },
    { teamId: "x", name: "Invitado", groupCode: null, isGuest: true },
  ],
  games: [
    game("G1", "a1", "a2", [14, 7]),
    game("G2", "a2", "a1", [7, 7]),
    game("G3", "x", "a1", [40, 0], { stage: "guest", groupCode: null, countsForStandings: false }),
  ],
  groups: [
    {
      group: "A",
      rows: [
        { teamId: "a1", position: 1, played: 2, wins: 1, ties: 1, losses: 0, pointsFor: 21, pointsAgainst: 14, pointDifferential: 7, winValue: 1.5, needsDraw: false, decidedByDraw: false },
        { teamId: "a2", position: 2, played: 2, wins: 0, ties: 1, losses: 1, pointsFor: 14, pointsAgainst: 21, pointDifferential: -7, winValue: 0.5, needsDraw: false, decidedByDraw: false },
      ],
      gamesPlayed: 2,
      gamesTotal: 2,
      complete: true,
      resolved: true,
    },
    { group: "B", rows: [], gamesPlayed: 0, gamesTotal: 0, complete: false, resolved: false },
  ],
  guests: [],
  finalPositions: [],
  warnings: [],
};

describe("toGroupStandingsTables", () => {
  it("builds one regular-standings table per group, ignoring guest games", () => {
    const [groupA, groupB] = toGroupStandingsTables(view);
    expect(groupA.name).toBe("Grupo A");
    expect(groupA.standings.map((row) => row.team.name)).toEqual(["Uno", "Dos"]);
    expect(groupA.standings[0]).toMatchObject({ wins: 1, ties: 1, percentage: 0.75, pointsDifferential: 7, streak: "T1" });
    expect(groupA.standings[0].team.colors.primary).toBe("#111111");
    expect(groupB.standings).toEqual([]);
  });
});
