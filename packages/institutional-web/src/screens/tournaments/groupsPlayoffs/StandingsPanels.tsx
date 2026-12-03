"use client";

import Link from "next/link";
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
  teamFilter: string;
  isAdmin: boolean;
  onResolveDraw: (group: GroupStandings) => void;
}

const signed = (value: number) => (value > 0 ? `+${value}` : String(value));

export function GroupTables({ view, teamsById, teamFilter, isAdmin, onResolveDraw }: GroupTablesProps) {
  const showTies = view.structure.allowGroupTies;
  const headers = ["PJ", "PG", ...(showTies ? ["PE"] : []), "PP", "PF", "PC", "DIF"];

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-2">
        {view.groups.map((table) => {
          const group = view.structure.groups.find((item) => item.code === table.group);
          const style = groupStyle(view.structure.groups, table.group);
          const pendingDraw = table.complete && !table.resolved;
          const hasDraw = Boolean(view.structure.manualGroupOrder?.[table.group]?.length);
          return (
            <section key={table.group} className="overflow-hidden rounded-2xl bg-[#1b2740] text-white shadow-lg">
              <header className={`flex flex-wrap items-center justify-between gap-2 px-4 py-3 ${style.card}`}>
                <div>
                  <h3 className="text-lg font-extrabold">{group?.name || `Grupo ${table.group}`}</h3>
                  <p className="text-xs text-white/85">
                    {table.gamesPlayed} de {table.gamesTotal} partidos jugados
                    {table.resolved ? " · posiciones definidas" : ""}
                  </p>
                </div>
                {pendingDraw && (
                  <span className="rounded-full bg-amber-300 px-2.5 py-1 text-xs font-bold text-amber-950">Sorteo pendiente</span>
                )}
              </header>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[480px] text-sm">
                  <thead className="text-[11px] uppercase tracking-wider text-slate-400">
                    <tr>
                      <th className="px-3 py-2 text-left font-semibold">#</th>
                      <th className="px-2 py-2 text-left font-semibold">Equipo</th>
                      {headers.map((header) => (
                        <th key={header} className="px-2 py-2 text-right font-semibold">
                          {header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {table.rows.map((row) => {
                      const team = teamsById.get(row.teamId);
                      const highlighted = teamFilter === row.teamId;
                      return (
                        <tr
                          key={row.teamId}
                          className={`border-t border-white/5 ${highlighted ? "bg-white/10" : ""}`}
                        >
                          <td className="px-3 py-2 font-bold text-slate-300">{row.position}</td>
                          <td className="px-2 py-2 font-semibold">
                            <Link href={`/teams/${row.teamId}`} className="hover:underline">
                              {team?.name || row.teamId}
                            </Link>
                            {table.complete && row.needsDraw && (
                              <span className="ml-2 text-[11px] font-semibold text-amber-300">empatado</span>
                            )}
                            {row.decidedByDraw && <span className="ml-2 text-[11px] text-slate-400">(sorteo)</span>}
                          </td>
                          <td className="px-2 py-2 text-right tabular-nums">{row.played}</td>
                          <td className="px-2 py-2 text-right tabular-nums">{row.wins}</td>
                          {showTies && <td className="px-2 py-2 text-right tabular-nums">{row.ties}</td>}
                          <td className="px-2 py-2 text-right tabular-nums">{row.losses}</td>
                          <td className="px-2 py-2 text-right tabular-nums">{row.pointsFor}</td>
                          <td className="px-2 py-2 text-right tabular-nums">{row.pointsAgainst}</td>
                          <td className="px-2 py-2 text-right font-semibold tabular-nums">{signed(row.pointDifferential)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {isAdmin && table.complete && (pendingDraw || hasDraw) && (
                <div className="border-t border-white/5 px-4 py-3">
                  <button
                    type="button"
                    onClick={() => onResolveDraw(table)}
                    className="rounded-md bg-white/10 px-3 py-1.5 text-xs font-semibold hover:bg-white/20"
                  >
                    {pendingDraw ? "Resolver sorteo" : "Editar sorteo"}
                  </button>
                </div>
              )}
            </section>
          );
        })}
      </div>

      <GuestCards view={view} teamsById={teamsById} />

      <p className="text-xs text-slate-500">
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
          <section key={record.teamId} className="rounded-2xl bg-[#1b2740] p-4 text-white shadow-lg">
            <header className={`-mx-4 -mt-4 mb-3 rounded-t-2xl px-4 py-3 ${GUEST_STYLE.card}`}>
              <h3 className="text-lg font-extrabold">{team?.name}</h3>
              <p className="text-xs text-white/85">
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
                  <li key={game.id} className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-2 text-sm">
                    <span>
                      <span className="text-xs text-slate-400">
                        {formatDayTitle(date)} · {time}
                      </span>
                      <br />
                      vs{" "}
                      <span className={`rounded px-1 font-semibold ${groupStyle(view.structure.groups, rival?.groupCode).chip}`}>
                        {rival?.name}
                      </span>
                    </span>
                    {done ? (
                      <span className={`font-mono font-bold ${own > other ? "text-emerald-300" : own < other ? "text-red-300" : ""}`}>
                        {own > other ? "G" : own < other ? "P" : "E"} {own}–{other}
                      </span>
                    ) : (
                      <span className="text-xs text-slate-400">Programado</span>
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
      ? "bg-gradient-to-r from-[#f1cf55] to-[#d4a62a] text-[#1b1606]"
      : position === 2
        ? "bg-slate-300 text-slate-900"
        : position === 3
          ? "bg-[#c98a4b] text-white"
          : "bg-white/5 text-white";
  return (
    <section className="rounded-2xl bg-[#1b2740] p-4 text-white shadow-lg sm:p-5">
      <h3 className="mb-3 text-xl font-extrabold">Posiciones finales</h3>
      <ol className="space-y-2">
        {view.finalPositions.map((item) => {
          const team = item.teamId ? teamsById.get(item.teamId) : undefined;
          const game = view.games.find((entry) => entry.code === item.decidedBy);
          return (
            <li key={item.position} className={`flex items-center justify-between rounded-lg px-4 py-2.5 ${medal(item.position)}`}>
              <span className="flex items-center gap-3">
                <span className="w-8 text-lg font-extrabold">{item.position}°</span>
                <span className="font-semibold">{team?.name || "A definir"}</span>
              </span>
              <span className="text-xs opacity-75">
                {item.decidedBy === "fixed" ? "Invitado" : game?.label || item.decidedBy}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
