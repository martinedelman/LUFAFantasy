/* eslint-disable @typescript-eslint/no-explicit-any */
import type { TournamentStructure } from "@lufa/sports/entities/GroupsPlayoffsFormat";
import type { TournamentFormat, TournamentStatus } from "@lufa/sports/entities/Tournament";
import type { ITournamentFormatRepository, TournamentFormatRecord } from "@lufa/sports/ports";
import { getPrismaClient } from "@lufa/database/prisma";
import { plainJson } from "./prisma/mappers";

/** "groups_playoffs" format data. PostgreSQL only. */
export class PrismaTournamentFormatRepository implements ITournamentFormatRepository {
  private get db() {
    return getPrismaClient();
  }

  async findByTournament(tournamentId: string): Promise<TournamentFormatRecord | null> {
    const row: any = await this.db.tournament.findUnique({
      where: { id: tournamentId },
      include: { teams: { include: { team: true }, orderBy: { ordinal: "asc" } } },
    });
    if (!row) return null;
    return {
      tournamentId: row.id,
      name: row.name,
      format: row.format as TournamentFormat,
      status: row.status as TournamentStatus,
      modality: row.modality,
      structure: (row.structure as TournamentStructure | null) ?? null,
      teams: row.teams.map((membership: any) => ({
        teamId: membership.teamId,
        name: membership.team?.name || "",
        shortName: membership.team?.shortName ?? null,
        logo: membership.team?.logo ?? null,
        colors: membership.team?.colors ?? null,
        code: membership.code ?? null,
        groupCode: membership.groupCode ?? null,
        isGuest: Boolean(membership.isGuest),
        fixedFinalPosition: membership.fixedFinalPosition ?? null,
      })),
    };
  }

  async saveStructure(tournamentId: string, structure: TournamentStructure): Promise<void> {
    await this.db.tournament.update({ where: { id: tournamentId }, data: { structure: plainJson(structure) } });
  }

  async setGameTeams(
    gameId: string,
    homeTeamId: string | null,
    awayTeamId: string | null,
    assignmentLocked: boolean,
  ): Promise<void> {
    await this.db.game.update({ where: { id: gameId }, data: { homeTeamId, awayTeamId, assignmentLocked } });
  }
}
