import type { FormatTeam, TournamentStructure } from "@lufa/sports/entities/GroupsPlayoffsFormat";
import type { TournamentFormat, TournamentStatus } from "@lufa/sports/entities/Tournament";

export interface TournamentFormatRecord {
  tournamentId: string;
  name: string;
  format: TournamentFormat;
  status: TournamentStatus;
  modality: string;
  structure: TournamentStructure | null;
  teams: FormatTeam[];
}

/** Persistence of the "groups_playoffs" format data (structure, memberships, matchups). */
export interface ITournamentFormatRepository {
  findByTournament(tournamentId: string): Promise<TournamentFormatRecord | null>;
  saveStructure(tournamentId: string, structure: TournamentStructure): Promise<void>;
  /** Sets the teams of a game; `assignmentLocked` marks an admin-forced matchup. */
  setGameTeams(gameId: string, homeTeamId: string | null, awayTeamId: string | null, assignmentLocked: boolean): Promise<void>;
}
