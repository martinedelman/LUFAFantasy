import type { Game, GameStatus } from "@lufa/sports/entities/Game";
import {
  GROUPS_PLAYOFFS_FORMAT,
  describeTeamSource,
  normalizeTournamentStructure,
  type FormatStage,
  type FormatTeam,
  type TeamSource,
  type TournamentStructure,
} from "@lufa/sports/entities/GroupsPlayoffsFormat";
import { GameScore, QuarterScore } from "@lufa/sports/entities/valueObjects/Score";
import type { IGameRepository, ITournamentFormatRepository, TournamentFormatRecord } from "@lufa/sports/ports";
import type { StandingService } from "./StandingService";
import {
  assertResultAllowed,
  computeFinalPositions,
  computeGroupStandings,
  computeGuestRecord,
  resolveBracket,
  scheduleOrder,
  type BracketResolution,
  type FinalPosition,
  type FormatGameSnapshot,
  type GroupStandings,
  type GuestRecord,
} from "./groupsPlayoffs";

export interface BracketGameView {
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

export interface TournamentBracketView {
  tournament: { id: string; name: string; status: string; modality: string };
  structure: TournamentStructure;
  teams: FormatTeam[];
  games: BracketGameView[];
  groups: GroupStandings[];
  guests: GuestRecord[];
  finalPositions: FinalPosition[];
  warnings: string[];
}

export interface RecordResultInput {
  homeScore: number;
  awayScore: number;
  status: GameStatus;
}

const RESULT_STATUSES: GameStatus[] = ["scheduled", "in_progress", "completed", "postponed", "cancelled"];

function referenceId(value: unknown): string {
  if (!value) return "";
  if (typeof value === "string") return value;
  if (typeof value === "object") {
    const record = value as { id?: unknown; _id?: unknown };
    return String(record.id ?? record._id ?? "");
  }
  return String(value);
}

function scoreTotal(score: unknown): number {
  if (!score || typeof score !== "object") return 0;
  const value = score as { total?: number; q1?: number; q2?: number; q3?: number; q4?: number; overtime?: number };
  if (typeof value.total === "number") return value.total;
  return (value.q1 || 0) + (value.q2 || 0) + (value.q3 || 0) + (value.q4 || 0) + (value.overtime || 0);
}

/**
 * Use cases of the "groups_playoffs" format: group tables, automatic playoff
 * matchups, admin overrides and final positions.
 */
export class TournamentBracketService {
  constructor(
    private readonly gameRepo: IGameRepository,
    private readonly formatRepo: ITournamentFormatRepository,
    private readonly standingService: StandingService,
  ) {}

  async getView(tournamentId: string): Promise<TournamentBracketView> {
    const { record, structure, games, snapshots } = await this.load(tournamentId);
    const groups = this.computeGroups(record, structure, snapshots);
    const warnings = resolveBracket(snapshots, groups).warnings;
    const labels = Object.fromEntries(snapshots.map((game) => [game.code, game.label || game.code]));
    const eventsById = new Map(
      games.map((game) => [game.id, ((game as Game & { events?: unknown[] }).events || []).length > 0]),
    );

    return {
      tournament: { id: record.tournamentId, name: record.name, status: record.status, modality: record.modality },
      structure,
      teams: record.teams,
      games: snapshots.map((game) => ({
        id: game.id,
        code: game.code,
        stage: game.stage,
        groupCode: game.groupCode || null,
        countsForStandings: game.countsForStandings,
        fieldNumber: game.fieldNumber || null,
        scheduledDate: game.scheduledDate.toISOString(),
        status: game.status,
        label: game.label || null,
        homeTeamId: game.homeTeamId,
        awayTeamId: game.awayTeamId,
        homeScore: game.homeScore,
        awayScore: game.awayScore,
        homePlaceholder: describeTeamSource(game.homeSource, labels),
        awayPlaceholder: describeTeamSource(game.awaySource, labels),
        homeSource: game.homeSource || null,
        awaySource: game.awaySource || null,
        decidesPlaces: game.decidesPlaces || null,
        exclusiveSlot: Boolean(games.find((item) => item.id === game.id)?.format?.exclusiveSlot),
        assignmentLocked: game.assignmentLocked,
        hasLiveEvents: eventsById.get(game.id) || false,
      })),
      groups,
      guests: record.teams.filter((team) => team.isGuest).map((team) => computeGuestRecord(team.teamId, snapshots)),
      finalPositions: computeFinalPositions(snapshots, record.teams),
      warnings,
    };
  }

  /** Fills every playoff game whose sources are known. Safe to call any time. */
  async resolve(tournamentId: string): Promise<BracketResolution> {
    const { record, structure, snapshots } = await this.load(tournamentId);
    const groups = this.computeGroups(record, structure, snapshots);
    const resolution = resolveBracket(snapshots, groups);
    for (const change of resolution.changes) {
      await this.formatRepo.setGameTeams(change.gameId, change.homeTeamId, change.awayTeamId, false);
    }
    return resolution;
  }

  /** Called by GameService after a score or status change. */
  async handleGameChange(game: Game): Promise<void> {
    if (!game.format) return;
    await this.resolve(referenceId(game.tournament));
  }

  /** Throws when a game of this format may not finish with this score (no ties in playoffs). */
  async assertCanComplete(game: Game, homeScore: number, awayScore: number): Promise<void> {
    if (!game.format) return;
    const record = await this.formatRepo.findByTournament(referenceId(game.tournament));
    const structure = normalizeTournamentStructure(record?.structure);
    assertResultAllowed(game.format.stage, homeScore, awayScore, "completed", structure?.allowGroupTies !== false);
  }

  /** Quick result entry by an admin: final score plus status. */
  async recordResult(gameId: string, input: RecordResultInput): Promise<BracketResolution> {
    const game = await this.gameRepo.findById(gameId);
    if (!game) throw new Error("Partido no encontrado");
    if (!game.format) throw new Error("El partido no pertenece a un torneo con grupos y playoffs");
    if (!RESULT_STATUSES.includes(input.status)) throw new Error("Estado del partido inválido");

    const homeScore = Number(input.homeScore);
    const awayScore = Number(input.awayScore);
    if (![homeScore, awayScore].every((value) => Number.isInteger(value) && value >= 0)) {
      throw new Error("El marcador debe ser un número entero mayor o igual a 0");
    }

    const homeTeamId = referenceId(game.homeTeam);
    const awayTeamId = referenceId(game.awayTeam);
    if ((input.status === "completed" || input.status === "in_progress") && (!homeTeamId || !awayTeamId)) {
      throw new Error("El partido todavía no tiene los dos equipos definidos");
    }

    const tournamentId = referenceId(game.tournament);
    const record = await this.formatRepo.findByTournament(tournamentId);
    const structure = normalizeTournamentStructure(record?.structure);
    assertResultAllowed(game.format.stage, homeScore, awayScore, input.status, structure?.allowGroupTies !== false);

    const currentHome = scoreTotal(game.score?.home);
    const currentAway = scoreTotal(game.score?.away);
    const hasEvents = ((game as Game & { events?: unknown[] }).events || []).length > 0;
    if (currentHome !== homeScore || currentAway !== awayScore) {
      if (hasEvents) {
        throw new Error(
          "Este partido tiene jugadas cargadas en vivo: corregí el marcador desde la pantalla en vivo",
        );
      }
      await this.gameRepo.updateScore(
        gameId,
        new GameScore(new QuarterScore(homeScore, 0, 0, 0, 0), new QuarterScore(awayScore, 0, 0, 0, 0)),
      );
    }
    if (game.status !== input.status) {
      await this.gameRepo.updateStatus(gameId, input.status);
    }

    if ((!game.phase || game.phase === "regular") && game.format.countsForStandings && homeTeamId && awayTeamId) {
      const divisionId = referenceId(game.division);
      await Promise.all([
        this.standingService.recalculateForTeam(homeTeamId, tournamentId, divisionId),
        this.standingService.recalculateForTeam(awayTeamId, tournamentId, divisionId),
      ]);
    }

    return this.resolve(tournamentId);
  }

  /** Admin override of a playoff matchup (for example after a draw). */
  async forceAssignment(gameId: string, homeTeamId: string | null, awayTeamId: string | null): Promise<BracketResolution> {
    const game = await this.gameRepo.findById(gameId);
    if (!game?.format) throw new Error("Partido no encontrado");
    if (game.status !== "scheduled" && game.status !== "postponed") {
      throw new Error("Solo se puede forzar el cruce de un partido que no empezó");
    }
    if (homeTeamId && homeTeamId === awayTeamId) throw new Error("Un equipo no puede jugar contra sí mismo");

    const tournamentId = referenceId(game.tournament);
    const record = await this.requireRecord(tournamentId);
    const allowed = new Set(record.teams.map((team) => team.teamId));
    for (const teamId of [homeTeamId, awayTeamId]) {
      if (teamId && !allowed.has(teamId)) throw new Error("El equipo no participa de este torneo");
    }

    await this.formatRepo.setGameTeams(gameId, homeTeamId, awayTeamId, true);
    return this.resolve(tournamentId);
  }

  /** Gives a forced matchup back to the automatic resolution. */
  async releaseAssignment(gameId: string): Promise<BracketResolution> {
    const game = await this.gameRepo.findById(gameId);
    if (!game?.format) throw new Error("Partido no encontrado");
    await this.formatRepo.setGameTeams(gameId, referenceId(game.homeTeam) || null, referenceId(game.awayTeam) || null, false);
    return this.resolve(referenceId(game.tournament));
  }

  /** Stores the order of a group decided by draw (team ids, best first). */
  async setManualGroupOrder(tournamentId: string, group: string, teamIds: string[]): Promise<BracketResolution> {
    const record = await this.requireRecord(tournamentId);
    const structure = normalizeTournamentStructure(record.structure);
    if (!structure) throw new Error("El torneo no tiene estructura de grupos");
    const members = record.teams.filter((team) => !team.isGuest && team.groupCode === group).map((team) => team.teamId);
    if (!members.length) throw new Error("Grupo no encontrado");

    const unique = [...new Set(teamIds)];
    if (unique.length) {
      const sameTeams = unique.length === members.length && unique.every((teamId) => members.includes(teamId));
      if (!sameTeams) throw new Error("El orden del sorteo debe incluir a todos los equipos del grupo una vez");
    }

    const manualGroupOrder = { ...(structure.manualGroupOrder || {}) };
    if (unique.length) manualGroupOrder[group] = unique;
    else delete manualGroupOrder[group];
    await this.formatRepo.saveStructure(tournamentId, { ...structure, manualGroupOrder });
    return this.resolve(tournamentId);
  }

  private computeGroups(
    record: TournamentFormatRecord,
    structure: TournamentStructure,
    snapshots: FormatGameSnapshot[],
  ): GroupStandings[] {
    return structure.groups.map((group) => computeGroupStandings(group.code, record.teams, snapshots, structure));
  }

  private async requireRecord(tournamentId: string): Promise<TournamentFormatRecord> {
    const record = await this.formatRepo.findByTournament(tournamentId);
    if (!record) throw new Error("Torneo no encontrado");
    if (record.format !== GROUPS_PLAYOFFS_FORMAT) throw new Error("El torneo no usa el formato de grupos y playoffs");
    return record;
  }

  private async load(tournamentId: string) {
    const record = await this.requireRecord(tournamentId);
    const structure = normalizeTournamentStructure(record.structure);
    if (!structure) throw new Error("El torneo no tiene estructura de grupos");
    const games = (await this.gameRepo.findByTournament(tournamentId)).filter((game) => Boolean(game.format));
    const snapshots = games.map(toSnapshot).sort(scheduleOrder);
    return { record, structure, games, snapshots };
  }
}

export function toSnapshot(game: Game): FormatGameSnapshot {
  const format = game.format!;
  return {
    id: game.id!,
    code: format.code,
    stage: format.stage,
    groupCode: format.groupCode,
    countsForStandings: format.countsForStandings,
    scheduledDate: new Date(game.scheduledDate),
    fieldNumber: format.fieldNumber,
    homeTeamId: referenceId(game.homeTeam) || null,
    awayTeamId: referenceId(game.awayTeam) || null,
    homeScore: scoreTotal(game.score?.home),
    awayScore: scoreTotal(game.score?.away),
    status: game.status,
    homeSource: format.homeSource,
    awaySource: format.awaySource,
    decidesPlaces: format.decidesPlaces,
    assignmentLocked: format.assignmentLocked,
    label: format.label,
  };
}
