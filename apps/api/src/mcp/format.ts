import { GAME_EVENT_LABELS, GAME_EVENT_TYPES, MODALITY_RULES, type GameEventType } from "@lufa/contracts/game-events";
import type { Game } from "@lufa/sports/entities/Game";
import { describeTeamSource } from "@lufa/sports/entities/GroupsPlayoffsFormat";
import type { Modality } from "@lufa/sports/entities/Modality";
import type { Player } from "@lufa/sports/entities/Player";
import type { Tournament } from "@lufa/sports/entities/Tournament";
import type { Jugada, Jugador, JugadorDeJugada, Partido, Torneo } from "./schemas";

/** Relación que el repositorio puede devolver como id o ya cargada. */
type Related = {
  id?: unknown;
  _id?: unknown;
  name?: string;
  modality?: string;
  firstName?: string;
  lastName?: string;
  jerseyNumber?: number | null;
};

const TIMEZONE = "America/Montevideo";
const ESTADO: Record<string, string> = {
  scheduled: "programado",
  in_progress: "en juego",
  completed: "finalizado",
  postponed: "postergado",
  cancelled: "cancelado",
};
const ESTADO_TORNEO: Record<string, string> = {
  upcoming: "próximo",
  active: "activo",
  completed: "finalizado",
  cancelled: "cancelado",
};
const FASE: Record<string, string> = { regular: "Fase regular", playoff: "Playoffs", final: "Final" };

/** "injury" es un dato de salud; los demás excluidos son marcas de control, no jugadas. */
const NOT_PLAYS: readonly GameEventType[] = ["injury", "substitution", "quarter_end", "game_end"];
export const PLAY_TYPES = GAME_EVENT_TYPES.filter((type) => !NOT_PLAYS.includes(type));

export function idOf(value: unknown): string {
  if (!value) return "";
  if (typeof value === "string") return value;
  const related = value as Related;
  return String(related.id ?? related._id ?? "");
}

const nameOf = (value: unknown, fallback: string) => (value as Related | null)?.name || fallback;
export const toRef = (value: unknown, fallback: string) => ({ id: idOf(value), nombre: nameOf(value, fallback) });

/** Fecha y hora de Uruguay. */
export function localDateTime(date: Date) {
  const [fecha, hora] = new Intl.DateTimeFormat("sv-SE", { timeZone: TIMEZONE, dateStyle: "short", timeStyle: "short" })
    .format(date)
    .split(" ");
  return { fecha, hora };
}

export const isPlayed = (game: Game) => game.status === "completed" || game.status === "in_progress";
export const isOverdue = (game: Game, now: Date) => game.status === "scheduled" && game.scheduledDate < now;

/** Ya cuentan en la tabla y en las estadísticas, igual que en el sitio, pero su resultado puede cambiar. */
export function avisosEnJuego(games: Game[], now: Date): string[] {
  const live = games.filter((game) => game.status === "in_progress");
  if (!live.length) return [];
  const dayAgo = now.getTime() - 24 * 60 * 60 * 1000;
  return live.map((game) => {
    const teams = `${nameOf(game.homeTeam, "Equipo")} - ${nameOf(game.awayTeam, "Equipo")}`;
    const { fecha } = localDateTime(game.scheduledDate);
    return game.scheduledDate.getTime() < dayAgo
      ? `${teams} (${fecha}) figura en juego desde esa fecha: probablemente nadie lo cerró. Su resultado no es confiable y ya está sumado.`
      : `${teams} (${fecha}) está en juego: su resultado es provisorio y ya está sumado.`;
  });
}

export function playsOf(game: Game) {
  const events = (game as Game & { events?: Array<Record<string, unknown>> }).events || [];
  return events.filter((event) => PLAY_TYPES.includes(event.type as GameEventType));
}

export function toTorneo(tournament: Tournament, games: Game[], now: Date): Torneo {
  const own = games.filter((game) => idOf(game.tournament) === tournament.id);
  // Son fechas sin hora guardadas en UTC: pasarlas a hora local las correría un día.
  const fechaFin = tournament.endDate.toISOString().slice(0, 10);
  return {
    id: idOf(tournament),
    nombre: tournament.name,
    modalidad: tournament.modality,
    temporada: tournament.season,
    anio: tournament.year,
    estado: ESTADO_TORNEO[tournament.status] || tournament.status,
    formato: tournament.format,
    fechaInicio: tournament.startDate.toISOString().slice(0, 10),
    fechaFin,
    fechaFinSuperada: localDateTime(now).fecha > fechaFin,
    partidos: {
      total: own.length,
      jugados: own.filter((game) => game.status === "completed").length,
      sinResultado: own.filter((game) => isOverdue(game, now)).length,
    },
  };
}

export function toPartido(game: Game, now: Date): Partido {
  const side = (team: unknown, source: Parameters<typeof describeTeamSource>[0]) =>
    team ? { id: idOf(team), nombre: nameOf(team, "Equipo") } : { id: null, nombre: describeTeamSource(source) };
  return {
    id: idOf(game),
    torneo: toRef(game.tournament, "Torneo"),
    division: toRef(game.division, "División"),
    modalidad: modalityOf(game),
    etapa: game.format?.label || game.round || FASE[game.phase] || game.phase,
    semana: game.week ?? null,
    ...localDateTime(game.scheduledDate),
    sede: game.venue.name || null,
    cancha: game.format?.fieldNumber ?? null,
    local: side(game.homeTeam, game.format?.homeSource),
    visitante: side(game.awayTeam, game.format?.awaySource),
    marcador: isPlayed(game) ? { local: game.score.home.total, visitante: game.score.away.total } : null,
    estado: ESTADO[game.status] || game.status,
    sinResultado: isOverdue(game, now),
  };
}

export const modalityOf = (game: Game): Modality =>
  (game.tournament as unknown as Related)?.modality === "tackle" ? "tackle" : "flag";

export const fullName = (player: { firstName?: string; lastName?: string }) =>
  `${player.firstName || ""} ${player.lastName || ""}`.trim();

export function toJugador(player: Player): Jugador {
  const position = (value?: string) => (value && value !== "SIN_DEFINIR" ? value : null);
  return {
    id: idOf(player),
    nombre: fullName(player),
    numero: player.jerseyNumber ?? null,
    posicion: position(player.position) || "Sin definir",
    posicionSecundaria: position(player.secondaryPosition),
  };
}

export function toPuntosPorPeriodo(game: Game) {
  const quarters = { 1: "q1", 2: "q2", 3: "q3", 4: "q4", 5: "overtime" } as const;
  return MODALITY_RULES[modalityOf(game)].periods.flatMap(({ quarter, label }) => {
    const key = quarters[quarter as keyof typeof quarters];
    const [local, visitante] = [game.score.home[key], game.score.away[key]];
    return key === "overtime" && !local && !visitante ? [] : [{ periodo: label, local, visitante }];
  });
}

export function toJugadas(game: Game): Jugada[] {
  const toPlayer = (value: unknown): JugadorDeJugada | null => {
    const player = value as Related | undefined;
    if (!player || typeof player !== "object") return null;
    return { id: idOf(player), nombre: fullName(player), numero: player.jerseyNumber ?? null };
  };
  const present = new Map(
    [...(game.presentPlayers?.home || []), ...(game.presentPlayers?.away || [])].map((player) => [idOf(player), player]),
  );
  const periods = MODALITY_RULES[modalityOf(game)].periods;
  return playsOf(game).map((event) => {
    // `details` y `description` son datos libres: sólo se leen estas dos claves.
    const details = (event.details || {}) as { qb?: unknown; playType?: unknown };
    return {
      periodo: periods.find((period) => period.quarter === event.quarter)?.label || String(event.quarter),
      tiempo: typeof event.time === "string" && /^\d{1,2}:\d{2}$/.test(event.time) ? event.time : null,
      tipo: GAME_EVENT_LABELS[event.type as GameEventType],
      equipo: toRef(event.team, "Equipo"),
      jugador: toPlayer(event.player),
      quarterback: toPlayer(present.get(idOf(details.qb))),
      forma: details.playType === "pass" ? "pase" : details.playType === "run" ? "corrida" : null,
      puntos: Number(event.points || 0),
    };
  });
}

export function toBalance(games: Game[], teamId: string) {
  const result = { jugados: 0, ganados: 0, empatados: 0, perdidos: 0, puntosAFavor: 0, puntosEnContra: 0, diferencia: 0 };
  for (const game of games) {
    const isHome = idOf(game.homeTeam) === teamId;
    const own = isHome ? game.score.home.total : game.score.away.total;
    const rival = isHome ? game.score.away.total : game.score.home.total;
    result.jugados++;
    result[own > rival ? "ganados" : own < rival ? "perdidos" : "empatados"]++;
    result.puntosAFavor += own;
    result.puntosEnContra += rival;
    result.diferencia += own - rival;
  }
  return result;
}
