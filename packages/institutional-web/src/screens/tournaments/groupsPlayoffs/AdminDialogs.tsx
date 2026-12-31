"use client";

import { useState, type ReactNode } from "react";
import { STATUS_LABELS, isPlayoff, type BracketGame, type FormatTeam, type GameStatus, type GroupStandings } from "./model";

type Payload<T> = { success?: boolean; data?: T; message?: string };

export async function bracketRequest<T>(path: string, method: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    cache: "no-store",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => ({}))) as Payload<T>;
  if (!response.ok || !payload.success) throw new Error(payload.message || "No pudimos guardar el cambio.");
  return payload.data as T;
}

const input =
  "w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-brand-700 disabled:bg-slate-100";
const secondary =
  "rounded-md border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50";
const primary =
  "rounded-md bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 disabled:opacity-50";

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onKeyDown={(event) => event.key === "Escape" && onClose()}
    >
      <div className="w-full max-w-md rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl">
        <div className="mb-4 flex items-start justify-between gap-3">
          <h2 className="text-lg font-bold text-slate-900">{title}</h2>
          <button type="button" onClick={onClose} className="text-slate-500 hover:text-slate-800" aria-label="Cerrar">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function SavePreview({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-950" aria-live="polite">
      <span className="font-semibold">Se guardará: </span>
      {children}
    </div>
  );
}

function ErrorLine({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">
      {message}
    </p>
  );
}

const teamName = (teamsById: Map<string, FormatTeam>, id: string | null, fallback: string) =>
  (id && teamsById.get(id)?.name) || fallback;

export function ResultDialog({
  game,
  teamsById,
  allowGroupTies,
  onClose,
  onSaved,
}: {
  game: BracketGame;
  teamsById: Map<string, FormatTeam>;
  allowGroupTies: boolean;
  onClose: () => void;
  onSaved: (warnings: string[]) => void;
}) {
  const [homeScore, setHomeScore] = useState(String(game.homeScore));
  const [awayScore, setAwayScore] = useState(String(game.awayScore));
  const [status, setStatus] = useState<GameStatus>(game.status === "scheduled" ? "completed" : game.status);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const home = teamName(teamsById, game.homeTeamId, game.homePlaceholder);
  const away = teamName(teamsById, game.awayTeamId, game.awayPlaceholder);
  const teamsReady = Boolean(game.homeTeamId && game.awayTeamId);
  const tieBlocked =
    status === "completed" && homeScore === awayScore && (isPlayoff(game.stage) || !allowGroupTies);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const result = await bracketRequest<{ warnings: string[] }>(`/api/games/${game.id}/result`, "PUT", {
        homeScore: Number(homeScore),
        awayScore: Number(awayScore),
        status,
      });
      onSaved(result?.warnings || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No pudimos guardar el resultado.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog title={`Resultado · ${game.label || game.code}`} onClose={onClose}>
      <div className="space-y-4">
        {!teamsReady && (
          <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
            El cruce todavía no está definido. Cargá antes los resultados que lo definen o forzá el cruce.
          </p>
        )}
        {game.hasLiveEvents && (
          <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Este partido tiene jugadas cargadas en vivo: el marcador sale de esas jugadas y solo se puede cambiar el estado.
          </p>
        )}
        <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-3">
          <label className="block text-sm font-medium text-slate-700">
            {home}
            <input
              className={`${input} mt-1 text-center text-lg font-bold`}
              inputMode="numeric"
              type="number"
              min={0}
              value={homeScore}
              disabled={game.hasLiveEvents}
              onChange={(event) => setHomeScore(event.target.value)}
            />
          </label>
          <span className="pb-2 text-slate-400">–</span>
          <label className="block text-sm font-medium text-slate-700">
            {away}
            <input
              className={`${input} mt-1 text-center text-lg font-bold`}
              inputMode="numeric"
              type="number"
              min={0}
              value={awayScore}
              disabled={game.hasLiveEvents}
              onChange={(event) => setAwayScore(event.target.value)}
            />
          </label>
        </div>
        <label className="block text-sm font-medium text-slate-700">
          Estado
          <select className={`${input} mt-1`} value={status} onChange={(event) => setStatus(event.target.value as GameStatus)}>
            {(Object.keys(STATUS_LABELS) as GameStatus[]).map((value) => (
              <option key={value} value={value}>
                {STATUS_LABELS[value]}
              </option>
            ))}
          </select>
        </label>
        {tieBlocked ? (
          <ErrorLine message="En playoffs no puede haber empate: cargá el resultado con el ganador definido (tiempo extra incluido)." />
        ) : (
          <SavePreview>
            {home} {homeScore || 0} – {awayScore || 0} {away} · {STATUS_LABELS[status]}
            {!game.countsForStandings && game.stage === "guest" ? " · no suma para la tabla" : ""}
          </SavePreview>
        )}
        <ErrorLine message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={secondary} onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className={primary}
            disabled={saving || tieBlocked || ((status === "completed" || status === "in_progress") && !teamsReady)}
            onClick={save}
          >
            {saving ? "Guardando…" : "Guardar resultado"}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

export function AssignmentDialog({
  game,
  teams,
  teamsById,
  onClose,
  onSaved,
}: {
  game: BracketGame;
  teams: FormatTeam[];
  teamsById: Map<string, FormatTeam>;
  onClose: () => void;
  onSaved: (warnings: string[]) => void;
}) {
  const candidates = teams.filter((team) => !team.isGuest);
  const [homeTeamId, setHomeTeamId] = useState(game.homeTeamId || "");
  const [awayTeamId, setAwayTeamId] = useState(game.awayTeamId || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const started = game.status !== "scheduled" && game.status !== "postponed";

  const send = async (body: unknown) => {
    setSaving(true);
    setError(null);
    try {
      const result = await bracketRequest<{ warnings: string[] }>(`/api/games/${game.id}/assignment`, "PATCH", body);
      onSaved(result?.warnings || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No pudimos guardar el cruce.");
    } finally {
      setSaving(false);
    }
  };

  const select = (value: string, onChange: (value: string) => void, label: string, placeholder: string) => (
    <label className="block text-sm font-medium text-slate-700">
      {label} <span className="text-xs text-slate-500">({placeholder})</span>
      <select className={`${input} mt-1`} value={value} onChange={(event) => onChange(event.target.value)} disabled={started}>
        <option value="">A definir</option>
        {candidates.map((team) => (
          <option key={team.teamId} value={team.teamId}>
            {team.name}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <Dialog title={`Cruce · ${game.label || game.code}`} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-slate-600">
          Usalo cuando un cruce se define fuera del sistema (por ejemplo, un sorteo). Un cruce forzado no se recalcula solo hasta que lo
          vuelvas a automático.
        </p>
        {started && <ErrorLine message="El partido ya empezó: no se puede cambiar el cruce." />}
        {select(homeTeamId, setHomeTeamId, "Local", game.homePlaceholder)}
        {select(awayTeamId, setAwayTeamId, "Visitante", game.awayPlaceholder)}
        <SavePreview>
          {teamName(teamsById, homeTeamId || null, game.homePlaceholder)} vs {teamName(teamsById, awayTeamId || null, game.awayPlaceholder)} ·
          cruce manual
        </SavePreview>
        <ErrorLine message={error} />
        <div className="flex flex-wrap justify-end gap-2">
          {game.assignmentLocked && (
            <button type="button" className={secondary} disabled={saving} onClick={() => send({ release: true })}>
              Volver a automático
            </button>
          )}
          <button type="button" className={secondary} onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className={primary}
            disabled={saving || started || (homeTeamId !== "" && homeTeamId === awayTeamId)}
            onClick={() => send({ homeTeamId: homeTeamId || null, awayTeamId: awayTeamId || null })}
          >
            {saving ? "Guardando…" : "Forzar cruce"}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

export function DrawDialog({
  tournamentId,
  table,
  groupName,
  teamsById,
  onClose,
  onSaved,
}: {
  tournamentId: string;
  table: GroupStandings;
  groupName: string;
  teamsById: Map<string, FormatTeam>;
  onClose: () => void;
  onSaved: (warnings: string[]) => void;
}) {
  const [order, setOrder] = useState(table.rows.map((row) => row.teamId));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tied = new Set(table.rows.filter((row) => row.needsDraw).map((row) => row.teamId));

  const move = (index: number, delta: number) => {
    const next = [...order];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setOrder(next);
  };

  const save = async (teamIds: string[]) => {
    setSaving(true);
    setError(null);
    try {
      const result = await bracketRequest<{ warnings: string[] }>(
        `/api/tournaments/${tournamentId}/groups/${encodeURIComponent(table.group)}/order`,
        "PUT",
        { teamIds },
      );
      onSaved(result?.warnings || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No pudimos guardar el sorteo.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog title={`Sorteo · ${groupName}`} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-slate-600">
          Ordená a los equipos según el sorteo. Solo cambia el orden de los equipos que siguen empatados después de todos los
          desempates; el resto mantiene su posición.
        </p>
        <ol className="space-y-2">
          {order.map((teamId, index) => (
            <li key={teamId} className="flex items-center justify-between rounded-md border border-slate-200 px-3 py-2">
              <span className="text-sm font-semibold text-slate-900">
                {index + 1}. {teamsById.get(teamId)?.name}
                {tied.has(teamId) && <span className="ml-2 text-xs font-normal text-amber-700">empatado</span>}
              </span>
              <span className="flex gap-1">
                <button type="button" className={secondary} onClick={() => move(index, -1)} aria-label="Subir" disabled={index === 0}>
                  ↑
                </button>
                <button
                  type="button"
                  className={secondary}
                  onClick={() => move(index, 1)}
                  aria-label="Bajar"
                  disabled={index === order.length - 1}
                >
                  ↓
                </button>
              </span>
            </li>
          ))}
        </ol>
        <SavePreview>{order.map((teamId) => teamsById.get(teamId)?.name).join(" › ")}</SavePreview>
        <ErrorLine message={error} />
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={secondary} disabled={saving} onClick={() => save([])}>
            Borrar sorteo
          </button>
          <button type="button" className={secondary} onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className={primary} disabled={saving} onClick={() => save(order)}>
            {saving ? "Guardando…" : "Guardar sorteo"}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
