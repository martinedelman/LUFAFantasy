/** Types and pure helpers for the "groups_playoffs" tournament view (GET /api/tournaments/:id/bracket). */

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

export type GameStatus = "scheduled" | "in_progress" | "completed" | "postponed" | "cancelled";

export type TeamSource =
  | { type: "group_position"; group: string; position: number }
  | { type: "winner_of" | "loser_of"; code: string };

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

export interface BracketGame {
  id: string;
  code: string;
  stage: FormatStage;
  groupCode: string | null;
  countsForStandings: boolean;
  fieldNumber: number | null;
  scheduledDate: string;
  status: GameStatus;
  label: string | null;
  homeTeamId: string | null;
  awayTeamId: string | null;
  homeScore: number;
  awayScore: number;
  homePlaceholder: string;
  awayPlaceholder: string;
  homeSource: TeamSource | null;
  awaySource: TeamSource | null;
  decidesPlaces: [number, number] | null;
  exclusiveSlot: boolean;
  assignmentLocked: boolean;
  hasLiveEvents: boolean;
}

export interface GroupStandingRow {
  teamId: string;
  position: number;
  played: number;
  wins: number;
  ties: number;
  losses: number;
  pointsFor: number;
  pointsAgainst: number;
  pointDifferential: number;
  winValue: number;
  needsDraw: boolean;
  decidedByDraw: boolean;
}

export interface GroupStandings {
  group: string;
  rows: GroupStandingRow[];
  gamesPlayed: number;
  gamesTotal: number;
  complete: boolean;
  resolved: boolean;
}

export interface GuestRecord {
  teamId: string;
  played: number;
  wins: number;
  ties: number;
  losses: number;
  pointsFor: number;
  pointsAgainst: number;
}

export interface FinalPosition {
  position: number;
  teamId: string | null;
  decidedBy: string;
}

export interface TournamentStructure {
  fields: string[];
  timezone: string;
  matchDurationMinutes: number;
  groups: { code: string; name: string }[];
  breaks: { date: string; start: string; end: string; label: string }[];
  allowGroupTies: boolean;
  manualGroupOrder?: Record<string, string[]>;
}

export interface BracketView {
  tournament: { id: string; name: string; status: string; modality: string };
  structure: TournamentStructure;
  teams: FormatTeam[];
  games: BracketGame[];
  groups: GroupStandings[];
  guests: GuestRecord[];
  finalPositions: FinalPosition[];
  warnings: string[];
}

export const PLAYOFF_STAGES: FormatStage[] = [
  "quarterfinal",
  "semifinal_gold",
  "semifinal_silver",
  "place_7",
  "place_5",
  "place_3",
  "final",
];

export const isPlayoff = (stage: FormatStage) => PLAYOFF_STAGES.includes(stage);

export const STATUS_LABELS: Record<GameStatus, string> = {
  scheduled: "Programado",
  in_progress: "En juego",
  completed: "Finalizado",
  postponed: "Suspendido",
  cancelled: "Cancelado",
};

/** Group colors from the official fixture image, used as accents on the site's light UI. */
const GROUP_PALETTE = [
  { chip: "bg-[#2f6fdb]", accent: "border-l-[#2f6fdb]", label: "text-[#2557b3]", dot: "bg-[#2f6fdb]" },
  { chip: "bg-[#e07a2e]", accent: "border-l-[#e07a2e]", label: "text-[#b35a17]", dot: "bg-[#e07a2e]" },
  { chip: "bg-[#7c4dcc]", accent: "border-l-[#7c4dcc]", label: "text-[#5f37a8]", dot: "bg-[#7c4dcc]" },
  { chip: "bg-[#c2416b]", accent: "border-l-[#c2416b]", label: "text-[#9b2f53]", dot: "bg-[#c2416b]" },
];
export const GUEST_STYLE = { chip: "bg-[#137a72]", accent: "border-l-[#137a72]", label: "text-[#0f6159]", dot: "bg-[#137a72]" };

export function groupStyle(groups: { code: string }[], code: string | null | undefined) {
  const index = groups.findIndex((group) => group.code === code);
  return index >= 0 ? GROUP_PALETTE[index % GROUP_PALETTE.length] : GUEST_STYLE;
}

/** Card surface and label color per stage: white cards with a colored left border. */
export function stageCardStyle(game: BracketGame, groups: { code: string }[]): { card: string; label: string } {
  switch (game.stage) {
    case "group": {
      const style = groupStyle(groups, game.groupCode);
      return { card: `bg-white ${style.accent}`, label: style.label };
    }
    case "guest":
      return { card: `bg-white ${GUEST_STYLE.accent}`, label: GUEST_STYLE.label };
    case "quarterfinal":
      return { card: "bg-white border-l-slate-500", label: "text-slate-600" };
    case "semifinal_gold":
    case "place_3":
      return { card: "bg-amber-50 border-l-amber-500", label: "text-amber-700" };
    case "final":
      return { card: "bg-amber-50 border-l-amber-500 ring-1 ring-amber-300", label: "text-amber-700" };
    case "semifinal_silver":
    case "place_5":
    case "place_7":
      return { card: "bg-gray-50 border-l-gray-400", label: "text-gray-600" };
    default:
      return { card: "bg-white border-l-gray-300", label: "text-gray-600" };
  }
}

export function stageTitle(game: BracketGame, view: BracketView, teamsById: Map<string, FormatTeam>): string {
  const groupName = (code: string | null | undefined) =>
    view.structure.groups.find((group) => group.code === code)?.name || `Grupo ${code}`;
  switch (game.stage) {
    case "group":
      return groupName(game.groupCode);
    case "guest": {
      const guest = [game.homeTeamId, game.awayTeamId]
        .map((id) => (id ? teamsById.get(id) : undefined))
        .find((team) => team?.isGuest);
      const rival = [game.homeTeamId, game.awayTeamId]
        .map((id) => (id ? teamsById.get(id) : undefined))
        .find((team) => team && !team.isGuest);
      return `${guest?.name || "Invitado"} vs ${groupName(rival?.groupCode)}`;
    }
    case "semifinal_gold":
      return "Semi Oro";
    case "semifinal_silver":
      return "Semi Plata";
    case "final":
      return "Campeón";
    case "place_3":
    case "place_5":
    case "place_7":
      return "Partido";
    default:
      return game.label || game.code;
  }
}

/** Short placeholder like the printed fixture: "1°A", "G-C1", "P-SO2". */
export function compactPlaceholder(source: TeamSource | null, games: BracketGame[], fallback: string): string {
  if (!source) return fallback;
  if (source.type === "group_position") return `${source.position}°${source.group}`;
  const feeder = games.find((game) => game.code === source.code);
  const short = feeder?.stage === "quarterfinal" ? `C${source.code.replace(/\D/g, "")}` : source.code;
  return `${source.type === "winner_of" ? "G" : "P"}-${short}`;
}

/** "1°A" style placeholder that resolves to the group of a team source. */
export function sourceGroup(source: TeamSource | null): string | null {
  return source?.type === "group_position" ? source.group : null;
}

const pad = (value: number) => String(value).padStart(2, "0");

export function zonedParts(iso: string, timeZone: string) {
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
      .formatToParts(new Date(iso))
      .map((part) => [part.type, part.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

export function addMinutes(time: string, minutes: number): string {
  const [hour, minute] = time.split(":").map(Number);
  const total = hour * 60 + minute + minutes;
  return `${pad(Math.floor(total / 60) % 24)}:${pad(total % 60)}`;
}

export function formatDayTitle(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day, 12));
  const weekday = new Intl.DateTimeFormat("es-UY", { weekday: "long", timeZone: "UTC" }).format(value);
  const monthName = new Intl.DateTimeFormat("es-UY", { month: "short", timeZone: "UTC" })
    .format(value)
    .replace(".", "")
    .toLowerCase();
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} ${day} ${monthName}`;
}

export function shortHour(time: string): string {
  return time.endsWith(":00") ? time.slice(0, 2).replace(/^0/, "") : time;
}

export type FixtureRow =
  | { kind: "games"; time: string; cells: (BracketGame | null)[]; spanning: BracketGame | null }
  | { kind: "break"; time: string; end: string; label: string };

export interface FixtureDay {
  date: string;
  games: BracketGame[];
  rows: FixtureRow[];
  endTime: string;
  isPlayoffs: boolean;
}

/** Builds one board per day: rows by start time, one column per field, breaks as full rows. */
export function buildFixtureDays(view: BracketView): FixtureDay[] {
  const { timezone, fields, breaks, matchDurationMinutes } = view.structure;
  const byDate = new Map<string, BracketGame[]>();
  for (const game of view.games) {
    const { date } = zonedParts(game.scheduledDate, timezone);
    byDate.set(date, [...(byDate.get(date) || []), game]);
  }
  const dates = [...new Set([...byDate.keys(), ...breaks.map((item) => item.date)])]
    .filter((date) => byDate.has(date))
    .sort();

  return dates.map((date) => {
    const games = byDate.get(date) || [];
    const slots = new Map<string, BracketGame[]>();
    for (const game of games) {
      const { time } = zonedParts(game.scheduledDate, timezone);
      slots.set(time, [...(slots.get(time) || []), game]);
    }
    const rows: FixtureRow[] = [...slots.entries()].map(([time, slotGames]) => {
      const spanning = slotGames.find((game) => game.exclusiveSlot) || null;
      const cells = fields.map((_, index) => slotGames.find((game) => (game.fieldNumber || 1) === index + 1) || null);
      return { kind: "games", time, cells, spanning };
    });
    for (const item of breaks.filter((entry) => entry.date === date)) {
      rows.push({ kind: "break", time: item.start, end: item.end, label: item.label });
    }
    rows.sort((a, b) => a.time.localeCompare(b.time));
    const lastStart = rows.filter((row) => row.kind === "games").map((row) => row.time).sort().at(-1) || "00:00";
    return {
      date,
      games,
      rows,
      endTime: addMinutes(lastStart, matchDurationMinutes),
      isPlayoffs: games.some((game) => isPlayoff(game.stage)),
    };
  });
}

export function gameHasTeam(game: BracketGame, teamId: string): boolean {
  return game.homeTeamId === teamId || game.awayTeamId === teamId;
}

export function winnerOf(game: BracketGame): string | null {
  if (game.status !== "completed" || game.homeScore === game.awayScore) return null;
  return game.homeScore > game.awayScore ? game.homeTeamId : game.awayTeamId;
}
