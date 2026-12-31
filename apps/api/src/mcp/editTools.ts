import { z } from "zod";
import { getPlayoffSlotDefinition, getPlayoffSlotDefinitions, PLAYOFF_SLOT_DEFINITIONS } from "@lufa/contracts/playoff-slots";
import type { McpAccess } from "@lufa/identity-institutional";
import { GameAlreadyPlayedError, type DivisionService, type GameService, type TeamService, type TournamentService } from "@lufa/sports";
import type { Division } from "@lufa/sports/entities/Division";
import type { Game, GamePhase } from "@lufa/sports/entities/Game";
import { GROUPS_PLAYOFFS_FORMAT } from "@lufa/sports/entities/GroupsPlayoffsFormat";
import type { Team } from "@lufa/sports/entities/Team";
import {
  DEFAULT_TOURNAMENT_RULES,
  type PlayoffCriteria,
  type Tournament,
  type TournamentFormat,
  type TournamentStatus,
} from "@lufa/sports/entities/Tournament";
import { Venue } from "@lufa/sports/entities/valueObjects/Venue";
import type { UnplayedGameData } from "@lufa/sports/ports";
import { idOf, isOverdue, isPlayed, localDateTime, toPartido, toTorneo } from "./format";
import { modalidad, output } from "./schemas";
import { createLookups, defineEditTool, findDivision, findOne, id, McpToolError, normalize, type McpTool } from "./toolkit";

/**
 * Lo único que el MCP puede escribir. No hay métodos de equipos, jugadores,
 * Live Match, resultados ni estadísticas: no agregarlos acá.
 */
export interface McpEditServices {
  auditLog: { createAuditLog(data: Record<string, unknown>): Promise<void> };
  divisionService: Pick<DivisionService, "listDivisions">;
  gameService: Pick<GameService, "getGameById" | "listGames" | "createGame" | "editUnplayedGame">;
  teamService: Pick<TeamService, "listTeams">;
  tournamentService: Pick<TournamentService, "listTournaments" | "createTournament" | "updateTournament">;
}

const MAX_GAMES = 20;
const HOUR_MS = 60 * 60 * 1000;

const FORMATO = { liga: "league", playoff: "playoff", torneo: "tournament" } as const satisfies Record<string, TournamentFormat>;
const ELIMINATORIAS = { nfl: "NFL", semifinal: "SEMIFINAL", final_directa: "DIRECT_FINAL" } as const satisfies Record<string, PlayoffCriteria>;
const ESTADO_TORNEO = {
  proximo: "upcoming", activo: "active", finalizado: "completed", cancelado: "cancelled",
} as const satisfies Record<string, TournamentStatus>;
const ESTADO_PARTIDO = { programado: "scheduled", postergado: "postponed", cancelado: "cancelled" } as const;
const FASE = { regular: "regular", playoff: "playoff", final: "final" } as const satisfies Record<string, GamePhase>;

const keysOf = <T extends Record<string, unknown>>(value: T) => Object.keys(value) as [keyof T & string, ...(keyof T & string)[]];
const labelOf = (options: Record<string, string>, value?: string) =>
  Object.keys(options).find((key) => options[key] === value) || value || "sin definir";

const CRUCES = [...new Set(Object.values(PLAYOFF_SLOT_DEFINITIONS).flat().map((slot) => slot.id))] as [string, ...string[]];

const fecha = z.iso.date().describe("AAAA-MM-DD");
const hora = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Usá HH:MM").describe("HH:MM, hora de Uruguay");
const texto = (max: number) => z.string().trim().min(1).max(max);
const lista = (what: string) => z.array(id(what)).min(1).max(60);
const semana = z.number().int().min(1).max(60);
const anio = z.number().int().min(2000).max(2100);
const cruce = z.enum(CRUCES).describe("Casillero del cuadro de playoffs. Define la fase.");
const sede = texto(120).describe("Nombre de la cancha");
const direccion = texto(200).describe("Sólo si la cancha es nueva o cambió de dirección");

/** Uruguay no cambia la hora desde 2015. */
const toDate = (day: string, time: string) => new Date(`${day}T${time}:00-03:00`);
/** Las fechas de torneo se guardan sin hora, en UTC, igual que en el panel. */
const toDay = (day: string) => new Date(`${day}T00:00:00Z`);
const dayOf = (date?: Date) => date?.toISOString().slice(0, 10);
const when = (date: Date) => {
  const local = localDateTime(date);
  return `${local.fecha} ${local.hora}`;
};
const unique = (items: string[]) => [...new Set(items)];

/** `onChange` avisa que hay que descartar las respuestas guardadas del sitio. */
export function createMcpEditTools(
  services: McpEditServices,
  onChange: () => void,
  now: () => Date = () => new Date(),
): McpTool[] {
  const { findTournament, loadTeams } = createLookups(services);

  /** Con el cambio ya hecho, un registro o una caché que fallan no lo convierten en un error. */
  async function changed(
    access: McpAccess,
    entry: { action: string; entityType: "tournament" | "game"; entityId: string; entityLabel: string; summary: string; before?: unknown; after: unknown },
  ) {
    try {
      onChange();
    } catch (error) {
      console.error("[mcp] No se pudo limpiar la caché", error);
    }
    try {
      await services.auditLog.createAuditLog({
        actorId: access.userId,
        actorName: access.userName,
        actorEmail: access.userEmail,
        ...entry,
        metadata: { source: "mcp", client: access.clientName },
      });
    } catch (error) {
      console.error(`[mcp] No se pudo registrar ${entry.action} ${entry.entityId}`, error);
    }
  }

  // --- Torneos ---

  function checkDates({ startDate, endDate, registrationDeadline }: { startDate: Date; endDate: Date; registrationDeadline?: Date }) {
    if (startDate >= endDate) throw new McpToolError("La fecha de inicio tiene que ser anterior a la de fin.");
    if (registrationDeadline && registrationDeadline > startDate) {
      throw new McpToolError("El cierre de inscripción no puede ser posterior al inicio del torneo.");
    }
  }

  const findParticipants = (queries: string[], teams: Team[], divisionOf: (team: Team) => Division | undefined) =>
    queries.map((query) => findOne("el equipo", query, teams, (item) => item.name, (item) => divisionOf(item)?.name || "sin división"));

  /** Las mismas reglas que el servicio, revisadas antes para poder decir qué equipo falla. */
  function checkMembership(teamIds: string[], divisionIds: string[], teams: Team[]) {
    if (!divisionIds.length || !teamIds.length) throw new McpToolError("El torneo necesita al menos una división y un equipo.");
    const outside = teamIds.flatMap((teamId) => {
      const team = teams.find((item) => idOf(item) === teamId);
      return team && divisionIds.includes(idOf(team.division)) ? [] : [team?.name || teamId];
    });
    if (outside.length) throw new McpToolError(`Estos equipos no son de las divisiones del torneo: ${outside.join(", ")}.`);
  }

  async function checkName(name: string, year: number, modality: Tournament["modality"], ownId?: string) {
    const others = await services.tournamentService.listTournaments({ modality, year });
    const same = others.find((item) => idOf(item) !== ownId && normalize(item.name) === normalize(name));
    if (same) throw new McpToolError(`Ya existe el torneo ${same.name} de ${year} (id: ${idOf(same)}).`);
  }

  // --- Partidos ---

  function assertOpen(tournament: Tournament) {
    if (tournament.status === "completed" || tournament.status === "cancelled") {
      throw new McpToolError(`${tournament.name} está ${labelOf(ESTADO_TORNEO, tournament.status)}: no se le pueden cambiar partidos. Primero reabrilo.`);
    }
  }

  async function loadTournamentTeams(tournament: Tournament) {
    const { teams, divisions, divisionOf } = await loadTeams(tournament.modality);
    const participants = teams.filter((team) => tournament.participatingTeams.includes(idOf(team)));
    const own = divisions.filter((division) => tournament.divisions.includes(idOf(division)));
    const findTeam = (query: string) => {
      try {
        return findOne("el equipo", query, participants, (item) => item.name, (item) => divisionOf(item)?.name || "sin división");
      } catch (error) {
        if (error instanceof McpToolError && error.message.startsWith("No encontré")) {
          throw new McpToolError(`"${query}" no participa en ${tournament.name}.`);
        }
        throw error;
      }
    };
    return { divisions: own, findTeam };
  }

  /** Si no dan la dirección, usa la del último partido en esa cancha. */
  function resolveVenue(name: string, address: string | undefined, games: Game[]) {
    if (address) return new Venue(name, address);
    const known = games
      .filter((game) => game.venue.address && normalize(game.venue.name || "") === normalize(name))
      .sort((left, right) => right.scheduledDate.getTime() - left.scheduledDate.getTime())[0];
    if (!known) throw new McpToolError(`No hay partidos anteriores en "${name}": indicá también la dirección.`);
    return new Venue(known.venue.name, known.venue.address);
  }

  function resolvePhase(tournament: Tournament, phase: GamePhase | undefined, slotId: string | null | undefined) {
    if (!slotId) return phase;
    const slot = getPlayoffSlotDefinition(tournament.playoffCriteria, slotId);
    if (!slot) {
      const options = getPlayoffSlotDefinitions(tournament.playoffCriteria).map((item) => `${item.id} (${item.label})`);
      throw new McpToolError(`Ese cruce no existe en ${tournament.name}. Opciones: ${options.join("; ")}.`);
    }
    if (phase && phase !== slot.phase) throw new McpToolError(`El cruce ${slot.id} es de la fase ${slot.phase}.`);
    return slot.phase;
  }

  interface Fixture {
    id?: string;
    tournamentId: string;
    divisionId: string;
    home: { id: string; name: string } | null;
    away: { id: string; name: string } | null;
    date: Date;
    slot?: string | null;
  }

  const toFixture = (game: Game): Fixture => {
    const side = (team: unknown) => (team ? { id: idOf(team), name: (team as { name?: string }).name || "Equipo" } : null);
    return {
      id: idOf(game),
      tournamentId: idOf(game.tournament),
      divisionId: idOf(game.division),
      home: side(game.homeTeam),
      away: side(game.awayTeam),
      date: game.scheduledDate,
      slot: game.playoffSlot,
    };
  };

  /** Rechaza lo que no puede ser y devuelve avisos sobre lo que conviene revisar. */
  function checkFixture(tournament: Tournament, fixture: Fixture, others: Fixture[]): string[] {
    const { home, away, date, slot } = fixture;
    const label = `${home?.name || "Por definir"} - ${away?.name || "Por definir"} (${when(date)})`;
    if (home && home.id === away?.id) throw new McpToolError(`${label}: un equipo no puede jugar contra sí mismo.`);

    const teamIds = (item: Fixture) => [item.home?.id, item.away?.id].filter(Boolean).sort().join();
    const rivals = others.filter((item) => item.id === undefined || item.id !== fixture.id);
    if (home && away && rivals.some((item) => item.date.getTime() === date.getTime() && teamIds(item) === teamIds(fixture))) {
      throw new McpToolError(`${label}: ese partido ya existe.`);
    }
    if (
      slot &&
      rivals.some((item) => item.slot === slot && item.tournamentId === fixture.tournamentId && item.divisionId === fixture.divisionId)
    ) {
      throw new McpToolError(`${label}: el cruce ${slot} ya tiene un partido.`);
    }

    const avisos: string[] = [];
    const day = localDateTime(date).fecha;
    if (date < now()) avisos.push(`${label}: la fecha ya pasó.`);
    if (day < dayOf(tournament.startDate)! || day > dayOf(tournament.endDate)!) {
      avisos.push(`${label}: queda fuera de las fechas del torneo (${dayOf(tournament.startDate)} a ${dayOf(tournament.endDate)}).`);
    }
    for (const team of [home, away]) {
      const clash = team && rivals.find(
        (item) => [item.home?.id, item.away?.id].includes(team.id) && Math.abs(item.date.getTime() - date.getTime()) < HOUR_MS,
      );
      if (clash) avisos.push(`${label}: ${team.name} tiene otro partido a las ${when(clash.date)}.`);
    }
    return avisos;
  }

  const active = (games: Game[]) => games.filter((game) => game.status !== "cancelled").map(toFixture);

  return [
    defineEditTool({
      name: "crear_torneo",
      title: "Crear torneo",
      description:
        "Crea un torneo con divisiones y equipos que ya existen (ver listar_equipos). Queda 'próximo' salvo que se indique otro estado. El formato de grupos y playoffs se arma desde el panel.",
      overwrites: false,
      inputSchema: z.strictObject({
        nombre: texto(120),
        modalidad: modalidad.describe("flag o tackle. Después no se puede cambiar."),
        temporada: texto(60).describe("Por ejemplo Apertura o Clausura"),
        anio: anio.optional().describe("Por defecto, el de la fecha de inicio"),
        fecha_inicio: fecha,
        fecha_fin: fecha,
        cierre_inscripcion: fecha.optional(),
        descripcion: texto(2000).optional(),
        estado: z.enum(["proximo", "activo"]).default("proximo"),
        formato: z.enum(keysOf(FORMATO)).default("liga"),
        eliminatorias: z.enum(keysOf(ELIMINATORIAS)).default("nfl").describe("Cómo se arma el cuadro de playoffs"),
        divisiones: lista("división"),
        equipos: lista("equipo").describe("Equipos participantes"),
      }),
      outputSchema: output.torneoEditado,
      async execute(input, access) {
        const { teams, divisions, divisionOf } = await loadTeams(input.modalidad);
        const divisionIds = unique(input.divisiones.map((query) => idOf(findDivision(query, divisions))));
        const candidates = teams.filter((team) => divisionIds.includes(idOf(team.division)));
        const teamIds = unique(findParticipants(input.equipos, candidates, divisionOf).map(idOf));
        const dates = {
          startDate: toDay(input.fecha_inicio),
          endDate: toDay(input.fecha_fin),
          registrationDeadline: input.cierre_inscripcion ? toDay(input.cierre_inscripcion) : undefined,
        };
        checkDates(dates);
        const year = input.anio ?? dates.startDate.getUTCFullYear();
        await checkName(input.nombre, year, input.modalidad);

        const tournament = await services.tournamentService.createTournament({
          name: input.nombre,
          season: input.temporada,
          year,
          ...dates,
          description: input.descripcion,
          status: ESTADO_TORNEO[input.estado],
          format: FORMATO[input.formato],
          playoffCriteria: ELIMINATORIAS[input.eliminatorias],
          divisions: divisionIds,
          participatingTeams: teamIds,
          rules: DEFAULT_TOURNAMENT_RULES,
          modality: input.modalidad,
        });
        const torneo = toTorneo(tournament, [], now());
        const cambios = [`torneo creado con ${divisionIds.length} división(es) y ${teamIds.length} equipo(s)`];
        await changed(access, {
          action: "tournament.created", entityType: "tournament", entityId: torneo.id, entityLabel: torneo.nombre,
          summary: `Creó el torneo ${torneo.nombre}`, after: torneo,
        });
        return { torneo, cambios, avisos: ["Usa el reglamento estándar del sitio. Si cambia, editalo desde el panel."] };
      },
    }),

    defineEditTool({
      name: "editar_torneo",
      title: "Editar torneo",
      description:
        "Cambia sólo los datos indicados de un torneo: nombre, fechas, estado, formato, o qué divisiones y equipos existentes participan. No se puede sacar un equipo que ya tiene partidos.",
      overwrites: true,
      inputSchema: z.strictObject({
        torneo: id("torneo"),
        modalidad: modalidad.optional().describe("Sólo para distinguir torneos con el mismo nombre"),
        nombre: texto(120).optional(),
        temporada: texto(60).optional(),
        anio: anio.optional(),
        fecha_inicio: fecha.optional(),
        fecha_fin: fecha.optional(),
        cierre_inscripcion: fecha.optional(),
        descripcion: texto(2000).optional(),
        estado: z.enum(keysOf(ESTADO_TORNEO)).optional(),
        formato: z.enum(keysOf(FORMATO)).optional(),
        eliminatorias: z.enum(keysOf(ELIMINATORIAS)).optional(),
        agregar_divisiones: lista("división").optional(),
        quitar_divisiones: lista("división").optional(),
        agregar_equipos: lista("equipo").optional(),
        quitar_equipos: lista("equipo").optional(),
      }),
      outputSchema: output.torneoEditado,
      async execute(input, access) {
        const tournament = await findTournament(input.torneo, input.modalidad);
        const tournamentId = idOf(tournament);
        const isGroups = tournament.format === GROUPS_PLAYOFFS_FORMAT;
        const membership = [input.agregar_divisiones, input.quitar_divisiones, input.agregar_equipos, input.quitar_equipos].some(Boolean);
        if (isGroups && (membership || input.formato || input.eliminatorias)) {
          throw new McpToolError("Este torneo es de grupos y playoffs: sus equipos y su formato se cambian desde el panel.");
        }

        const games = await services.gameService.listGames({ tournament: tournamentId });
        const data: Parameters<TournamentService["updateTournament"]>[1] = {};
        const cambios: string[] = [];
        const avisos: string[] = [];
        const set = <K extends keyof typeof data>(key: K, value: (typeof data)[K], label: string, before: string, after: string) => {
          if (before === after) return;
          data[key] = value;
          cambios.push(`${label}: ${before} → ${after}`);
        };
        if (input.nombre) set("name", input.nombre, "nombre", tournament.name, input.nombre);
        if (input.temporada) set("season", input.temporada, "temporada", tournament.season, input.temporada);
        if (input.anio) set("year", input.anio, "año", String(tournament.year), String(input.anio));
        const setDay = (key: "startDate" | "endDate" | "registrationDeadline", label: string, value?: string) => {
          if (value) set(key, toDay(value), label, dayOf(tournament[key]) || "sin definir", value);
        };
        setDay("startDate", "inicio", input.fecha_inicio);
        setDay("endDate", "fin", input.fecha_fin);
        setDay("registrationDeadline", "cierre de inscripción", input.cierre_inscripcion);
        if (input.descripcion && input.descripcion !== tournament.description) {
          data.description = input.descripcion;
          cambios.push("descripción actualizada");
        }
        if (input.estado) set("status", ESTADO_TORNEO[input.estado], "estado", labelOf(ESTADO_TORNEO, tournament.status), input.estado);
        if (input.formato) set("format", FORMATO[input.formato], "formato", labelOf(FORMATO, tournament.format), input.formato);
        if (input.eliminatorias) {
          set("playoffCriteria", ELIMINATORIAS[input.eliminatorias], "eliminatorias", labelOf(ELIMINATORIAS, tournament.playoffCriteria), input.eliminatorias);
        }

        if (membership) {
          const { teams, divisions, divisionOf } = await loadTeams(tournament.modality);
          const divisionIds = new Set(tournament.divisions);
          const teamIds = new Set(tournament.participatingTeams);
          const pick = (queries: string[] | undefined) => (queries || []).map((query) => findDivision(query, divisions));
          const edit = (ids: Set<string>, added: Array<Division | Team>, removed: Array<Division | Team>, noun: string) => {
            const enter = added.filter((item) => !ids.has(idOf(item)));
            const leave = removed.filter((item) => ids.has(idOf(item)));
            for (const item of enter) ids.add(idOf(item));
            for (const item of leave) ids.delete(idOf(item));
            if (enter.length) cambios.push(`${noun} agregados: ${enter.map((item) => item.name).join(", ")}`);
            if (leave.length) cambios.push(`${noun} quitados: ${leave.map((item) => item.name).join(", ")}`);
            return leave;
          };
          const outDivisions = edit(divisionIds, pick(input.agregar_divisiones), pick(input.quitar_divisiones), "divisiones");
          const candidates = teams.filter((team) => divisionIds.has(idOf(team.division)));
          const current = teams.filter((team) => tournament.participatingTeams.includes(idOf(team)));
          const outTeams = edit(
            teamIds,
            findParticipants(input.agregar_equipos || [], candidates, divisionOf),
            findParticipants(input.quitar_equipos || [], current, divisionOf),
            "equipos",
          );
          const used = [
            ...outDivisions.filter((item) => games.some((game) => idOf(game.division) === idOf(item))),
            ...outTeams.filter((item) => games.some((game) => [idOf(game.homeTeam), idOf(game.awayTeam)].includes(idOf(item)))),
          ];
          if (used.length) throw new McpToolError(`No se pueden quitar porque tienen partidos en el torneo: ${used.map((item) => item.name).join(", ")}.`);
          checkMembership([...teamIds], [...divisionIds], teams);
          data.divisions = [...divisionIds];
          data.participatingTeams = [...teamIds];
        }

        const before = toTorneo(tournament, games, now());
        if (!cambios.length) return { torneo: before, cambios, avisos: ["No había nada para cambiar."] };
        checkDates({ ...tournament, ...data });
        if (data.name || data.year) {
          await checkName(data.name || tournament.name, data.year || tournament.year, tournament.modality, tournamentId);
        }
        if (data.playoffCriteria) {
          const lost = games.filter((game) => game.playoffSlot && game.status !== "cancelled" && !getPlayoffSlotDefinition(data.playoffCriteria, game.playoffSlot));
          if (lost.length) avisos.push(`${lost.length} partido(s) usan un cruce que no existe en las nuevas eliminatorias y no van a verse en el cuadro.`);
        }
        if (data.status === "completed" || data.status === "cancelled") {
          const pending = games.filter((game) => game.status !== "completed" && game.status !== "cancelled").length;
          if (pending) avisos.push(`Quedan ${pending} partido(s) sin terminar.`);
        }

        const updated = await services.tournamentService.updateTournament(tournamentId, data);
        const torneo = toTorneo(updated, games, now());
        const overdue = games.filter((game) => isOverdue(game, now())).length;
        if (data.status === "active" && overdue) avisos.push(`${overdue} partido(s) con fecha pasada no tienen resultado.`);
        await changed(access, {
          action: "tournament.updated", entityType: "tournament", entityId: torneo.id, entityLabel: torneo.nombre,
          summary: `Editó el torneo ${torneo.nombre}: ${cambios.join("; ")}`, before, after: torneo,
        });
        return { torneo, cambios, avisos };
      },
    }),

    defineEditTool({
      name: "crear_partidos",
      title: "Crear partidos",
      description: `Crea de 1 a ${MAX_GAMES} partidos de un torneo, por ejemplo una fecha completa. Revisa todos antes de crear el primero. Los equipos tienen que participar en el torneo; en playoffs se pueden dejar por definir. Quedan programados y sin jueces.`,
      overwrites: false,
      inputSchema: z.strictObject({
        torneo: id("torneo"),
        modalidad: modalidad.optional().describe("Sólo para distinguir torneos con el mismo nombre"),
        partidos: z
          .array(
            z.strictObject({
              fecha,
              hora,
              local: id("equipo").optional(),
              visitante: id("equipo").optional(),
              division: id("división").optional().describe("Sólo hace falta si los equipos están por definir"),
              sede,
              direccion: direccion.optional(),
              fase: z.enum(keysOf(FASE)).optional().describe("Por defecto regular"),
              cruce: cruce.optional(),
              semana: semana.optional(),
              ronda: texto(60).optional().describe("Texto libre, por ejemplo Fecha 3"),
            }),
          )
          .min(1)
          .max(MAX_GAMES),
      }),
      outputSchema: output.partidosCreados,
      async execute(input, access) {
        const tournament = await findTournament(input.torneo, input.modalidad);
        assertOpen(tournament);
        if (tournament.format === GROUPS_PLAYOFFS_FORMAT) {
          throw new McpToolError("Este torneo es de grupos y playoffs: su fixture se arma desde el panel. Acá sólo podés reprogramar partidos.");
        }
        const tournamentId = idOf(tournament);
        const [{ divisions, findTeam }, allGames] = await Promise.all([
          loadTournamentTeams(tournament),
          services.gameService.listGames({ modality: tournament.modality }),
        ]);

        const fixtures = active(allGames);
        const avisos: string[] = [];
        const planned = input.partidos.map((item) => {
          const home = item.local ? findTeam(item.local) : null;
          const away = item.visitante ? findTeam(item.visitante) : null;
          const phase = resolvePhase(tournament, item.fase, item.cruce) || "regular";
          if (phase === "regular" && (!home || !away)) throw new McpToolError("Un partido de fase regular necesita los dos equipos.");
          const team = home || away;
          const divisionId = item.division
            ? idOf(findDivision(item.division, divisions))
            : team ? idOf(team.division) : divisions.length === 1 ? idOf(divisions[0]) : null;
          if (!divisionId) throw new McpToolError("Indicá la división de los partidos con equipos por definir.");
          const stranger = [home, away].find((side) => side && idOf(side.division) !== divisionId);
          if (stranger) throw new McpToolError(`${stranger.name} es de otra división.`);

          const fixture: Fixture = {
            tournamentId,
            divisionId,
            home: home && { id: idOf(home), name: home.name },
            away: away && { id: idOf(away), name: away.name },
            date: toDate(item.fecha, item.hora),
            slot: item.cruce,
          };
          avisos.push(...checkFixture(tournament, fixture, fixtures));
          // El siguiente de la lista también se compara con éste.
          fixtures.push(fixture);
          return {
            tournament: tournamentId,
            division: divisionId,
            homeTeam: fixture.home?.id ?? null,
            awayTeam: fixture.away?.id ?? null,
            venue: resolveVenue(item.sede, item.direccion, allGames),
            scheduledDate: fixture.date,
            phase,
            playoffSlot: item.cruce,
            week: item.semana,
            round: item.ronda,
          };
        });

        const partidos: ReturnType<typeof toPartido>[] = [];
        for (const item of planned) {
          let game: Game;
          try {
            game = await services.gameService.createGame(item);
          } catch (error) {
            if (!partidos.length) throw error;
            console.error("[mcp] crear_partidos", error);
            const left = planned.length - partidos.length;
            avisos.unshift(`Se crearon ${partidos.length} partidos y ${left} quedaron sin confirmar por un error. Consultá el fixture antes de repetir los que falten.`);
            break;
          }
          const partido = toPartido(game, now());
          partidos.push(partido);
          const label = `${partido.local.nombre} - ${partido.visitante.nombre}`;
          await changed(access, {
            action: "game.created", entityType: "game", entityId: partido.id, entityLabel: label,
            summary: `Creó el partido ${label} de ${tournament.name} (${when(game.scheduledDate)})`, after: partido,
          });
        }
        return { partidos, avisos };
      },
    }),

    defineEditTool({
      name: "editar_partido",
      title: "Editar partido",
      description:
        "Reprograma, cambia de cancha, posterga, cancela o corrige un partido que no empezó. Cambia sólo los datos indicados. No carga resultados ni toca partidos en juego o finalizados.",
      overwrites: true,
      inputSchema: z.strictObject({
        partido_id: texto(100).describe("id que devuelve listar_partidos"),
        fecha: fecha.optional(),
        hora: hora.optional(),
        sede: sede.optional(),
        direccion: direccion.optional(),
        estado: z.enum(keysOf(ESTADO_PARTIDO)).optional(),
        local: id("equipo").nullable().optional().describe("Equipo del torneo, o null para dejarlo por definir en playoffs"),
        visitante: id("equipo").nullable().optional().describe("Equipo del torneo, o null para dejarlo por definir en playoffs"),
        fase: z.enum(keysOf(FASE)).optional(),
        cruce: cruce.nullable().optional(),
        semana: semana.nullable().optional(),
        ronda: texto(60).nullable().optional(),
      }),
      outputSchema: output.partidoEditado,
      async execute(input, access) {
        const game = await services.gameService.getGameById(input.partido_id);
        if (!game) throw new McpToolError("No encontré ese partido.");
        const played = () => new McpToolError("Ese partido ya empezó o terminó: sólo se puede corregir desde el panel.");
        if (isPlayed(game)) throw played();
        const tournament = await findTournament(idOf(game.tournament));
        assertOpen(tournament);
        const editsBracket = [input.local, input.visitante, input.fase, input.cruce].some((value) => value !== undefined);
        if ((game.format || tournament.format === GROUPS_PLAYOFFS_FORMAT) && editsBracket) {
          throw new McpToolError("En un torneo de grupos y playoffs los equipos y cruces se cambian desde el panel.");
        }

        const [{ findTeam }, allGames] = await Promise.all([
          loadTournamentTeams(tournament),
          services.gameService.listGames({ modality: tournament.modality }),
        ]);
        const current = toFixture(game);
        const next: Fixture = { ...current };
        const data: UnplayedGameData = {};
        const cambios: string[] = [];
        const note = (label: string, before: unknown, after: unknown) => cambios.push(`${label}: ${before ?? "sin definir"} → ${after ?? "sin definir"}`);

        if (input.fecha || input.hora) {
          const local = localDateTime(game.scheduledDate);
          next.date = toDate(input.fecha || local.fecha, input.hora || local.hora);
          if (when(next.date) !== when(game.scheduledDate)) {
            data.scheduledDate = next.date;
            note("fecha", when(game.scheduledDate), when(next.date));
          }
        }
        if (input.sede || input.direccion) {
          const venue = input.sede && normalize(input.sede) !== normalize(game.venue.name || "")
            ? resolveVenue(input.sede, input.direccion, allGames)
            : new Venue(input.sede || game.venue.name, input.direccion || game.venue.address);
          if (venue.name !== game.venue.name) note("sede", game.venue.name, venue.name);
          else if (venue.address !== game.venue.address) cambios.push("dirección actualizada");
          if (venue.name !== game.venue.name || venue.address !== game.venue.address) data.venue = venue;
        }
        for (const [key, field, side, label] of [
          ["local", "homeTeam", "home", "local"],
          ["visitante", "awayTeam", "away", "visitante"],
        ] as const) {
          const query = input[key];
          if (query === undefined) continue;
          const team = query === null ? null : findTeam(query);
          if (team && idOf(team.division) !== current.divisionId) throw new McpToolError(`${team.name} es de otra división.`);
          if ((team ? idOf(team) : null) === (current[side]?.id ?? null)) continue;
          next[side] = team && { id: idOf(team), name: team.name };
          data[field] = next[side]?.id ?? null;
          note(label, current[side]?.name, team?.name);
        }

        const slotChanges = input.cruce !== undefined && (input.cruce ?? null) !== (game.playoffSlot ?? null);
        const phase = resolvePhase(tournament, input.fase, input.cruce) || game.phase;
        if (phase !== game.phase) {
          data.phase = phase;
          note("fase", game.phase, phase);
          // El casillero anterior era de la fase que se deja.
          if (input.cruce === undefined && game.playoffSlot) next.slot = data.playoffSlot = null;
        }
        if (slotChanges) {
          next.slot = data.playoffSlot = input.cruce ?? null;
          note("cruce", game.playoffSlot, input.cruce);
        }
        if (phase === "regular" && (!next.home || !next.away) && (data.phase || "homeTeam" in data || "awayTeam" in data)) {
          throw new McpToolError("Un partido de fase regular necesita los dos equipos.");
        }
        if (input.semana !== undefined && input.semana !== (game.week ?? null)) {
          data.week = input.semana;
          note("semana", game.week, input.semana);
        }
        if (input.ronda !== undefined && input.ronda !== (game.round || null)) {
          data.round = input.ronda;
          note("ronda", game.round || null, input.ronda);
        }
        if (input.estado && ESTADO_PARTIDO[input.estado] !== game.status) {
          data.status = ESTADO_PARTIDO[input.estado];
          note("estado", labelOf(ESTADO_PARTIDO, game.status), input.estado);
        }

        const before = toPartido(game, now());
        if (!cambios.length) return { partido: before, cambios, avisos: ["No había nada para cambiar."] };

        const status = data.status || game.status;
        // Cancelar siempre se puede: libera el horario y el cruce.
        const avisos = status === "cancelled" ? [] : checkFixture(tournament, next, active(allGames));
        if (status === "postponed" && data.scheduledDate) {
          avisos.push("Sigue postergado. Si la nueva fecha está confirmada, pasalo a programado.");
        }
        if (status === "cancelled" && !data.status) avisos.push("Este partido sigue cancelado.");

        let updated: Game;
        try {
          updated = await services.gameService.editUnplayedGame(idOf(game), data);
        } catch (error) {
          if (error instanceof GameAlreadyPlayedError) throw played();
          throw error;
        }
        const partido = toPartido(updated, now());
        const label = `${partido.local.nombre} - ${partido.visitante.nombre}`;
        await changed(access, {
          action: "game.updated", entityType: "game", entityId: partido.id, entityLabel: label,
          summary: `Editó el partido ${label} de ${tournament.name}: ${cambios.join("; ")}`, before, after: partido,
        });
        return { partido, cambios, avisos };
      },
    }),
  ];
}
