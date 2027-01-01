"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import Avatar from "../../components/Avatar";
import ErrorMessage from "../../components/ErrorMessage";
import LoadingSpinner from "../../components/LoadingSpinner";
import Tag from "../../components/Tag";
import { useAuth } from "../../hooks/useAuth";
import type { ApiResponse, GameApiResponse, GameEventType, PlayerApiResponse } from "../../types";
import type { PlayerSummaryResponseDto, TeamSummaryResponseDto } from "@lufa/contracts";
import { buildGameEventTimeline } from "./gameEventTimeline";
import { GAME_EVENT_LABELS, MODALITY_RULES } from "@lufa/contracts/game-events";
import { useSiteConfig } from "../../site/SiteConfig";

type TeamSide = "home" | "away";
type PlayerRef = PlayerSummaryResponseDto | string;

const SCORING_EVENT_LABELS: Partial<Record<GameEventType, string>> = {
  touchdown: "Touchdown",
  extra_point: "Punto extra",
  field_goal: "Field goal",
  safety: "Safety",
  pick_six: "Pick six",
  pat_kick: GAME_EVENT_LABELS.pat_kick,
  two_point_conversion: GAME_EVENT_LABELS.two_point_conversion,
  defensive_conversion: GAME_EVENT_LABELS.defensive_conversion,
  fumble_return_td: GAME_EVENT_LABELS.fumble_return_td,
  kick_return_td: GAME_EVENT_LABELS.kick_return_td,
  punt_return_td: GAME_EVENT_LABELS.punt_return_td,
};

const EVENT_TYPE_LABELS: Record<GameEventType, string> = {
  ...GAME_EVENT_LABELS,
  touchdown: "Touchdown",
  extra_point: "Punto extra",
  field_goal: "Field goal",
  safety: "Safety",
  interception: "Intercepción",
  pick_six: "Pick six",
  penalty: "Castigo",
  unsportsmanlike: "Actitud antideportiva",
  quarter_end: "Fin de mitad",
  game_end: "Fin del partido",
  substitution: "Sustitución",
  injury: "Lesión",
  first_down: "Primero y diez",
  sack: "Sack",
};

const STATUS_COPY: Record<
  GameApiResponse["status"],
  { label: string; type: "info" | "warning" | "success" | "error" }
> = {
  scheduled: { label: "Programado", type: "info" },
  in_progress: { label: "En curso", type: "success" },
  completed: { label: "Finalizado", type: "success" },
  postponed: { label: "Pospuesto", type: "warning" },
  cancelled: { label: "Cancelado", type: "error" },
};

function getTeamName(team: TeamSummaryResponseDto | string | null | undefined, fallback: string) {
  return typeof team === "string" || !team ? fallback : team.name;
}

function getTeamId(team: TeamSummaryResponseDto | string | null | undefined) {
  return typeof team === "string" ? team : team?._id || "";
}

function getTeamColor(team: TeamSummaryResponseDto | string | null | undefined) {
  return typeof team === "string" || !team ? "#6b7280" : team.colors.primary || "#6b7280";
}

function getTeamFallback(team: TeamSummaryResponseDto | string | null | undefined, fallback: string) {
  if (typeof team === "string" || !team) return fallback;
  return (team.shortName || team.name.slice(0, 2)).toUpperCase();
}

function getTeamCoaches(team: TeamSummaryResponseDto | string | null | undefined) {
  if (typeof team === "string" || !team || !team.coaches) return [];
  return team.coaches.filter((coach) => coach.name?.trim());
}

interface TeamCoachesApiResponse {
  success: boolean;
  data?: {
    coaches?: Array<{
      name: string;
      email?: string;
      phone?: string;
      experience?: string;
      certifications?: string[];
    }>;
    coach?: {
      name?: string;
      email?: string;
      phone?: string;
      experience?: string;
      certifications?: string[];
    };
  };
}

function getPlayerId(player: PlayerRef) {
  return typeof player === "string" ? player : player._id;
}

function getPlayerName(player: PlayerRef | undefined, fallback = "Jugador") {
  if (!player) return fallback;
  if (typeof player === "string") return fallback;
  const jersey = player.jerseyNumber != null ? `#${player.jerseyNumber} ` : "";
  return `${jersey}${player.firstName} ${player.lastName}`;
}

function formatPlayerPositions(player: Pick<PlayerSummaryResponseDto, "position" | "secondaryPosition">) {
  return [player.position, player.secondaryPosition].filter(Boolean).join(" / ") || "Sin posición";
}

function sortPlayers(players: PlayerSummaryResponseDto[]) {
  return [...players].sort((left, right) => {
    const leftNumber = left.jerseyNumber ?? Number.MAX_SAFE_INTEGER;
    const rightNumber = right.jerseyNumber ?? Number.MAX_SAFE_INTEGER;

    if (leftNumber !== rightNumber) return leftNumber - rightNumber;

    return `${left.firstName} ${left.lastName}`.localeCompare(`${right.firstName} ${right.lastName}`, "es", {
      sensitivity: "base",
    });
  });
}

function formatDateTime(date: string) {
  return new Date(date).toLocaleString("es-ES", {
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getScoringLabel(type: GameEventType, points?: number) {
  const label = SCORING_EVENT_LABELS[type] || "Anotación";
  return points ? `${label} +${points}` : label;
}

function getEventLabel(type: GameEventType, points?: number, description?: string) {
  if (description) return description;

  const label = EVENT_TYPE_LABELS[type] || "Evento";
  return points && points > 0 ? `${label} (+${points})` : label;
}

function getScoringBadgeClass(type: GameEventType) {
  const classes: Partial<Record<GameEventType, string>> = {
    touchdown: "bg-blue-100 text-blue-800 ring-blue-200",
    pick_six: "bg-purple-100 text-purple-800 ring-purple-200",
    extra_point: "bg-emerald-100 text-emerald-800 ring-emerald-200",
    safety: "bg-amber-100 text-amber-900 ring-amber-200",
    field_goal: "bg-sky-100 text-sky-800 ring-sky-200",
    pat_kick: "bg-emerald-100 text-emerald-800 ring-emerald-200",
    two_point_conversion: "bg-emerald-100 text-emerald-800 ring-emerald-200",
    defensive_conversion: "bg-purple-100 text-purple-800 ring-purple-200",
    fumble_return_td: "bg-purple-100 text-purple-800 ring-purple-200",
    kick_return_td: "bg-purple-100 text-purple-800 ring-purple-200",
    punt_return_td: "bg-purple-100 text-purple-800 ring-purple-200",
  };

  return classes[type] || "bg-gray-100 text-gray-700 ring-gray-200";
}

function getEventBadgeClass(type: GameEventType) {
  const classes: Partial<Record<GameEventType, string>> = {
    touchdown: "bg-blue-100 text-blue-800 ring-blue-200",
    pick_six: "bg-purple-100 text-purple-800 ring-purple-200",
    extra_point: "bg-emerald-100 text-emerald-800 ring-emerald-200",
    safety: "bg-amber-100 text-amber-900 ring-amber-200",
    field_goal: "bg-sky-100 text-sky-800 ring-sky-200",
    interception: "bg-indigo-100 text-indigo-800 ring-indigo-200",
    sack: "bg-rose-100 text-rose-800 ring-rose-200",
    pat_kick: "bg-emerald-100 text-emerald-800 ring-emerald-200",
    two_point_conversion: "bg-emerald-100 text-emerald-800 ring-emerald-200",
    defensive_conversion: "bg-purple-100 text-purple-800 ring-purple-200",
    fumble: "bg-rose-100 text-rose-800 ring-rose-200",
    fumble_recovery: "bg-indigo-100 text-indigo-800 ring-indigo-200",
    fumble_return_td: "bg-purple-100 text-purple-800 ring-purple-200",
    kick_return_td: "bg-purple-100 text-purple-800 ring-purple-200",
    punt_return_td: "bg-purple-100 text-purple-800 ring-purple-200",
    penalty: "bg-orange-100 text-orange-900 ring-orange-200",
    unsportsmanlike: "bg-red-100 text-red-800 ring-red-200",
    quarter_end: "bg-gray-900 text-white ring-gray-900",
    game_end: "bg-gray-900 text-white ring-gray-900",
  };

  return classes[type] || "bg-gray-100 text-gray-700 ring-gray-200";
}

function getEventIcon(type: GameEventType, points?: number) {
  const icons: Partial<Record<GameEventType, string>> = {
    touchdown: "TD",
    pick_six: "P6",
    interception: "INT",
    safety: "S",
    sack: "SK",
    penalty: "⚑",
    unsportsmanlike: "⚑",
    quarter_end: "⏱",
    game_end: "✓",
    injury: "+",
    substitution: "↔",
    first_down: "1°",
    field_goal: "FG",
    pat_kick: "PAT",
    two_point_conversion: "2PT",
    defensive_conversion: "D2",
    fumble: "FUM",
    fumble_recovery: "FR",
    fumble_return_td: "FR",
    kick_return_td: "KR",
    punt_return_td: "PR",
  };

  if (type === "extra_point") return points ? `+${points}` : "XP";
  return icons[type] || "•";
}

function getOfficialRoleLabel(role: GameApiResponse["officials"][number]["role"]) {
  const labels: Record<GameApiResponse["officials"][number]["role"], string> = {
    referee: "Referee",
    down_judge: "Down judge",
    side_judge: "Side judge",
    table_judge: "Juez de mesa",
  };

  return labels[role];
}

export default function MatchPage() {
  const params = useParams();
  const gameId = params?.id as string;
  const { user } = useAuth();
  const canManageGame = user?.role === "admin";
  const canUseLiveMatch = user?.role === "admin" || user?.role === "juez";

  const [game, setGame] = useState<GameApiResponse | null>(null);
  const site = useSiteConfig();
  const periods = MODALITY_RULES[game?.tournament?.modality ?? site.modality].periods;
  const periodLabel = (quarter: number) => periods.find((period) => period.quarter === quarter)?.label || `${quarter}`;
  const [homeRoster, setHomeRoster] = useState<PlayerApiResponse[]>([]);
  const [awayRoster, setAwayRoster] = useState<PlayerApiResponse[]>([]);
  const [teamCoachesById, setTeamCoachesById] = useState<
    Record<
      string,
      Array<{
        name: string;
        email?: string;
        phone?: string;
        experience?: string;
        certifications?: string[];
      }>
    >
  >({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchTeamCoaches = useCallback(async (teamId: string) => {
    if (!teamId) return [];

    const response = await fetch(`/api/teams/${teamId}`);
    const data: TeamCoachesApiResponse = await response.json();

    if (!response.ok || !data.success || !data.data) {
      return [];
    }

    if (data.data.coaches && data.data.coaches.length > 0) {
      return data.data.coaches.filter((coach) => coach.name?.trim()).slice(0, 2);
    }

    if (data.data.coach?.name?.trim()) {
      return [
        {
          name: data.data.coach.name,
          email: data.data.coach.email,
          phone: data.data.coach.phone,
          experience: data.data.coach.experience,
          certifications: data.data.coach.certifications,
        },
      ];
    }

    return [];
  }, []);

  const fetchTeamPlayers = useCallback(async (teamId: string) => {
    if (!teamId) return [];

    const response = await fetch(`/api/players?team=${teamId}&limit=100`);
    const data: ApiResponse<PlayerApiResponse[]> = await response.json();

    if (!response.ok || !data.success || !data.data) {
      return [];
    }

    return data.data.filter((player) => player.status === "active");
  }, []);

  const fetchMatch = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const response = await fetch(`/api/games/${gameId}`);
      const data: ApiResponse<GameApiResponse> = await response.json();

      if (!response.ok || !data.success || !data.data) {
        setError(data.message || "No se pudo cargar el partido");
        return;
      }

      setGame(data.data);

      const [homePlayers, awayPlayers] = await Promise.all([
        fetchTeamPlayers(getTeamId(data.data.homeTeam)),
        fetchTeamPlayers(getTeamId(data.data.awayTeam)),
      ]);

      const homeTeamId = getTeamId(data.data.homeTeam);
      const awayTeamId = getTeamId(data.data.awayTeam);
      const responseHomeCoaches = getTeamCoaches(data.data.homeTeam);
      const responseAwayCoaches = getTeamCoaches(data.data.awayTeam);

      if ((homeTeamId && responseHomeCoaches.length === 0) || (awayTeamId && responseAwayCoaches.length === 0)) {
        const [homeFallbackCoaches, awayFallbackCoaches] = await Promise.all([
          homeTeamId && responseHomeCoaches.length === 0 ? fetchTeamCoaches(homeTeamId) : Promise.resolve([]),
          awayTeamId && responseAwayCoaches.length === 0 ? fetchTeamCoaches(awayTeamId) : Promise.resolve([]),
        ]);

        setTeamCoachesById((current) => ({
          ...current,
          ...(homeTeamId
            ? { [homeTeamId]: responseHomeCoaches.length > 0 ? responseHomeCoaches : homeFallbackCoaches }
            : {}),
          ...(awayTeamId
            ? { [awayTeamId]: responseAwayCoaches.length > 0 ? responseAwayCoaches : awayFallbackCoaches }
            : {}),
        }));
      } else {
        setTeamCoachesById((current) => ({
          ...current,
          ...(homeTeamId ? { [homeTeamId]: responseHomeCoaches } : {}),
          ...(awayTeamId ? { [awayTeamId]: responseAwayCoaches } : {}),
        }));
      }

      setHomeRoster(homePlayers);
      setAwayRoster(awayPlayers);
    } catch {
      setError("Error de conexión. Intenta de nuevo.");
    } finally {
      setLoading(false);
    }
  }, [fetchTeamCoaches, fetchTeamPlayers, gameId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- la carga marca su estado (cargando/error/vacío) antes de pedir los datos
    fetchMatch();
  }, [fetchMatch]);

  const rosterById = useMemo(() => {
    const entries = [...homeRoster, ...awayRoster].map((player) => [player._id, player] as const);
    return new Map(entries);
  }, [awayRoster, homeRoster]);

  const presentPlayers = useMemo(() => {
    const buildSide = (side: TeamSide, roster: PlayerApiResponse[]) => {
      const savedPresent = game?.presentPlayers?.[side] || [];

      if (savedPresent.length > 0) {
        return sortPlayers(
          savedPresent.map((player) => {
            if (typeof player !== "string") return player;
            return (
              rosterById.get(player) || {
                _id: player,
                firstName: "Jugador",
                lastName: "",
                jerseyNumber: null,
                position: "",
                status: "active",
              }
            );
          }),
        );
      }

      if (game?.status === "scheduled") {
        return sortPlayers(roster);
      }

      return [];
    };

    return {
      home: buildSide("home", homeRoster),
      away: buildSide("away", awayRoster),
    };
  }, [game?.presentPlayers, game?.status, homeRoster, awayRoster, rosterById]);

  const gameEvents = game?.events;
  const scorers = useMemo(() => {
    if (!gameEvents) return [];

    const grouped = new Map<
      string,
      {
        player: PlayerRef;
        team: TeamSummaryResponseDto | string;
        points: number;
        plays: Array<{
          quarter: number;
          type: GameEventType;
          points: number;
        }>;
      }
    >();

    gameEvents.forEach((event) => {
      if (!event.player || !event.points || event.points <= 0) return;

      const playerId = getPlayerId(event.player);
      const current = grouped.get(playerId) || {
        player: event.player,
        team: event.team,
        points: 0,
        plays: [],
      };

      current.points += event.points;
      current.plays.push({
        quarter: event.quarter,
        type: event.type,
        points: event.points,
      });
      grouped.set(playerId, current);
    });

    return [...grouped.values()].sort((left, right) => right.points - left.points);
  }, [gameEvents]);

  const eventSequence = useMemo(() => {
    return buildGameEventTimeline(game?.events || [], {
      homeTeamId: getTeamId(game?.homeTeam),
      awayTeamId: getTeamId(game?.awayTeam),
      playersById: rosterById,
    });
  }, [game?.awayTeam, game?.events, game?.homeTeam, rosterById]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <LoadingSpinner size="lg" />
      </div>
    );
  }

  if (error || !game) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10">
        <ErrorMessage message={error || "Partido no encontrado"} onRetry={fetchMatch} />
        <Link href="/games" className="mt-4 inline-flex text-sm font-semibold text-green-700 hover:text-green-800">
          Volver a partidos
        </Link>
      </div>
    );
  }

  const status = STATUS_COPY[game.status];
  const homeName = getTeamName(game.homeTeam, "Equipo Local");
  const awayName = getTeamName(game.awayTeam, "Equipo Visitante");
  const isPending = game.status === "scheduled";
  const homeTeamId = getTeamId(game.homeTeam);
  const awayTeamId = getTeamId(game.awayTeam);
  const homeCoaches =
    getTeamCoaches(game.homeTeam).length > 0 ? getTeamCoaches(game.homeTeam) : teamCoachesById[homeTeamId] || [];
  const awayCoaches =
    getTeamCoaches(game.awayTeam).length > 0 ? getTeamCoaches(game.awayTeam) : teamCoachesById[awayTeamId] || [];

  const renderPlayerList = (side: TeamSide, players: PlayerSummaryResponseDto[]) => {
    const team = side === "home" ? game.homeTeam : game.awayTeam;
    const emptyMessage = isPending
      ? "No hay jugadores activos registrados."
      : "No hay presentes registrados para este equipo.";

    return (
      <section className="overflow-hidden rounded-lg bg-white shadow-sm ring-1 ring-gray-200">
        <div className="flex items-center gap-3 border-b border-gray-100 p-4">
          <Avatar
            imageUrl={typeof team === "string" ? undefined : team?.logo}
            alt={getTeamName(team, side === "home" ? "Local" : "Visitante")}
            fallback={getTeamFallback(team, side === "home" ? "LO" : "VI")}
            backgroundColor={getTeamColor(team)}
            size="sm"
          />
          <div className="min-w-0">
            <h2 className="truncate text-base font-bold text-gray-900">{getTeamName(team, "Equipo")}</h2>
            <p className="text-sm text-gray-500">{isPending ? "Plantel disponible" : "Presentes"}</p>
          </div>
          <span className="ml-auto rounded-full bg-gray-100 px-3 py-1 text-sm font-semibold text-gray-700">
            {players.length}
          </span>
        </div>

        <div className="divide-y divide-gray-100">
          {players.length > 0 ? (
            players.map((player) => (
              <div key={player._id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-gray-900">
                    {player.jerseyNumber != null ? `#${player.jerseyNumber} ` : ""}
                    {player.firstName} {player.lastName}
                  </p>
                  <p className="text-sm text-gray-500">{formatPlayerPositions(player)}</p>
                </div>
              </div>
            ))
          ) : (
            <div className="px-4 py-8 text-center text-sm text-gray-500">{emptyMessage}</div>
          )}
        </div>
      </section>
    );
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
        <div className="mb-5 flex items-center justify-between gap-3">
          <Link href="/games" className="text-sm font-semibold text-gray-600 hover:text-gray-900">
            Volver a partidos
          </Link>
          <Tag label={status.label} type={status.type} />
        </div>

        {canUseLiveMatch && (
          <div className="mb-5 flex flex-wrap justify-end gap-2">
            {(game.status === "scheduled" || game.status === "in_progress" || game.status === "completed") && (
              <Link
                href={`/games/${game._id}/live`}
                className="rounded-md bg-blue-600 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-blue-700"
              >
                {game.status === "completed" ? "Corregir Live" : "Live Match"}
              </Link>
            )}
            {canManageGame && (
              <>
                <Link
                  href={`/games/${game._id}/print-template`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-md bg-gray-900 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-gray-800"
                >
                  Imprimir Plantilla
                </Link>
                <Link
                  href={`/games?edit=${game._id}`}
                  className="rounded-md bg-green-600 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-green-700"
                >
                  Editar partido
                </Link>
              </>
            )}
          </div>
        )}

        <header className="rounded-lg bg-white p-5 shadow-sm ring-1 ring-gray-200 sm:p-6">
          <div className="mb-4 text-center text-sm text-gray-500">
            <span>{typeof game.tournament === "string" ? "Torneo" : game.tournament?.name}</span>
            <span className="mx-2 text-gray-300">·</span>
            <span>{typeof game.division === "string" ? "División" : game.division?.name}</span>
          </div>

          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 sm:gap-6">
            <div className="min-w-0 text-center sm:text-right">
              <div className="mb-2 flex justify-center sm:justify-end">
                <Avatar
                  imageUrl={typeof game.homeTeam === "string" ? undefined : game.homeTeam?.logo}
                  alt={homeName}
                  fallback={getTeamFallback(game.homeTeam, "LO")}
                  backgroundColor={getTeamColor(game.homeTeam)}
                  size="md"
                />
              </div>
              <h1 className="break-words text-base font-black text-gray-900 sm:text-2xl">{homeName}</h1>
              {homeCoaches.length > 0 && (
                <p className="mt-1 text-xs text-gray-500 sm:text-sm">
                  DT: {homeCoaches.map((coach) => coach.name).join(" / ")}
                </p>
              )}
            </div>

            <div className="text-center">
              {game.status === "scheduled" ? (
                <div className="text-2xl font-black text-gray-400">VS</div>
              ) : (
                <div className="text-4xl font-black text-gray-900 sm:text-6xl">
                  {game.score.home.total} - {game.score.away.total}
                </div>
              )}
            </div>

            <div className="min-w-0 text-center sm:text-left">
              <div className="mb-2 flex justify-center sm:justify-start">
                <Avatar
                  imageUrl={typeof game.awayTeam === "string" ? undefined : game.awayTeam?.logo}
                  alt={awayName}
                  fallback={getTeamFallback(game.awayTeam, "VI")}
                  backgroundColor={getTeamColor(game.awayTeam)}
                  size="md"
                />
              </div>
              <h1 className="break-words text-base font-black text-gray-900 sm:text-2xl">{awayName}</h1>
              {awayCoaches.length > 0 && (
                <p className="mt-1 text-xs text-gray-500 sm:text-sm">
                  DT: {awayCoaches.map((coach) => coach.name).join(" / ")}
                </p>
              )}
            </div>
          </div>

          <div className="mt-5 grid gap-2 text-center text-sm text-gray-600 sm:grid-cols-3">
            <div>{formatDateTime(game.scheduledDate)}</div>
            <div>{game.venue?.name}</div>
            <div>{game.week ? `Semana ${game.week}` : game.round || "Fecha por definir"}</div>
          </div>

          <div className="mt-5 rounded-md border border-gray-200 bg-gray-50 p-4">
            <h2 className="text-sm font-bold uppercase tracking-wide text-gray-700">Jueces del Partido</h2>
            {game.officials.length > 0 ? (
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {game.officials.map((official) => (
                  <div
                    key={`${official.role}-${official.judgeId || official.name}`}
                    className="rounded bg-white p-2 text-sm"
                  >
                    <p className="font-semibold text-gray-900">{getOfficialRoleLabel(official.role)}</p>
                    <p className="text-gray-600">{official.name}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-sm text-gray-500">Sin jueces asignados.</p>
            )}
          </div>
        </header>

        <main className="mt-6 grid gap-6 lg:grid-cols-[1fr_360px]">
          <div className="grid gap-6 md:grid-cols-2">
            {renderPlayerList("home", presentPlayers.home)}
            {renderPlayerList("away", presentPlayers.away)}
          </div>

          <section className="rounded-lg bg-white shadow-sm ring-1 ring-gray-200">
            <div className="border-b border-gray-100 p-4">
              <h2 className="text-base font-bold text-gray-900">Anotadores</h2>
              <p className="text-sm text-gray-500">
                {game.status === "scheduled" ? "Aún no hay anotaciones." : `${scorers.length} jugadores con puntos`}
              </p>
            </div>

            <div className="divide-y divide-gray-100">
              {scorers.length > 0 ? (
                scorers.map((scorer) => (
                  <div key={getPlayerId(scorer.player)} className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-bold text-gray-900">{getPlayerName(scorer.player)}</p>
                        <p className="text-sm text-gray-500">{getTeamName(scorer.team, "Equipo")}</p>
                      </div>
                      <span className="rounded-full bg-green-100 px-3 py-1 text-sm font-black text-green-800">
                        {scorer.points} pts
                      </span>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {scorer.plays.map((play, index) => (
                        <span
                          key={`${play.quarter}-${play.type}-${play.points}-${index}`}
                          className="inline-flex items-center overflow-hidden rounded-full text-xs font-bold ring-1"
                        >
                          <span className="bg-gray-900 px-2 py-1 text-white">
                            {periodLabel(play.quarter)}
                          </span>
                          <span className={`px-2.5 py-1 ${getScoringBadgeClass(play.type)}`}>
                            {getScoringLabel(play.type, play.points)}
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>
                ))
              ) : (
                <div className="px-4 py-10 text-center text-sm text-gray-500">
                  {isPending ? "El partido todavía está pendiente." : "No hay eventos de anotación registrados."}
                </div>
              )}
            </div>
          </section>
        </main>

        <section className="mt-6 rounded-lg bg-white shadow-sm ring-1 ring-gray-200">
          <div className="flex flex-col gap-1 border-b border-gray-100 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-bold text-gray-900">Secuencia de eventos</h2>
              <p className="text-sm text-gray-500">
                {eventSequence.length > 0
                  ? `${eventSequence.length} eventos en orden de registro`
                  : isPending
                    ? "El partido todavía no comenzó."
                    : "Todavía no hay eventos registrados."}
              </p>
            </div>
          </div>

          <div className="px-4 py-2 sm:px-6">
            {eventSequence.length > 0 ? (
              eventSequence.map((event, index) => {
                const isLast = index === eventSequence.length - 1;

                return (
                  <article
                    key={event._id || `event-${event.sequenceNumber}`}
                    className="grid grid-cols-[64px_48px_1fr] gap-2 py-4 sm:grid-cols-[92px_56px_1fr] sm:gap-4"
                  >
                    <div className="pt-1 text-right">
                      <p className="text-xs font-black uppercase tracking-wide text-gray-500">
                        {periodLabel(event.quarter)}
                      </p>
                      {event.time && <p className="mt-1 text-sm font-black tabular-nums text-gray-900">{event.time}</p>}
                      <p className="mt-1 text-[11px] font-semibold text-gray-400">#{event.sequenceNumber}</p>
                    </div>

                    <div className="relative flex justify-center">
                      {!isLast && <span className="absolute bottom-[-16px] top-11 w-px bg-gray-200" aria-hidden="true" />}
                      <span
                        className="relative z-10 inline-flex h-11 min-w-11 items-center justify-center rounded-full border-4 border-white bg-gray-900 px-1 text-[11px] font-black text-white shadow-sm ring-1 ring-gray-200"
                        aria-hidden="true"
                      >
                        {getEventIcon(event.type, event.points)}
                      </span>
                    </div>

                    <div className="min-w-0 rounded-xl border border-gray-100 bg-gray-50 p-3 sm:p-4">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`rounded-full px-3 py-1 text-xs font-black ring-1 ${getEventBadgeClass(event.type)}`}>
                              {getEventLabel(event.type, event.points, event.description)}
                            </span>
                            <span className="text-sm font-bold text-gray-900">{getTeamName(event.team, "Equipo")}</span>
                          </div>
                          {event.narrative && <p className="mt-2 text-sm font-semibold text-gray-800">{event.narrative}</p>}
                          {!event.narrative && event.player && (
                            <p className="mt-2 text-sm text-gray-600">{getPlayerName(event.player)}</p>
                          )}
                          {event.detailText && <p className="mt-2 text-sm text-gray-600">{event.detailText}</p>}
                        </div>

                        {event.scoreAfter && (
                          <div className="shrink-0 rounded-lg border border-gray-200 bg-white px-3 py-2 text-center shadow-sm">
                            <p className="text-[10px] font-black uppercase tracking-wide text-gray-400">Marcador</p>
                            <p className="mt-0.5 whitespace-nowrap text-sm font-black text-gray-900">
                              {homeName} {event.scoreAfter.home} — {event.scoreAfter.away} {awayName}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })
            ) : (
              <div className="py-10 text-center text-sm text-gray-500">
                {isPending ? "El partido todavía está pendiente." : "Todavía no hay eventos registrados."}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
