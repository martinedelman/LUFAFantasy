import type { GameStatus } from "@lufa/sports/entities/Game";
import {
  DEFAULT_GROUP_TIEBREAKERS,
  isPlayoffStage,
  type FormatStage,
  type FormatTeam,
  type GroupTiebreaker,
  type TeamSource,
  type TournamentStructure,
} from "@lufa/sports/entities/GroupsPlayoffsFormat";

/**
 * Pure rules of the "groups_playoffs" format. Everything here works on plain
 * snapshots so it can be tested without repositories.
 */
export interface FormatGameSnapshot {
  id: string;
  code: string;
  stage: FormatStage;
  groupCode?: string | null;
  countsForStandings: boolean;
  scheduledDate: Date;
  fieldNumber?: number | null;
  homeTeamId: string | null;
  awayTeamId: string | null;
  homeScore: number;
  awayScore: number;
  status: GameStatus;
  homeSource?: TeamSource | null;
  awaySource?: TeamSource | null;
  decidesPlaces?: [number, number] | null;
  assignmentLocked: boolean;
  label?: string | null;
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
  /** Wins plus half of the ties: the value the table is sorted by. */
  winValue: number;
  /** Still tied with another team after every automatic tiebreaker. */
  needsDraw: boolean;
  /** Decided by the admin's manual draw. */
  decidedByDraw: boolean;
}

export interface GroupStandings {
  group: string;
  rows: GroupStandingRow[];
  gamesPlayed: number;
  gamesTotal: number;
  /** Every internal game has a final result. */
  complete: boolean;
  /** Complete and with no unresolved tie: positions can feed the playoffs. */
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

export interface BracketAssignment {
  gameId: string;
  code: string;
  homeTeamId: string | null;
  awayTeamId: string | null;
}

export interface BracketResolution {
  changes: BracketAssignment[];
  /** Games that already started or finished but whose sources now point elsewhere. */
  warnings: string[];
}

export interface FinalPosition {
  position: number;
  teamId: string | null;
  /** Game code that decides it, or "fixed". */
  decidedBy: string;
}

const scoredStatus = (status: GameStatus) => status === "completed";

function emptyRow(teamId: string): GroupStandingRow {
  return {
    teamId,
    position: 0,
    played: 0,
    wins: 0,
    ties: 0,
    losses: 0,
    pointsFor: 0,
    pointsAgainst: 0,
    pointDifferential: 0,
    winValue: 0,
    needsDraw: false,
    decidedByDraw: false,
  };
}

function cap(value: number, limit: number | null | undefined): number {
  if (!limit) return value;
  return Math.max(-limit, Math.min(limit, value));
}

/** Internal group games: same group, count for the table. */
export function groupGames(games: FormatGameSnapshot[], group: string): FormatGameSnapshot[] {
  return games.filter((game) => game.stage === "group" && game.countsForStandings && game.groupCode === group);
}

export function computeGroupStandings(
  group: string,
  teams: FormatTeam[],
  games: FormatGameSnapshot[],
  structure: Pick<TournamentStructure, "tiebreakers" | "pointDiffCapPerGame" | "manualGroupOrder">,
): GroupStandings {
  const members = teams.filter((team) => !team.isGuest && team.groupCode === group);
  const memberIds = new Set(members.map((team) => team.teamId));
  const rows = new Map(members.map((team) => [team.teamId, emptyRow(team.teamId)]));
  const internal = groupGames(games, group);
  const counted = internal.filter(
    (game) =>
      scoredStatus(game.status) &&
      game.homeTeamId &&
      game.awayTeamId &&
      memberIds.has(game.homeTeamId) &&
      memberIds.has(game.awayTeamId),
  );

  for (const game of counted) {
    const home = rows.get(game.homeTeamId!)!;
    const away = rows.get(game.awayTeamId!)!;
    const diff = cap(game.homeScore - game.awayScore, structure.pointDiffCapPerGame);
    home.played += 1;
    away.played += 1;
    home.pointsFor += game.homeScore;
    home.pointsAgainst += game.awayScore;
    away.pointsFor += game.awayScore;
    away.pointsAgainst += game.homeScore;
    home.pointDifferential += diff;
    away.pointDifferential -= diff;
    if (game.homeScore > game.awayScore) {
      home.wins += 1;
      away.losses += 1;
    } else if (game.homeScore < game.awayScore) {
      away.wins += 1;
      home.losses += 1;
    } else {
      home.ties += 1;
      away.ties += 1;
    }
  }
  for (const row of rows.values()) row.winValue = row.wins + row.ties / 2;

  const tiebreakers = structure.tiebreakers?.length ? structure.tiebreakers : DEFAULT_GROUP_TIEBREAKERS;
  const manualOrder = structure.manualGroupOrder?.[group] || [];
  const nameOf = new Map(members.map((team) => [team.teamId, team.name]));
  const drawDecided = new Set<string>();

  const headToHead = (a: string, b: string): number => {
    let value = 0;
    for (const game of counted) {
      const pair = [game.homeTeamId, game.awayTeamId];
      if (!pair.includes(a) || !pair.includes(b)) continue;
      const aScore = game.homeTeamId === a ? game.homeScore : game.awayScore;
      const bScore = game.homeTeamId === a ? game.awayScore : game.homeScore;
      value += aScore > bScore ? 1 : aScore < bScore ? -1 : 0;
    }
    return value;
  };

  /** Splits a tied block with the criterion at `index`; returns ordered blocks. */
  const split = (ids: string[], index: number): string[][] => {
    if (ids.length <= 1) return [ids];
    const criterion: GroupTiebreaker | undefined = tiebreakers[index];
    if (!criterion) return [ids];

    const byKey = (key: (id: string) => number, descending: boolean) => {
      const buckets = new Map<number, string[]>();
      for (const id of ids) {
        const value = key(id);
        buckets.set(value, [...(buckets.get(value) || []), id]);
      }
      const ordered = [...buckets.keys()].sort((x, y) => (descending ? y - x : x - y));
      return ordered.flatMap((value) => split(buckets.get(value)!, index + 1));
    };

    switch (criterion) {
      case "wins":
        return byKey((id) => rows.get(id)!.winValue, true);
      case "point_differential":
        return byKey((id) => rows.get(id)!.pointDifferential, true);
      case "fewest_points_against":
        return byKey((id) => rows.get(id)!.pointsAgainst, false);
      case "head_to_head_if_two_tied": {
        if (ids.length !== 2) return split(ids, index + 1);
        const [a, b] = ids;
        const result = headToHead(a, b);
        if (result > 0) return [[a], [b]];
        if (result < 0) return [[b], [a]];
        return split(ids, index + 1);
      }
      case "manual_draw": {
        if (!ids.every((id) => manualOrder.includes(id))) return [ids];
        ids.forEach((id) => drawDecided.add(id));
        return [...ids].sort((x, y) => manualOrder.indexOf(x) - manualOrder.indexOf(y)).map((id) => [id]);
      }
      default:
        return split(ids, index + 1);
    }
  };

  // Before any game is played everyone is tied: show the fixture order instead of flagging a draw.
  const initialOrder = members.map((team) => team.teamId);
  const blocks = counted.length === 0 ? initialOrder.map((id) => [id]) : split(initialOrder, 0);

  const ordered: GroupStandingRow[] = [];
  for (const block of blocks) {
    const sorted = [...block].sort((x, y) => (nameOf.get(x) || "").localeCompare(nameOf.get(y) || "", "es"));
    for (const id of sorted) {
      const row = rows.get(id)!;
      row.needsDraw = block.length > 1;
      row.decidedByDraw = drawDecided.has(id);
      row.position = ordered.length + 1;
      ordered.push(row);
    }
  }

  const gamesPlayed = internal.filter((game) => scoredStatus(game.status)).length;
  const complete = internal.length > 0 && gamesPlayed === internal.length;
  return {
    group,
    rows: ordered,
    gamesPlayed,
    gamesTotal: internal.length,
    complete,
    resolved: complete && ordered.every((row) => !row.needsDraw),
  };
}

export function computeGuestRecord(teamId: string, games: FormatGameSnapshot[]): GuestRecord {
  const record: GuestRecord = { teamId, played: 0, wins: 0, ties: 0, losses: 0, pointsFor: 0, pointsAgainst: 0 };
  for (const game of games) {
    if (!scoredStatus(game.status)) continue;
    if (game.homeTeamId !== teamId && game.awayTeamId !== teamId) continue;
    const own = game.homeTeamId === teamId ? game.homeScore : game.awayScore;
    const other = game.homeTeamId === teamId ? game.awayScore : game.homeScore;
    record.played += 1;
    record.pointsFor += own;
    record.pointsAgainst += other;
    if (own > other) record.wins += 1;
    else if (own < other) record.losses += 1;
    else record.ties += 1;
  }
  return record;
}

/** Winner and loser of a finished game without a tie. */
export function gameOutcome(game: FormatGameSnapshot | undefined): { winner: string; loser: string } | null {
  if (!game || !scoredStatus(game.status) || !game.homeTeamId || !game.awayTeamId) return null;
  if (game.homeScore === game.awayScore) return null;
  return game.homeScore > game.awayScore
    ? { winner: game.homeTeamId, loser: game.awayTeamId }
    : { winner: game.awayTeamId, loser: game.homeTeamId };
}

export function scheduleOrder(a: FormatGameSnapshot, b: FormatGameSnapshot): number {
  return a.scheduledDate.getTime() - b.scheduledDate.getTime() || (a.fieldNumber || 0) - (b.fieldNumber || 0);
}

/**
 * Works out which teams each playoff game should have and returns only the
 * games that must change. Started or finished games are never changed.
 */
export function resolveBracket(games: FormatGameSnapshot[], standings: GroupStandings[]): BracketResolution {
  const byCode = new Map(games.map((game) => [game.code, { ...game }]));
  const standingsByGroup = new Map(standings.map((item) => [item.group, item]));
  const changes: BracketAssignment[] = [];
  const warnings: string[] = [];

  const resolveSource = (source: TeamSource | null | undefined): string | null => {
    if (!source) return null;
    if (source.type === "group_position") {
      const table = standingsByGroup.get(source.group);
      if (!table?.resolved) return null;
      return table.rows[source.position - 1]?.teamId || null;
    }
    const outcome = gameOutcome(byCode.get(source.code));
    if (!outcome) return null;
    return source.type === "winner_of" ? outcome.winner : outcome.loser;
  };

  const playoffGames = [...byCode.values()].filter((game) => isPlayoffStage(game.stage)).sort(scheduleOrder);
  for (const game of playoffGames) {
    if (game.assignmentLocked) continue;
    const home = resolveSource(game.homeSource);
    const away = resolveSource(game.awaySource);
    if (home === game.homeTeamId && away === game.awayTeamId) continue;

    if (game.status !== "scheduled" && game.status !== "postponed") {
      warnings.push(
        `${game.label || game.code}: ya empezó o terminó y su cruce no coincide con los resultados cargados. Revisalo o forzá el cruce.`,
      );
      continue;
    }

    // Update the working copy so later games see the new teams.
    game.homeTeamId = home;
    game.awayTeamId = away;
    changes.push({ gameId: game.id, code: game.code, homeTeamId: home, awayTeamId: away });
  }

  return { changes, warnings };
}

export function computeFinalPositions(games: FormatGameSnapshot[], teams: FormatTeam[]): FinalPosition[] {
  const positions = new Map<number, FinalPosition>();
  for (const game of games) {
    if (!game.decidesPlaces) continue;
    const [winnerPlace, loserPlace] = game.decidesPlaces;
    const outcome = gameOutcome(game);
    positions.set(winnerPlace, { position: winnerPlace, teamId: outcome?.winner || null, decidedBy: game.code });
    positions.set(loserPlace, { position: loserPlace, teamId: outcome?.loser || null, decidedBy: game.code });
  }
  for (const team of teams) {
    if (team.fixedFinalPosition) {
      positions.set(team.fixedFinalPosition, {
        position: team.fixedFinalPosition,
        teamId: team.teamId,
        decidedBy: "fixed",
      });
    }
  }
  return [...positions.values()].sort((a, b) => a.position - b.position);
}

/**
 * Whether a result can be saved for this game: playoffs never end tied, and
 * group games only when the structure allows ties.
 */
export function assertResultAllowed(
  stage: FormatStage,
  homeScore: number,
  awayScore: number,
  status: GameStatus,
  allowGroupTies: boolean,
): void {
  if (status !== "completed" || homeScore !== awayScore) return;
  if (isPlayoffStage(stage)) {
    throw new Error("En playoffs no puede haber empate: cargá el resultado con el ganador definido");
  }
  if (!allowGroupTies) {
    throw new Error("Este torneo no admite empates");
  }
}
