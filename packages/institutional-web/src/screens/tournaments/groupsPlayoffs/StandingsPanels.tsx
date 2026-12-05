"use client";

import { useRouter } from "next/navigation";
import { StandingsTable } from "../../../components/StandingsTable";
import { toGroupStandingsTables } from "../../standings/groupStandings";
import {
  GUEST_STYLE,
  formatDayTitle,
  gameHasTeam,
  groupStyle,
  zonedParts,
  type BracketView,
  type FormatTeam,
  type GroupStandings,
} from "./model";

interface GroupTablesProps {
  view: BracketView;
  teamsById: Map<string, FormatTeam>;
  isAdmin: boolean;
  onResolveDraw: (group: GroupStandings) => void;
}

/** One table per group with the same table component as the Posiciones page. */
export function GroupTables({ view, teamsById, isAdmin, onResolveDraw }: GroupTablesProps) {
  const router = useRouter();
  const tables = toGroupStandingsTables(view);

  return (
    <div className="space-y-6">
      {tables.map(({ code, name, table, standings }) => {
        const style = groupStyle(view.structure.groups, code);
        const pendingDraw = table.complete && !table.resolved;
        const hasDraw = Boolean(view.structure.manualGroupOrder?.[code]?.length);
        return (
          <section key={code} aria-labelledby={`group-table-${code}`} className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className={`h-3 w-3 rounded-full ${style.dot}`} aria-hidden="true" />
                <h3 id={`group-table-${code}`} className="text-xl font-semibold text-gray-900">
                  {name}
                </h3>
                {pendingDraw && (
                  <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                    Sorteo pendiente
                  </span>
                )}
                {hasDraw && !pendingDraw && (
                  <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-700">
                    Definido por sorteo
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3">
                <p className="text-sm text-gray-500">
                  {table.gamesPlayed} de {table.gamesTotal} partidos jugados
                </p>
                {isAdmin && table.complete && (pendingDraw || hasDraw) && (
                  <button
                    type="button"
                    onClick={() => onResolveDraw(table)}
                    className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-50"
                  >
                    {pendingDraw ? "Resolver sorteo" : "Editar sorteo"}
                  </button>
                )}
              </div>
            </div>
            <StandingsTable
              standings={standings}
              emptyMessage="No hay equipos en este grupo"
              onRowClick={(standing) => router.push(`/teams/${standing.team._id}`)}
            />
          </section>
        );
      })}

      <GuestCards view={view} teamsById={teamsById} />

      <p className="text-sm text-gray-500">
        Solo cuentan los partidos entre equipos del mismo grupo. Un empate vale medio partido ganado. Desempate: victorias →
        resultado entre ellos (si empatan 2) → diferencia de puntos → menos puntos en contra → sorteo.
      </p>
    </div>
  );
}

function GuestCards({ view, teamsById }: { view: BracketView; teamsById: Map<string, FormatTeam> }) {
  if (!view.guests.length) return null;
  return (
    <>
      {view.guests.map((record) => {
        const team = teamsById.get(record.teamId);
        const games = view.games.filter((game) => gameHasTeam(game, record.teamId));
        return (
          <section key={record.teamId} className={`rounded-lg border-l-4 bg-white p-4 shadow sm:p-5 ${GUEST_STYLE.accent}`}>
            <header className="mb-3">
              <h3 className={`text-xl font-semibold ${GUEST_STYLE.label}`}>{team?.name}</h3>
              <p className="text-sm text-gray-500">
                Invitado · {record.played} de {games.length} partidos · {record.wins} G · {record.losses} P
                {record.ties ? ` · ${record.ties} E` : ""} · no suma para la tabla de los grupos
                {team?.fixedFinalPosition ? ` · termina ${team.fixedFinalPosition}°` : ""}
              </p>
            </header>
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {games.map((game) => {
                const rivalId = game.homeTeamId === record.teamId ? game.awayTeamId : game.homeTeamId;
                const rival = rivalId ? teamsById.get(rivalId) : undefined;
                const own = game.homeTeamId === record.teamId ? game.homeScore : game.awayScore;
                const other = game.homeTeamId === record.teamId ? game.awayScore : game.homeScore;
                const { date, time } = zonedParts(game.scheduledDate, view.structure.timezone);
                const done = game.status === "completed";
                return (
                  <li
                    key={game.id}
                    className="flex items-center justify-between rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-900"
                  >
                    <span>
                      <span className="text-xs text-gray-500">
                        {formatDayTitle(date)} · {time}
                      </span>
                      <br />
                      vs{" "}
                      <span
                        className={`rounded px-1 font-semibold text-white ${groupStyle(view.structure.groups, rival?.groupCode).chip}`}
                      >
                        {rival?.name}
                      </span>
                    </span>
                    {done ? (
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          own > other ? "bg-green-100 text-green-800" : own < other ? "bg-red-100 text-red-800" : "bg-gray-100 text-gray-800"
                        }`}
                      >
                        {own > other ? "G" : own < other ? "P" : "E"} {own}–{other}
                      </span>
                    ) : (
                      <span className="text-xs text-gray-500">Programado</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </>
  );
}

export function FinalPositions({ view, teamsById }: { view: BracketView; teamsById: Map<string, FormatTeam> }) {
  const medal = (position: number) =>
    position === 1
      ? "border-amber-300 bg-amber-50"
      : position === 2
        ? "border-gray-300 bg-gray-50"
        : position === 3
          ? "border-orange-200 bg-orange-50"
          : "border-gray-200 bg-white";
  const icon = (position: number) => (position === 1 ? "🥇" : position === 2 ? "🥈" : position === 3 ? "🥉" : null);
  return (
    <section className="rounded-lg bg-white p-4 shadow sm:p-6">
      <h3 className="mb-4 text-xl font-semibold text-gray-900">Posiciones finales</h3>
      <ol className="space-y-2">
        {view.finalPositions.map((item) => {
          const team = item.teamId ? teamsById.get(item.teamId) : undefined;
          const game = view.games.find((entry) => entry.code === item.decidedBy);
          return (
            <li
              key={item.position}
              className={`flex items-center justify-between rounded-md border px-4 py-2.5 text-gray-900 ${medal(item.position)}`}
            >
              <span className="flex items-center gap-3">
                <span className="w-10 text-lg font-semibold">{icon(item.position) || `${item.position}°`}</span>
                <span className={team ? "font-medium" : "text-gray-400"}>{team?.name || "A definir"}</span>
              </span>
              <span className="text-xs text-gray-500">
                {item.decidedBy === "fixed" ? "Invitado" : game?.label || item.decidedBy}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
