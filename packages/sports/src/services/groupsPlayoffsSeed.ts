import type { GamePhase } from "@lufa/sports/entities/Game";
import {
  DEFAULT_GROUP_TIEBREAKERS,
  type FormatStage,
  type GroupTiebreaker,
  type TeamSource,
  type TournamentStructure,
} from "@lufa/sports/entities/GroupsPlayoffsFormat";

/**
 * Reads the tournament spec JSON (teams, breaks, matches with placeholders)
 * into the shapes the seed script stores. Pure, so the spec checks can run in tests.
 */
export interface SeedSpec {
  tournament: { name: string; timezone: string; match_duration_minutes: number; fields: string[] };
  groups?: { code: string; name: string }[];
  teams: { id: string; name: string; group: string | null; guest?: boolean; final_position?: number }[];
  breaks: { date: string; start: string; end: string; label: string }[];
  matches: {
    id: string;
    date: string;
    time: string;
    field: number;
    stage: FormatStage;
    group?: string | null;
    home: string | SpecSource;
    away: string | SpecSource;
    counts_for_standings?: boolean;
    label?: string;
    decides?: [number, number];
    exclusive_slot?: boolean;
  }[];
  standings_rules?: {
    tiebreakers?: GroupTiebreaker[];
    allow_group_ties?: boolean;
    point_diff_cap_per_game?: number | null;
  };
}

type SpecSource = { group_position: [string, number] } | { winner_of: string } | { loser_of: string };

export interface SeedTeam {
  code: string;
  name: string;
  groupCode: string | null;
  isGuest: boolean;
  fixedFinalPosition: number | null;
}

export interface SeedGame {
  code: string;
  date: string;
  time: string;
  scheduledDate: Date;
  fieldNumber: number;
  fieldName: string;
  stage: FormatStage;
  phase: GamePhase;
  groupCode: string | null;
  countsForStandings: boolean;
  homeCode: string | null;
  awayCode: string | null;
  homeSource: TeamSource | null;
  awaySource: TeamSource | null;
  label: string | null;
  decidesPlaces: [number, number] | null;
  exclusiveSlot: boolean;
}

export interface ParsedSeed {
  name: string;
  structure: TournamentStructure;
  teams: SeedTeam[];
  games: SeedGame[];
}

/** UTC instant of a wall-clock date and time in an IANA timezone. */
export function zonedTimeToUtc(date: string, time: string, timeZone: string): Date {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
      .formatToParts(new Date(guess))
      .map((part) => [part.type, part.value]),
  );
  const asZoned = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
  );
  return new Date(guess - (asZoned - guess));
}

function toSource(value: string | SpecSource): TeamSource | null {
  if (typeof value === "string") return null;
  if ("group_position" in value) {
    return { type: "group_position", group: value.group_position[0], position: value.group_position[1] };
  }
  if ("winner_of" in value) return { type: "winner_of", code: value.winner_of };
  return { type: "loser_of", code: value.loser_of };
}

function phaseOf(stage: FormatStage): GamePhase {
  if (stage === "group" || stage === "guest") return "regular";
  return stage === "final" ? "final" : "playoff";
}

export function parseGroupsPlayoffsSeed(spec: SeedSpec): ParsedSeed {
  const timezone = spec.tournament.timezone || "America/Montevideo";
  const fields = spec.tournament.fields?.length ? spec.tournament.fields : ["Cancha 1"];
  const groupCodes = [...new Set(spec.teams.map((team) => team.group).filter((group): group is string => Boolean(group)))];
  const groups = spec.groups?.length
    ? spec.groups
    : groupCodes.sort().map((code) => ({ code, name: `Grupo ${code}` }));

  const teamCodes = new Set(spec.teams.map((team) => team.id));
  const matchCodes = new Set(spec.matches.map((match) => match.id));

  const games = spec.matches.map((match): SeedGame => {
    for (const side of [match.home, match.away]) {
      if (typeof side === "string" && !teamCodes.has(side)) throw new Error(`${match.id}: equipo ${side} desconocido`);
      const source = toSource(side);
      if (source && source.type !== "group_position" && !matchCodes.has(source.code)) {
        throw new Error(`${match.id}: referencia a partido ${source.code} desconocido`);
      }
    }
    return {
      code: match.id,
      date: match.date,
      time: match.time,
      scheduledDate: zonedTimeToUtc(match.date, match.time, timezone),
      fieldNumber: match.field,
      fieldName: fields[match.field - 1] || `Cancha ${match.field}`,
      stage: match.stage,
      phase: phaseOf(match.stage),
      groupCode: match.group ?? null,
      countsForStandings: match.counts_for_standings ?? (match.stage === "group"),
      homeCode: typeof match.home === "string" ? match.home : null,
      awayCode: typeof match.away === "string" ? match.away : null,
      homeSource: toSource(match.home),
      awaySource: toSource(match.away),
      label: match.label ?? null,
      decidesPlaces: match.decides ?? null,
      exclusiveSlot: Boolean(match.exclusive_slot),
    };
  });

  return {
    name: spec.tournament.name,
    structure: {
      fields,
      timezone,
      matchDurationMinutes: spec.tournament.match_duration_minutes || 60,
      groups,
      breaks: spec.breaks || [],
      tiebreakers: spec.standings_rules?.tiebreakers?.length
        ? spec.standings_rules.tiebreakers
        : DEFAULT_GROUP_TIEBREAKERS,
      allowGroupTies: spec.standings_rules?.allow_group_ties !== false,
      pointDiffCapPerGame: spec.standings_rules?.point_diff_cap_per_game ?? null,
      manualGroupOrder: {},
    },
    teams: spec.teams.map((team) => ({
      code: team.id,
      name: team.name,
      groupCode: team.group ?? null,
      isGuest: Boolean(team.guest),
      fixedFinalPosition: team.final_position ?? null,
    })),
    games,
  };
}
