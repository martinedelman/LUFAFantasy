import { Game, GameEvent, GameEventType, GameOfficial, GamePhase, GameStatus } from "@lufa/sports/entities/Game";
import { GameScore, QuarterScore } from "@lufa/sports/entities/valueObjects/Score";
import { Venue } from "@lufa/sports/entities/valueObjects/Venue";
import type { IGameRepository, ITeamRepository, UnplayedGameData } from "@lufa/sports/ports";
import { StandingService } from "./StandingService";
import { DEFAULT_MODALITY, isModality, type Modality } from "@lufa/sports/entities/Modality";
import { GAME_EVENT_LABELS, eventRule, qbStatValue, resolveEventPoints } from "@lufa/contracts/game-events";

interface ScoreUpdate {
  home: { q1: number; q2: number; q3: number; q4: number; overtime?: number };
  away: { q1: number; q2: number; q3: number; q4: number; overtime?: number };
}

type WalkOverWinner = "home" | "away";

/** El partido empezó o terminó: su programación ya no se puede cambiar sin tocar el resultado. */
export class GameAlreadyPlayedError extends Error {
  constructor() {
    super("El partido ya empezó o terminó");
    this.name = "GameAlreadyPlayedError";
  }
}

/**
 * Hooks of the "groups_playoffs" format (TournamentBracketService), so games
 * with format data keep their playoff matchups in step with results.
 */
export interface GameFormatHooks {
  assertCanComplete(game: Game, homeScore: number, awayScore: number): Promise<void>;
  handleGameChange(game: Game): Promise<void>;
}

interface CreateGameEventInput {
  quarter: number;
  time?: string;
  type: GameEventType;
  team: string;
  player?: string;
  points?: number;
  details?: unknown;
}

interface StoredGameEvent {
  _id?: string;
  quarter: number;
  time?: string;
  type: GameEventType;
  team: string | { _id?: string };
  player?: string | { _id?: string };
  points?: number;
  details?: unknown;
}

/**
 * Servicio de gestión de partidos
 */
export class GameService {
  constructor(
    private readonly gameRepo: IGameRepository,
    private readonly teamRepo: ITeamRepository,
    private readonly standingService: StandingService,
    private readonly formatHooks?: GameFormatHooks,
  ) {}

  private async notifyFormatChange(game: Game): Promise<void> {
    if (!this.formatHooks || !game.format) return;
    try {
      await this.formatHooks.handleGameChange(game);
    } catch (error) {
      console.error("No se pudieron actualizar los cruces del torneo", error);
    }
  }

  /**
   * Crea un nuevo partido
   */
  async createGame(data: {
    tournament: string;
    division: string;
    homeTeam: string | null;
    awayTeam: string | null;
    officials?: GameOfficial[];
    venue: { name: string; address: string };
    scheduledDate: Date;
    phase?: GamePhase;
    playoffSlot?: string | null;
    week?: number;
    round?: string;
    status?: GameStatus;
  }): Promise<Game> {
    // Validar que los equipos existan
    if (data.homeTeam) {
      const homeTeam = await this.teamRepo.findById(data.homeTeam);
      if (!homeTeam) {
        throw new Error("Equipo local no encontrado");
      }
    }

    if (data.awayTeam) {
      const awayTeam = await this.teamRepo.findById(data.awayTeam);
      if (!awayTeam) {
        throw new Error("Equipo visitante no encontrado");
      }
    }

    const phase = data.phase || "regular";
    const playoffSlot = this.normalizePlayoffSlot(phase, data.playoffSlot);
    await this.assertPlayoffSlotAvailable({
      tournament: data.tournament,
      division: data.division,
      playoffSlot,
    });

    // Crear venue
    const venue = new Venue(data.venue.name, data.venue.address);
    const venueValidation = venue.validate();
    if (!venueValidation.isValid) {
      throw new Error(venueValidation.errors.join(", "));
    }

    // Crear game
    const game = new Game(
      data.tournament,
      data.division,
      venue,
      data.scheduledDate,
      data.status || "scheduled",
      phase,
      data.homeTeam,
      data.awayTeam,
      data.officials || [],
      GameScore.zero(),
      undefined,
      undefined,
      data.week,
      data.round,
      playoffSlot,
    );

    // Validar
    const validation = game.validate();
    if (!validation.isValid) {
      throw new Error(validation.errors.join(", "));
    }

    // Persistir
    return await this.gameRepo.create(game);
  }

  /**
   * Actualiza el score de un partido
   */
  async updateGameScore(id: string, scoreData: ScoreUpdate): Promise<Game> {
    const game = await this.gameRepo.findById(id);
    if (!game) {
      throw new Error("Partido no encontrado");
    }

    // Calcular nuevo score. Los repositorios Mongo devuelven documentos poblados,
    // así que no dependemos de métodos de entidad en este punto.
    const newScore = new GameScore(
      new QuarterScore(
        scoreData.home.q1,
        scoreData.home.q2,
        scoreData.home.q3,
        scoreData.home.q4,
        scoreData.home.overtime || 0,
      ),
      new QuarterScore(
        scoreData.away.q1,
        scoreData.away.q2,
        scoreData.away.q3,
        scoreData.away.q4,
        scoreData.away.overtime || 0,
      ),
    );

    // Validar score
    const scoreValidation = newScore.validate();
    if (!scoreValidation.isValid) {
      throw new Error(scoreValidation.errors.join(", "));
    }

    const gameWithEvents = game as Game & { events?: StoredGameEvent[] };
    if ((gameWithEvents.events || []).length > 0) {
      const eventScore = this.recalculateScoreFromEvents(game, gameWithEvents.events || []);
      if (!eventScore.equals(newScore)) {
        throw new Error("El marcador debe coincidir con los eventos registrados del partido");
      }
    }

    // Actualizar score
    const updatedGame = await this.gameRepo.updateScore(id, newScore);

    // Mantener standings vivos solo para temporada regular.
    if (this.hasStandingsImpact(updatedGame)) {
      await this.recalculateStandingsForGame(updatedGame);
    }
    await this.notifyFormatChange(updatedGame);

    return updatedGame;
  }

  /**
   * Registra un evento de Live Match y actualiza el marcador si corresponde.
   */
  async addGameEvent(id: string, eventData: CreateGameEventInput): Promise<Game> {
    const game = await this.gameRepo.findById(id);
    if (!game) {
      throw new Error("Partido no encontrado");
    }

    if (game.status !== "in_progress" && game.status !== "completed") {
      throw new Error("Solo se pueden agregar eventos a partidos en progreso o finalizados");
    }

    const event = this.buildValidatedGameEvent(game, eventData);
    const safePoints = event.points;

    const updatedGame = await this.gameRepo.addEvent(id, event);

    if (safePoints && safePoints > 0 && this.hasStandingsImpact(updatedGame)) {
      await this.recalculateStandingsForGame(updatedGame);
    }

    return updatedGame;
  }

  /**
   * Elimina un evento del historial y recalcula el marcador.
   */
  async removeGameEvent(id: string, eventId: string): Promise<Game> {
    const game = await this.gameRepo.findById(id);
    if (!game) {
      throw new Error("Partido no encontrado");
    }

    if (game.status !== "in_progress" && game.status !== "completed") {
      throw new Error("Solo se pueden eliminar eventos de partidos en progreso o finalizados");
    }

    const updatedGame = await this.gameRepo.removeEvent(id, eventId);

    if (this.hasStandingsImpact(updatedGame)) {
      await this.recalculateStandingsForGame(updatedGame);
    }

    return updatedGame;
  }

  /**
   * Actualiza una jugada de Live Match y recalcula marcador/standings.
   * Permite corregir partidos en curso y finalizados.
   */
  async updateGameEvent(id: string, eventId: string, eventData: CreateGameEventInput): Promise<Game> {
    const game = await this.gameRepo.findById(id);
    if (!game) {
      throw new Error("Partido no encontrado");
    }

    if (game.status !== "in_progress" && game.status !== "completed") {
      throw new Error("Solo se pueden editar eventos de partidos en progreso o finalizados");
    }

    const previousEvent = ((game as Game & { events?: StoredGameEvent[] }).events || []).find(
      (event) => this.getReferenceId(event._id) === eventId,
    );
    const event = this.buildValidatedGameEvent(game, {
      ...eventData,
      time: previousEvent?.time,
    });

    const updatedGame = await this.gameRepo.updateEvent(id, eventId, event);

    if (this.hasStandingsImpact(updatedGame)) {
      await this.recalculateStandingsForGame(updatedGame);
    }

    return updatedGame;
  }

  buildValidatedGameEvent(game: Game, eventData: CreateGameEventInput): GameEvent {
    if (!Number.isInteger(eventData.quarter) || eventData.quarter < 1 || eventData.quarter > 5) {
      throw new Error("El cuarto debe estar entre 1 y 5");
    }

    if (!eventData.type) {
      throw new Error("El tipo de evento es requerido");
    }

    if (!eventData.team) {
      throw new Error("El equipo es requerido");
    }

    const modality = this.getGameModality(game);
    const points = resolveEventPoints(modality, eventData.type, eventData.points);
    if (!points.ok) {
      throw new Error(points.message);
    }

    const rule = eventRule(modality, eventData.type);
    const allowsMissingPlayer = Boolean(rule?.scorerOptionalWithQb) && this.hasEventQuarterback(eventData.details);
    const requiresPlayer = eventData.type !== "quarter_end" && eventData.type !== "game_end" && !allowsMissingPlayer;
    if (requiresPlayer && !eventData.player) {
      throw new Error("El jugador es requerido");
    }

    const homeTeamId = this.getReferenceId(game.homeTeam);
    const awayTeamId = this.getReferenceId(game.awayTeam);

    if (eventData.team !== homeTeamId && eventData.team !== awayTeamId) {
      throw new Error("El equipo del evento no participa en este partido");
    }

    // Flag keeps "no points" as undefined when the client sends none; tackle always stores the rule's points.
    const safePoints = rule?.points || eventData.points !== undefined ? points.points : undefined;
    const time = eventData.time?.trim();

    if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      throw new Error("La hora del evento debe tener formato HH:mm");
    }

    return {
      quarter: eventData.quarter,
      time: time || undefined,
      type: eventData.type,
      team: eventData.team,
      player: eventData.player || undefined,
      points: safePoints,
      description: this.getEventDescription(modality, eventData.type, safePoints),
      details: this.withServerQbStatValue(rule, eventData.type, safePoints, eventData.details),
    };
  }

  /** The QB's credit follows the stored points, never the client's value. */
  private withServerQbStatValue(
    rule: ReturnType<typeof eventRule>,
    type: GameEventType,
    points: number | undefined,
    details: unknown,
  ): unknown {
    if (!rule?.qb || !this.hasEventQuarterback(details)) return details;
    return { ...(details as Record<string, unknown>), qbStatValue: qbStatValue(rule, type, points) };
  }

  /**
   * Inicia un partido con jugadores presentes
   */
  async startGame(id: string, presentPlayers: { home: string[]; away: string[] }): Promise<Game> {
    // Validar mínimo de jugadores antes de intentar la actualización atómica
    if (presentPlayers.home.length < 4) {
      throw new Error("Se requieren al menos 4 jugadores del equipo local");
    }

    if (presentPlayers.away.length < 4) {
      throw new Error("Se requieren al menos 4 jugadores del equipo visitante");
    }

    // Actualizar en DB con validación atómica del estado
    const updatedGame = await this.gameRepo.startGame(id, presentPlayers);
    if (this.hasStandingsImpact(updatedGame)) {
      await this.recalculateStandingsForGame(updatedGame);
    }

    return updatedGame;
  }

  async updatePresentPlayers(id: string, presentPlayers: { home: string[]; away: string[] }): Promise<Game> {
    if (presentPlayers.home.length < 4) {
      throw new Error("Se requieren al menos 4 jugadores del equipo local");
    }

    if (presentPlayers.away.length < 4) {
      throw new Error("Se requieren al menos 4 jugadores del equipo visitante");
    }

    const updatedGame = await this.gameRepo.updatePresentPlayers(id, presentPlayers);
    if (this.hasStandingsImpact(updatedGame)) {
      await this.recalculateStandingsForGame(updatedGame);
    }

    return updatedGame;
  }

  /**
   * Completa un partido y recalcula standings
   */
  async completeGame(id: string): Promise<Game> {
    const game = await this.gameRepo.findById(id);
    if (!game) {
      throw new Error("Partido no encontrado");
    }

    if (game.status !== "in_progress") {
      throw new Error("Solo se pueden completar partidos en progreso");
    }

    if (this.formatHooks && game.format) {
      await this.formatHooks.assertCanComplete(game, game.score.home.total, game.score.away.total);
    }

    // Actualizar en DB
    const updatedGame = await this.gameRepo.updateStatus(id, "completed");

    // Recalcular standings
    if (this.hasStandingsImpact(updatedGame)) {
      await this.recalculateStandingsForGame(updatedGame);
    }
    await this.notifyFormatChange(updatedGame);

    return updatedGame;
  }

  /**
   * Marca un partido programado como Walk Over con marcador 14-0.
   * No crea eventos de jugadores para evitar asignación de puntos individuales.
   */
  async markWalkOver(id: string, winner: WalkOverWinner): Promise<Game> {
    const game = await this.gameRepo.findById(id);
    if (!game) {
      throw new Error("Partido no encontrado");
    }

    if (game.status !== "scheduled") {
      throw new Error("Solo se puede registrar Walk Over en partidos programados");
    }

    if (!game.homeTeam || !game.awayTeam) {
      throw new Error("El partido debe tener equipo local y visitante asignados");
    }

    const walkOverScore =
      winner === "home"
        ? { home: { q1: 14, q2: 0, q3: 0, q4: 0, overtime: 0 }, away: { q1: 0, q2: 0, q3: 0, q4: 0, overtime: 0 } }
        : { home: { q1: 0, q2: 0, q3: 0, q4: 0, overtime: 0 }, away: { q1: 14, q2: 0, q3: 0, q4: 0, overtime: 0 } };

    await this.updateGameScore(id, walkOverScore);
    const completedGame = await this.gameRepo.updateStatus(id, "completed");
    if (this.hasStandingsImpact(completedGame)) {
      await this.recalculateStandingsForGame(completedGame);
    }
    await this.notifyFormatChange(completedGame);

    return completedGame;
  }

  /**
   * Recalcula los standings para ambos equipos de un partido
   */
  private async recalculateStandingsForGame(game: Game): Promise<void> {
    if (!game.homeTeam || !game.awayTeam) {
      return;
    }

    const homeTeamId = this.getReferenceId(game.homeTeam);
    const awayTeamId = this.getReferenceId(game.awayTeam);
    const tournamentId = this.getReferenceId(game.tournament);
    const divisionId = this.getReferenceId(game.division);

    await Promise.all([
      this.standingService.recalculateForTeam(homeTeamId, tournamentId, divisionId),
      this.standingService.recalculateForTeam(awayTeamId, tournamentId, divisionId),
    ]);
  }

  private async recalculateStandingsForGames(games: Game[]): Promise<void> {
    const recalcKeys = new Map<string, { teamId: string; tournamentId: string; divisionId: string }>();

    for (const game of games) {
      if (!game.homeTeam || !game.awayTeam) {
        continue;
      }

      const tournamentId = this.getReferenceId(game.tournament);
      const divisionId = this.getReferenceId(game.division);

      for (const teamId of [this.getReferenceId(game.homeTeam), this.getReferenceId(game.awayTeam)]) {
        if (!teamId || !tournamentId || !divisionId) {
          continue;
        }

        recalcKeys.set(`${teamId}:${tournamentId}:${divisionId}`, { teamId, tournamentId, divisionId });
      }
    }

    await Promise.all(
      Array.from(recalcKeys.values()).map(({ teamId, tournamentId, divisionId }) =>
        this.standingService.recalculateForTeam(teamId, tournamentId, divisionId),
      ),
    );
  }

  private hasStandingsImpact(game: Game): boolean {
    return (game.status === "in_progress" || game.status === "completed") && this.isRegularSeasonGame(game);
  }

  private isRegularSeasonGame(game: Game): boolean {
    return !game.phase || game.phase === "regular";
  }

  private getReferenceId(reference: unknown): string {
    if (!reference) return "";
    if (typeof reference === "string") return reference;

    if (typeof reference === "object" && reference && ("id" in reference || "_id" in reference)) {
      const value = reference as { id?: unknown; _id?: unknown };
      const id = value.id ?? value._id;
      return id ? id.toString() : "";
    }

    return reference.toString();
  }

  private hasEventQuarterback(details: unknown): boolean {
    if (!details || typeof details !== "object") return false;

    const qb = (details as { qb?: unknown }).qb;
    return typeof qb === "string" ? qb.trim().length > 0 : Boolean(qb);
  }

  private recalculateScoreFromEvents(game: Game, events: StoredGameEvent[]): GameScore {
    const totals = {
      home: { q1: 0, q2: 0, q3: 0, q4: 0, overtime: 0 },
      away: { q1: 0, q2: 0, q3: 0, q4: 0, overtime: 0 },
    };

    const homeTeamId = this.getReferenceId(game.homeTeam);

    for (const event of events) {
      if (!event.points || event.points <= 0) {
        continue;
      }

      const teamId = this.getReferenceId(event.team);
      const side = teamId === homeTeamId ? totals.home : totals.away;
      const quarterKey = event.quarter === 5 ? "overtime" : (`q${event.quarter}` as keyof typeof side);

      side[quarterKey] += event.points;
    }

    return new GameScore(
      new QuarterScore(totals.home.q1, totals.home.q2, totals.home.q3, totals.home.q4, totals.home.overtime),
      new QuarterScore(totals.away.q1, totals.away.q2, totals.away.q3, totals.away.q4, totals.away.overtime),
    );
  }

  private getEventDescription(modality: Modality, type: GameEventType, points?: number): string {
    if (type === "quarter_end") return modality === "tackle" ? "Fin de cuarto" : "Fin de mitad";

    const label = GAME_EVENT_LABELS[type];
    return points && points > 0 ? `${label} (+${points})` : label;
  }

  private getGameModality(game: Game): Modality {
    const modality = (game.tournament as unknown as { modality?: unknown } | undefined)?.modality;
    return isModality(modality) ? modality : DEFAULT_MODALITY;
  }

  /**
   * Obtiene un partido por ID
   */
  async getGameById(id: string): Promise<Game | null> {
    return await this.gameRepo.findById(id);
  }

  /**
   * Obtiene partidos con filtros
   */
  async listGames(filters: {
    tournament?: string;
    team?: string;
    division?: string;
    status?: GameStatus;
    phase?: GamePhase;
    playoffSlot?: string;
    modality?: Modality;
  }): Promise<Game[]> {
    if (filters.team) {
      const gamesByTeam = await this.gameRepo.findByTeam(filters.team, filters.modality);
      return gamesByTeam.filter((game) => {
        if (filters.tournament && this.getReferenceId(game.tournament) !== filters.tournament) {
          return false;
        }

        if (filters.division && this.getReferenceId(game.division) !== filters.division) {
          return false;
        }

        if (filters.status && game.status !== filters.status) {
          return false;
        }

        if (filters.phase && (game.phase || "regular") !== filters.phase) {
          return false;
        }

        if (filters.playoffSlot && game.playoffSlot !== filters.playoffSlot) {
          return false;
        }

        return true;
      });
    }

    const queryFilters: {
      tournament?: string;
      division?: string;
      status?: GameStatus;
      phase?: GamePhase;
      playoffSlot?: string;
      modality?: Modality;
    } = {};

    if (filters.tournament) queryFilters.tournament = filters.tournament;
    if (filters.division) queryFilters.division = filters.division;
    if (filters.status) queryFilters.status = filters.status;
    if (filters.playoffSlot) queryFilters.playoffSlot = filters.playoffSlot;
    if (filters.phase) queryFilters.phase = filters.phase;
    if (filters.modality) queryFilters.modality = filters.modality;

    return await this.gameRepo.findAll(queryFilters);
  }

  /**
   * Actualiza información de un partido
   */
  async updateGame(
    id: string,
    data: Partial<{
      homeTeam: string | null;
      awayTeam: string | null;
      scheduledDate: Date;
      status: GameStatus;
      phase: GamePhase;
      playoffSlot: string | null;
      week: number;
      round: string;
      officials: GameOfficial[];
    }>,
  ): Promise<Game> {
    const game = await this.gameRepo.findById(id);
    if (!game) {
      throw new Error("Partido no encontrado");
    }

    // Crear nuevo game con datos actualizados
    const normalizedVenue = new Venue(game.venue.name, game.venue.address);
    const normalizedScore = new GameScore(
      new QuarterScore(
        game.score.home.q1,
        game.score.home.q2,
        game.score.home.q3,
        game.score.home.q4,
        game.score.home.overtime || 0,
      ),
      new QuarterScore(
        game.score.away.q1,
        game.score.away.q2,
        game.score.away.q3,
        game.score.away.q4,
        game.score.away.overtime || 0,
      ),
    );
    const nextPhase = data.phase || game.phase || "regular";
    const nextPlayoffSlot =
      data.playoffSlot !== undefined
        ? this.normalizePlayoffSlot(nextPhase, data.playoffSlot)
        : this.normalizePlayoffSlot(nextPhase, game.playoffSlot);
    const nextTournamentId = this.getReferenceId(game.tournament);
    const nextDivisionId = this.getReferenceId(game.division);

    await this.assertPlayoffSlotAvailable({
      tournament: nextTournamentId,
      division: nextDivisionId,
      playoffSlot: nextPlayoffSlot,
      excludeGameId: id,
    });

    const updatedGame = new Game(
      nextTournamentId,
      nextDivisionId,
      normalizedVenue,
      data.scheduledDate || game.scheduledDate,
      data.status || game.status,
      nextPhase,
      data.homeTeam !== undefined ? data.homeTeam : this.getReferenceId(game.homeTeam),
      data.awayTeam !== undefined ? data.awayTeam : this.getReferenceId(game.awayTeam),
      data.officials || game.officials || [],
      normalizedScore,
      game.statistics,
      game.presentPlayers,
      data.week !== undefined ? data.week : game.week,
      data.round || game.round,
      nextPlayoffSlot,
      game.actualStartTime,
      game.actualEndTime,
      game.notes,
      game.id,
      game.createdAt,
      game.updatedAt,
      game.format,
    );

    // Validar
    const validation = updatedGame.validate();
    if (!validation.isValid) {
      throw new Error(validation.errors.join(", "));
    }

    const savedGame = await this.gameRepo.update(id, updatedGame);

    if (this.hasStandingsImpact(game) || this.hasStandingsImpact(savedGame)) {
      await this.recalculateStandingsForGames([game, savedGame]);
    }
    await this.notifyFormatChange(savedGame);

    return savedGame;
  }

  /**
   * Cambia la programación de un partido que no empezó. A diferencia de
   * updateGame nunca escribe marcador, estadísticas ni presentes, así que no
   * puede pisar un Live Match que arranque al mismo tiempo.
   */
  async editUnplayedGame(id: string, data: UnplayedGameData): Promise<Game> {
    const game = await this.gameRepo.findById(id);
    if (!game) throw new Error("Partido no encontrado");
    if (game.status === "in_progress" || game.status === "completed") throw new GameAlreadyPlayedError();

    const phase = data.phase || game.phase || "regular";
    const playoffSlot = this.normalizePlayoffSlot(phase, data.playoffSlot !== undefined ? data.playoffSlot : game.playoffSlot);
    if ((data.status || game.status) !== "cancelled") {
      await this.assertPlayoffSlotAvailable({
        tournament: this.getReferenceId(game.tournament),
        division: this.getReferenceId(game.division),
        playoffSlot,
        excludeGameId: id,
      });
    }
    const homeTeam = data.homeTeam !== undefined ? data.homeTeam : this.getReferenceId(game.homeTeam);
    const awayTeam = data.awayTeam !== undefined ? data.awayTeam : this.getReferenceId(game.awayTeam);
    if (homeTeam && homeTeam === awayTeam) throw new Error("Un equipo no puede jugar contra sí mismo");
    const venue = data.venue?.validate();
    if (venue && !venue.isValid) throw new Error(venue.errors.join(", "));

    const saved = await this.gameRepo.updateUnplayed(id, { ...data, playoffSlot: playoffSlot ?? null });
    if (!saved) throw new GameAlreadyPlayedError();
    await this.notifyFormatChange(saved);
    return saved;
  }

  private normalizePlayoffSlot(phase: GamePhase, playoffSlot?: string | null): string | undefined {
    if (phase === "regular") {
      return undefined;
    }

    const normalizedSlot = playoffSlot?.trim();
    return normalizedSlot || undefined;
  }

  private async assertPlayoffSlotAvailable({
    tournament,
    division,
    playoffSlot,
    excludeGameId,
  }: {
    tournament: string;
    division: string;
    playoffSlot?: string;
    excludeGameId?: string;
  }): Promise<void> {
    if (!playoffSlot) return;

    const games = await this.gameRepo.findAll({ tournament, division, playoffSlot });
    const conflictingGame = games.find((game) => {
      if (game.id === excludeGameId) return false;
      if (game.status === "cancelled") return false;
      return game.phase === "playoff" || game.phase === "final";
    });

    if (conflictingGame) {
      throw new Error("Ya existe un partido activo asignado a ese casillero del bracket");
    }
  }

  /**
   * Elimina un partido
   */
  async deleteGame(id: string): Promise<void> {
    const game = await this.gameRepo.findById(id);
    if (!game) {
      throw new Error("Partido no encontrado");
    }

    if (game.status === "completed") {
      throw new Error("No se puede eliminar un partido completado");
    }

    await this.gameRepo.delete(id);
  }
}
