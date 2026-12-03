"use client";

import GameCard from "./GameCard";
import {
  buildFixtureDays,
  formatDayTitle,
  gameHasTeam,
  shortHour,
  type BracketGame,
  type BracketView,
  type FormatTeam,
} from "./model";

interface FixtureBoardProps {
  view: BracketView;
  teamsById: Map<string, FormatTeam>;
  teamFilter: string;
  isAdmin: boolean;
  onEditResult: (game: BracketGame) => void;
  onEditAssignment: (game: BracketGame) => void;
}

export default function FixtureBoard({
  view,
  teamsById,
  teamFilter,
  isAdmin,
  onEditResult,
  onEditAssignment,
}: FixtureBoardProps) {
  const days = buildFixtureDays(view);
  const lastGroupDay = days.filter((day) => !day.isPlayoffs).at(-1);
  const guestIds = new Set(view.teams.filter((team) => team.isGuest).map((team) => team.teamId));
  const guestName = view.teams.find((team) => team.isGuest)?.name;
  const fields = view.structure.fields;
  const columns = { gridTemplateColumns: `3.5rem repeat(${fields.length}, minmax(0, 1fr))` };
  const matches = (game: BracketGame | null) => !teamFilter || (game ? gameHasTeam(game, teamFilter) : false);

  return (
    <div className="grid gap-5 xl:grid-cols-3">
      {days.map((day) => {
        const guestGames = day.games.filter(
          (game) => (game.homeTeamId && guestIds.has(game.homeTeamId)) || (game.awayTeamId && guestIds.has(game.awayTeamId)),
        ).length;
        const visibleRows = day.rows.filter(
          (row) =>
            !teamFilter ||
            row.kind === "break" ||
            row.cells.some((cell) => matches(cell)) ||
            (row.spanning && matches(row.spanning)),
        );
        const teamPlaysToday = !teamFilter || day.games.some((game) => gameHasTeam(game, teamFilter));

        return (
          <section key={day.date} className="rounded-2xl bg-[#1b2740] p-4 text-white shadow-lg sm:p-5">
            <header className="mb-3">
              <h3 className="text-xl font-extrabold">
                {formatDayTitle(day.date)} · {day.isPlayoffs ? "Playoffs" : "Grupos"}
              </h3>
              <p className="text-xs text-slate-300">
                {day.isPlayoffs
                  ? "G = ganador · P = perdedor · puestos 1° a 8°"
                  : `${day.games.length} partidos${guestGames && guestName ? ` · ${guestGames} de ${guestName}` : ""}`}
              </p>
            </header>

            <div className="hidden gap-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400 sm:grid" style={columns}>
              <span>Hora</span>
              {fields.map((field) => (
                <span key={field}>{field}</span>
              ))}
            </div>

            {!teamPlaysToday && (
              <p className="mt-3 rounded-lg border border-dashed border-slate-600 p-4 text-center text-sm text-slate-300">
                {teamsById.get(teamFilter)?.name} no juega esta jornada
                {day.isPlayoffs ? " (o su cruce todavía no está definido)" : ""}.
              </p>
            )}

            <div className="mt-2 space-y-2">
              {teamPlaysToday &&
                visibleRows.map((row) => {
                  if (row.kind === "break") {
                    return (
                      <div key={`break-${row.time}`} className="grid items-stretch gap-2 sm:grid" style={columns}>
                        <span className="self-center text-sm font-bold text-slate-200">
                          {shortHour(row.time)}–{shortHour(row.end)}
                        </span>
                        <div
                          className="flex min-h-[56px] items-center justify-center rounded-lg bg-[repeating-linear-gradient(135deg,rgba(255,255,255,0.06)_0_10px,transparent_10px_20px)] px-3 text-center text-sm font-bold uppercase tracking-[0.18em] text-slate-100 ring-1 ring-white/10"
                          style={{ gridColumn: `span ${fields.length} / span ${fields.length}` }}
                        >
                          {row.label}
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div key={row.time} className="grid items-stretch gap-2" style={columns}>
                      <span className="self-center text-sm font-bold text-slate-200">{row.time}</span>
                      {row.spanning ? (
                        <div style={{ gridColumn: `span ${fields.length} / span ${fields.length}` }}>
                          <GameCard
                            game={row.spanning}
                            view={view}
                            teamsById={teamsById}
                            large
                            dimmed={!matches(row.spanning)}
                            isAdmin={isAdmin}
                            onEditResult={onEditResult}
                            onEditAssignment={onEditAssignment}
                          />
                        </div>
                      ) : (
                        row.cells.map((cell, index) =>
                          cell ? (
                            <GameCard
                              key={cell.id}
                              game={cell}
                              view={view}
                              teamsById={teamsById}
                              dimmed={!matches(cell)}
                              isAdmin={isAdmin}
                              onEditResult={onEditResult}
                              onEditAssignment={onEditAssignment}
                            />
                          ) : (
                            <div
                              key={`empty-${index}`}
                              className="min-h-[64px] rounded-lg border border-dashed border-slate-600/70"
                              aria-label={`${fields[index]} libre`}
                            />
                          ),
                        )
                      )}
                    </div>
                  );
                })}
              <div className="grid gap-2" style={columns}>
                <span />
                <p
                  className="rounded-lg border border-dashed border-slate-600/70 py-3 text-center text-xs tracking-wide text-slate-400"
                  style={{ gridColumn: `span ${fields.length} / span ${fields.length}` }}
                >
                  {day.isPlayoffs
                    ? "Fin del torneo"
                    : day === lastGroupDay
                      ? "Fin de fase de grupos"
                      : "Fin de jornada"}{" "}
                  · {day.endTime}
                </p>
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
}
