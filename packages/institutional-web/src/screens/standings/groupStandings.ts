import type { Standing } from "../../components/StandingsTable";
import type { BracketView, GroupStandings } from "../tournaments/groupsPlayoffs/model";

export interface GroupStandingsTable {
  code: string;
  name: string;
  table: GroupStandings;
  standings: Standing[];
}

/** Streak like the regular standings ("W2", "L1", "T1") from a team's group games, oldest first. */
function streakFor(teamId: string, group: string, view: BracketView): string | undefined {
  const results = view.games
    .filter(
      (game) =>
        game.stage === "group" &&
        game.groupCode === group &&
        game.countsForStandings &&
        game.status === "completed" &&
        (game.homeTeamId === teamId || game.awayTeamId === teamId),
    )
    .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))
    .map((game) => {
      const own = game.homeTeamId === teamId ? game.homeScore : game.awayScore;
      const other = game.homeTeamId === teamId ? game.awayScore : game.homeScore;
      return own > other ? "W" : own < other ? "L" : "T";
    });
  const last = results.at(-1);
  if (!last) return undefined;
  let count = 0;
  for (let index = results.length - 1; index >= 0 && results[index] === last; index -= 1) count += 1;
  return `${last}${count}`;
}

/** One table per group, in the shape of the regular standings table. Guest games never count. */
export function toGroupStandingsTables(view: BracketView): GroupStandingsTable[] {
  return view.groups.map((table) => {
    const name = view.structure.groups.find((group) => group.code === table.group)?.name || `Grupo ${table.group}`;
    const standings: Standing[] = table.rows.map((row) => {
      const team = view.teams.find((item) => item.teamId === row.teamId);
      return {
        _id: `${table.group}-${row.teamId}`,
        position: row.position,
        wins: row.wins,
        losses: row.losses,
        ties: row.ties,
        pointsFor: row.pointsFor,
        pointsAgainst: row.pointsAgainst,
        pointsDifferential: row.pointDifferential,
        percentage: row.played ? row.winValue / row.played : 0,
        streak: streakFor(row.teamId, table.group, view),
        team: {
          _id: row.teamId,
          name: team?.name || "",
          shortName: team?.shortName || team?.name || "",
          logo: team?.logo || undefined,
          colors: { primary: team?.colors?.primary || "#12324a", secondary: team?.colors?.secondary },
        },
        division: {
          _id: table.group,
          name,
          category: "",
          tournament: { _id: view.tournament.id, name: view.tournament.name, year: 0 },
        },
      };
    });
    return { code: table.group, name, table, standings };
  });
}
