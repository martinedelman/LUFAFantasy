import {
  PlayoffCriteria,
  Tournament,
  TournamentStatus,
  TournamentFormat,
  TournamentRules,
  TournamentPrize,
} from "@lufa/sports/entities/Tournament";
import { DEFAULT_MODALITY, type Modality } from "@lufa/sports/entities/Modality";
import type { IDivisionRepository, ITeamRepository, ITournamentRepository } from "@lufa/sports/ports";
import { StandingService } from "./StandingService";

/**
 * Servicio de gestión de torneos
 */
export class TournamentService {
  constructor(
    private readonly tournamentRepo: ITournamentRepository,
    private readonly divisionRepo: IDivisionRepository,
    private readonly teamRepo: ITeamRepository,
    private readonly standingService: StandingService,
  ) {}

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

  private async validateParticipatingTeams(
    divisions: string[],
    participatingTeams: string[],
    modality: Modality,
  ): Promise<void> {
    for (const divisionId of divisions) {
      const division = await this.divisionRepo.findById(divisionId);
      if (!division) {
        throw new Error(`División no encontrada: ${divisionId}`);
      }
      // Mongo documents predate modality; treat them as the default.
      if ((division.modality || DEFAULT_MODALITY) !== modality) {
        throw new Error(`La división ${division.name} no pertenece a la modalidad ${modality}`);
      }
    }

    if (participatingTeams.length === 0) {
      throw new Error("Debes seleccionar al menos un equipo participante");
    }

    if (divisions.length === 0) {
      throw new Error("Debes seleccionar al menos una división para asignar equipos participantes");
    }

    const selectedDivisionIds = new Set(divisions.map((divisionId) => divisionId.toString()));

    for (const teamId of participatingTeams) {
      const team = await this.teamRepo.findById(teamId);

      if (!team) {
        throw new Error(`Equipo no encontrado: ${teamId}`);
      }

      const teamDivisionId = this.getReferenceId(team.division);
      if (!selectedDivisionIds.has(teamDivisionId)) {
        throw new Error(`El equipo ${team.name} no pertenece a las divisiones seleccionadas`);
      }
    }
  }

  /**
   * Crea un nuevo torneo
   */
  async createTournament(data: {
    name: string;
    season: string;
    year: number;
    startDate: Date;
    endDate: Date;
    status?: TournamentStatus;
    format?: TournamentFormat;
    playoffCriteria?: PlayoffCriteria;
    description?: string;
    registrationDeadline?: Date;
    divisions?: string[];
    participatingTeams?: string[];
    rules?: TournamentRules;
    prizes?: TournamentPrize[];
    modality?: Modality;
  }): Promise<Tournament> {
    const divisionIds = data.divisions || [];
    const participatingTeams = data.participatingTeams || [];
    const modality = data.modality || DEFAULT_MODALITY;

    await this.validateParticipatingTeams(divisionIds, participatingTeams, modality);

    const tournament = new Tournament(
      data.name,
      data.season,
      data.year,
      data.startDate,
      data.endDate,
      data.status || "upcoming",
      data.format || "league",
      data.playoffCriteria,
      divisionIds,
      participatingTeams,
      data.description,
      data.registrationDeadline,
      data.rules,
      data.prizes,
      undefined,
      undefined,
      undefined,
      modality,
    );

    // Validar
    const validation = tournament.validate();
    if (!validation.isValid) {
      throw new Error(validation.errors.join(", "));
    }

    const createdTournament = await this.tournamentRepo.create(tournament);
    const tournamentId = this.getReferenceId(createdTournament);

    await Promise.all(
      divisionIds.map((divisionId) => this.standingService.ensureStandingsForTournamentDivision(tournamentId, divisionId)),
    );

    return createdTournament;
  }

  /**
   * Obtiene un torneo por ID
   */
  async getTournamentById(id: string): Promise<Tournament | null> {
    return await this.tournamentRepo.findById(id);
  }

  /**
   * Lista torneos con filtros
   */
  async listTournaments(filters?: {
    status?: TournamentStatus;
    year?: number;
    season?: string;
    modality?: Modality;
  }): Promise<Tournament[]> {
    return await this.tournamentRepo.findAll(filters);
  }

  /**
   * Obtiene torneos activos
   */
  async getActiveTournaments(): Promise<Tournament[]> {
    return await this.tournamentRepo.findActiveTournaments();
  }

  /**
   * Actualiza un torneo
   */
  async updateTournament(
    id: string,
    data: Partial<{
      name: string;
      season: string;
      year: number;
      startDate: Date;
      endDate: Date;
      status: TournamentStatus;
      format: TournamentFormat;
      playoffCriteria: PlayoffCriteria;
      description: string;
      registrationDeadline: Date;
      divisions: string[];
      participatingTeams: string[];
      rules: TournamentRules;
      prizes: TournamentPrize[];
    }>,
  ): Promise<Tournament> {
    const tournament = await this.tournamentRepo.findById(id);
    if (!tournament) {
      throw new Error("Torneo no encontrado");
    }

    const nextDivisionIds =
      data.divisions !== undefined
        ? data.divisions
        : (tournament.divisions || []).map((divisionRef) => this.getReferenceId(divisionRef));

    const nextParticipatingTeams =
      data.participatingTeams !== undefined
        ? data.participatingTeams
        : (tournament.participatingTeams || []).map((teamRef) => this.getReferenceId(teamRef));

    await this.validateParticipatingTeams(
      nextDivisionIds,
      nextParticipatingTeams,
      tournament.modality || DEFAULT_MODALITY,
    );

    const updatedTournament = new Tournament(
      data.name || tournament.name,
      data.season || tournament.season,
      data.year || tournament.year,
      data.startDate || tournament.startDate,
      data.endDate || tournament.endDate,
      data.status || tournament.status,
      data.format || tournament.format,
      data.playoffCriteria !== undefined ? data.playoffCriteria : tournament.playoffCriteria,
      nextDivisionIds,
      nextParticipatingTeams,
      data.description !== undefined ? data.description : tournament.description,
      data.registrationDeadline !== undefined ? data.registrationDeadline : tournament.registrationDeadline,
      data.rules !== undefined ? data.rules : tournament.rules,
      data.prizes !== undefined ? data.prizes : tournament.prizes,
      tournament.id,
      tournament.createdAt,
      tournament.updatedAt,
      tournament.modality,
    );

    // Validar
    const validation = updatedTournament.validate();
    if (!validation.isValid) {
      throw new Error(validation.errors.join(", "));
    }

    const savedTournament = await this.tournamentRepo.update(id, updatedTournament);
    const remaining = new Set(nextParticipatingTeams);
    const removed = (tournament.participatingTeams || [])
      .map((teamRef) => this.getReferenceId(teamRef))
      .filter((teamId) => !remaining.has(teamId));
    if (removed.length) await this.standingService.removeEmptyStandings(id, removed);
    return savedTournament;
  }

  /**
   * Elimina un torneo
   */
  async deleteTournament(id: string): Promise<void> {
    const tournament = await this.tournamentRepo.findById(id);
    if (!tournament) {
      throw new Error("Torneo no encontrado");
    }

    if (tournament.status !== "upcoming" && tournament.status !== "cancelled") {
      throw new Error("Solo se pueden eliminar torneos en estado upcoming o cancelled");
    }

    await this.tournamentRepo.delete(id);
  }
}
