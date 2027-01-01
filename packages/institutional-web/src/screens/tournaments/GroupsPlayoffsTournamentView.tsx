"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useCachedState } from "../../hooks/useCachedState";
import LoadingSpinner from "../../components/LoadingSpinner";
import ErrorMessage from "../../components/ErrorMessage";
import FixtureBoard from "./groupsPlayoffs/FixtureBoard";
import BracketBoard from "./groupsPlayoffs/BracketBoard";
import { FinalPositions, GroupTables } from "./groupsPlayoffs/StandingsPanels";
import { AssignmentDialog, DrawDialog, ResultDialog, bracketRequest } from "./groupsPlayoffs/AdminDialogs";
import { GUEST_STYLE, groupStyle, type BracketGame, type BracketView, type GroupStandings } from "./groupsPlayoffs/model";

const TABS = [
  { id: "fixture", label: "Fixture" },
  { id: "grupos", label: "Grupos" },
  { id: "llave", label: "Llave" },
  { id: "posiciones", label: "Posiciones" },
] as const;
type TabId = (typeof TABS)[number]["id"];

const REFRESH_MS = 60_000;

function initialTab(): TabId {
  if (typeof window === "undefined") return "fixture";
  const value = new URLSearchParams(window.location.search).get("tab");
  return TABS.some((tab) => tab.id === value) ? (value as TabId) : "fixture";
}

/** Fixture, group tables, bracket and final places of a "groups_playoffs" tournament. */
export default function GroupsPlayoffsTournamentView({ tournamentId, isAdmin }: { tournamentId: string; isAdmin: boolean }) {
  const [view, setView] = useState<BracketView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabId>("fixture");
  const [teamFilter, setTeamFilter] = useCachedState<string>(`filters:tournament-team:${tournamentId}`, "");
  const [resultGame, setResultGame] = useState<BracketGame | null>(null);
  const [assignmentGame, setAssignmentGame] = useState<BracketGame | null>(null);
  const [drawTable, setDrawTable] = useState<GroupStandings | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- lee una API del navegador que no existe en el servidor; hacerlo en el render rompe la hidratación
  useEffect(() => setTab(initialTab()), []);

  const load = useCallback(
    async (quiet = false) => {
      try {
        if (!quiet) setLoading(true);
        const response = await fetch(`/api/tournaments/${tournamentId}/bracket`, { cache: "no-store" });
        const payload = (await response.json()) as { success?: boolean; data?: BracketView; message?: string };
        if (!response.ok || !payload.success || !payload.data) throw new Error(payload.message || "No pudimos cargar el fixture.");
        setView(payload.data);
        setError(null);
      } catch (err) {
        if (!quiet) setError(err instanceof Error ? err.message : "No pudimos cargar el fixture.");
      } finally {
        if (!quiet) setLoading(false);
      }
    },
    [tournamentId],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- la carga marca su estado (cargando/error/vacío) antes de pedir los datos
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load(true);
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  const teamsById = useMemo(() => new Map((view?.teams || []).map((team) => [team.teamId, team])), [view]);

  const selectTab = (next: TabId) => {
    setTab(next);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url.toString());
  };

  const afterSave = async (warnings: string[]) => {
    setResultGame(null);
    setAssignmentGame(null);
    setDrawTable(null);
    setNotice(
      warnings.length
        ? { tone: "warn", text: warnings.join(" ") }
        : { tone: "ok", text: "Cambios guardados. Tablas y cruces actualizados." },
    );
    await load(true);
  };

  const recalculate = async () => {
    try {
      const result = await bracketRequest<{ changes: unknown[]; warnings: string[] }>(
        `/api/tournaments/${tournamentId}/bracket/resolve`,
        "POST",
      );
      setNotice(
        result.warnings.length
          ? { tone: "warn", text: result.warnings.join(" ") }
          : { tone: "ok", text: `Cruces recalculados (${result.changes.length} cambios).` },
      );
      await load(true);
    } catch (err) {
      setNotice({ tone: "warn", text: err instanceof Error ? err.message : "No pudimos recalcular los cruces." });
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <LoadingSpinner size="lg" />
      </div>
    );
  }
  if (error || !view) return <ErrorMessage message={error || "No pudimos cargar el fixture."} onRetry={() => load()} />;

  const sortedTeams = [...view.teams].sort((a, b) => a.name.localeCompare(b.name, "es"));
  const groupLegend = view.structure.groups.map((group) => ({
    label: group.name,
    teams: view.teams.filter((team) => team.groupCode === group.code && !team.isGuest),
    style: groupStyle(view.structure.groups, group.code),
  }));
  const guests = view.teams.filter((team) => team.isGuest);

  return (
    <div className="space-y-5">
      <div className="rounded-lg bg-white p-4 shadow sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <h2 className="text-xl font-semibold text-gray-900">Fixture</h2>
            <p className="mt-1 text-sm text-gray-500">
              {view.structure.groups.length} grupos
              {guests.length ? ` + ${guests.map((team) => team.name).join(", ")} (invitado)` : ""} · {view.structure.fields.length}{" "}
              canchas · partidos de {view.structure.matchDurationMinutes} min
            </p>
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            {groupLegend.map((group) => (
              <div key={group.label} className={`rounded-md border border-l-4 border-t-[color:var(--border)] border-r-[color:var(--border)] border-b-[color:var(--border)] bg-white px-3 py-2 ${group.style.accent}`}>
                <p className={`text-sm font-semibold ${group.style.label}`}>{group.label}</p>
                <p className="text-xs text-gray-600">{group.teams.map((team) => team.name).join(" · ")}</p>
              </div>
            ))}
            {guests.map((team) => (
              <div key={team.teamId} className={`rounded-md border border-l-4 border-t-[color:var(--border)] border-r-[color:var(--border)] border-b-[color:var(--border)] bg-white px-3 py-2 ${GUEST_STYLE.accent}`}>
                <p className={`text-sm font-semibold ${GUEST_STYLE.label}`}>{team.name}</p>
                <p className="text-xs text-gray-600">Invitado · no suma para los grupos</p>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div role="tablist" aria-label="Secciones del torneo" className="flex flex-wrap gap-1 rounded-lg bg-[var(--background)] p-1">
            {TABS.map((item) => (
              <button
                key={item.id}
                role="tab"
                aria-selected={tab === item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                className={`rounded-md px-3 py-1.5 text-sm font-medium ${
                  tab === item.id ? "bg-white text-gray-900 shadow-sm" : "text-gray-600 hover:text-gray-900"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
              Mi equipo
              <select
                value={teamFilter}
                onChange={(event) => setTeamFilter(event.target.value)}
                className="rounded-md border-gray-300 py-1.5 pl-3 pr-8 text-sm text-gray-900 focus:border-green-500 focus:outline-none focus:ring-green-500"
              >
                <option value="">Todos</option>
                {sortedTeams.map((team) => (
                  <option key={team.teamId} value={team.teamId}>
                    {team.name}
                  </option>
                ))}
              </select>
            </label>
            {isAdmin && (
              <button
                type="button"
                onClick={recalculate}
                className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-50"
              >
                Recalcular cruces
              </button>
            )}
          </div>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${
            notice.tone === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-900"
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Cerrar aviso">
            ✕
          </button>
        </div>
      )}
      {isAdmin && view.warnings.length > 0 && !notice && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{view.warnings.join(" ")}</div>
      )}

      {tab === "fixture" && (
        <FixtureBoard
          view={view}
          teamsById={teamsById}
          teamFilter={teamFilter}
          isAdmin={isAdmin}
          onEditResult={setResultGame}
          onEditAssignment={setAssignmentGame}
        />
      )}
      {tab === "grupos" && (
        <GroupTables view={view} teamsById={teamsById} isAdmin={isAdmin} onResolveDraw={setDrawTable} />
      )}
      {tab === "llave" && (
        <BracketBoard
          view={view}
          teamsById={teamsById}
          teamFilter={teamFilter}
          isAdmin={isAdmin}
          onEditResult={setResultGame}
          onEditAssignment={setAssignmentGame}
        />
      )}
      {tab === "posiciones" && <FinalPositions view={view} teamsById={teamsById} />}

      {resultGame && (
        <ResultDialog
          game={resultGame}
          teamsById={teamsById}
          allowGroupTies={view.structure.allowGroupTies}
          onClose={() => setResultGame(null)}
          onSaved={afterSave}
        />
      )}
      {assignmentGame && (
        <AssignmentDialog
          game={assignmentGame}
          teams={view.teams}
          teamsById={teamsById}
          onClose={() => setAssignmentGame(null)}
          onSaved={afterSave}
        />
      )}
      {drawTable && (
        <DrawDialog
          tournamentId={tournamentId}
          table={drawTable}
          groupName={view.structure.groups.find((group) => group.code === drawTable.group)?.name || drawTable.group}
          teamsById={teamsById}
          onClose={() => setDrawTable(null)}
          onSaved={afterSave}
        />
      )}
    </div>
  );
}
