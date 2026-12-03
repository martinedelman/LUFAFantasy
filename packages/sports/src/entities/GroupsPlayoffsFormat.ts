/**
 * "groups_playoffs" tournament format: round-robin groups, an optional guest
 * team whose games never count for a table, and playoff games whose teams are
 * filled in from placeholders ("1°A", "Ganador CF1") as results come in.
 */
export const GROUPS_PLAYOFFS_FORMAT = "groups_playoffs" as const;

export type FormatStage =
  | "group"
  | "guest"
  | "quarterfinal"
  | "semifinal_gold"
  | "semifinal_silver"
  | "place_7"
  | "place_5"
  | "place_3"
  | "final";

export const PLAYOFF_STAGES: readonly FormatStage[] = [
  "quarterfinal",
  "semifinal_gold",
  "semifinal_silver",
  "place_7",
  "place_5",
  "place_3",
  "final",
];

export type TeamSource =
  | { type: "group_position"; group: string; position: number }
  | { type: "winner_of" | "loser_of"; code: string };

/** Format data stored on each game of a "groups_playoffs" tournament. */
export interface GameFormatInfo {
  code: string;
  stage: FormatStage;
  groupCode?: string | null;
  countsForStandings: boolean;
  fieldNumber?: number | null;
  homeSource?: TeamSource | null;
  awaySource?: TeamSource | null;
  label?: string | null;
  decidesPlaces?: [number, number] | null;
  exclusiveSlot: boolean;
  assignmentLocked: boolean;
}

export interface ScheduleBreak {
  date: string; // YYYY-MM-DD, tournament timezone
  start: string; // HH:mm
  end: string; // HH:mm
  label: string;
}

export interface FormatGroup {
  code: string;
  name: string;
}

export type GroupTiebreaker =
  | "wins"
  | "head_to_head_if_two_tied"
  | "point_differential"
  | "fewest_points_against"
  | "manual_draw";

export const DEFAULT_GROUP_TIEBREAKERS: GroupTiebreaker[] = [
  "wins",
  "head_to_head_if_two_tied",
  "point_differential",
  "fewest_points_against",
  "manual_draw",
];

/** Stored in `tournaments.structure`. */
export interface TournamentStructure {
  fields: string[];
  timezone: string;
  matchDurationMinutes: number;
  groups: FormatGroup[];
  breaks: ScheduleBreak[];
  tiebreakers: GroupTiebreaker[];
  /** A tie counts as half a win. When false, tied group results are rejected. */
  allowGroupTies: boolean;
  /** Max point differential a single game can add (null = no cap). */
  pointDiffCapPerGame?: number | null;
  /** Order fixed by an admin draw, per group: team ids, best first. */
  manualGroupOrder?: Record<string, string[]>;
}

/** A team's membership in a "groups_playoffs" tournament. */
export interface FormatTeam {
  teamId: string;
  name: string;
  shortName?: string | null;
  logo?: string | null;
  colors?: { primary?: string; secondary?: string } | null;
  code?: string | null;
  groupCode?: string | null;
  isGuest: boolean;
  fixedFinalPosition?: number | null;
}

export function isPlayoffStage(stage: FormatStage | null | undefined): boolean {
  return Boolean(stage && PLAYOFF_STAGES.includes(stage));
}

export function normalizeTournamentStructure(value: unknown): TournamentStructure | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Partial<TournamentStructure>;
  return {
    fields: Array.isArray(raw.fields) && raw.fields.length ? raw.fields.map(String) : ["Cancha 1"],
    timezone: typeof raw.timezone === "string" && raw.timezone ? raw.timezone : "America/Montevideo",
    matchDurationMinutes: Number(raw.matchDurationMinutes) || 60,
    groups: Array.isArray(raw.groups) ? raw.groups : [],
    breaks: Array.isArray(raw.breaks) ? raw.breaks : [],
    tiebreakers: Array.isArray(raw.tiebreakers) && raw.tiebreakers.length ? raw.tiebreakers : DEFAULT_GROUP_TIEBREAKERS,
    allowGroupTies: raw.allowGroupTies !== false,
    pointDiffCapPerGame:
      typeof raw.pointDiffCapPerGame === "number" && raw.pointDiffCapPerGame > 0 ? raw.pointDiffCapPerGame : null,
    manualGroupOrder: raw.manualGroupOrder && typeof raw.manualGroupOrder === "object" ? raw.manualGroupOrder : {},
  };
}

/** Text shown while a placeholder is not resolved yet ("1°A", "Ganador CF1"). */
export function describeTeamSource(source: TeamSource | null | undefined, labels: Record<string, string> = {}): string {
  if (!source) return "A definir";
  if (source.type === "group_position") return `${source.position}°${source.group}`;
  const target = labels[source.code] || source.code;
  return `${source.type === "winner_of" ? "Ganador" : "Perdedor"} ${target}`;
}
