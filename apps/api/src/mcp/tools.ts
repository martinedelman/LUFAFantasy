import { z } from "zod";
import type { GameEventType } from "@lufa/contracts/game-events";
import type {
  AnalyticsService,
  DivisionService,
  GameService,
  PlayerService,
  StandingService,
  TeamService,
  TournamentBracketService,
  TournamentService,
} from "@lufa/sports";
import type { Division } from "@lufa/sports/entities/Division";
import type { Game } from "@lufa/sports/entities/Game";
import { GROUPS_PLAYOFFS_FORMAT } from "@lufa/sports/entities/GroupsPlayoffsFormat";
import { MODALITIES, type Modality } from "@lufa/sports/entities/Modality";
import type { Player } from "@lufa/sports/entities/Player";
import type { Team } from "@lufa/sports/entities/Team";
import {
  avisosEnJuego,
  fullName,
  idOf,
  isOverdue,
  isPlayed,
  localDateTime,
  PLAY_TYPES,
  playsOf,
  toBalance,
  toJugadas,
  toJugador,
  toPartido,
  toPuntosPorPeriodo,
  toRef,
  toTorneo,
} from "./format";
import { modalidad, output } from "./schemas";

/** Sólo métodos de lectura: el MCP no puede llamar a nada que escriba. */
export interface McpServices {
  analyticsService: Pick<AnalyticsService, "query">;
  divisionService: Pick<DivisionService, "listDivisions">;
  gameService: Pick<GameService, "getGameById" | "listGames">;
  playerService: Pick<PlayerService, "listPlayers">;
  standingService: Pick<StandingService, "readStandings">;
  teamService: Pick<TeamService, "listTeams">;
  tournamentBracketService: Pick<TournamentBracketService, "getView">;
  tournamentService: Pick<TournamentService, "listTournaments">;
}

/** Error con un mensaje pensado para quien usa la herramienta. */
export class McpToolError extends Error {}

export interface McpTool {
  name: string;
  title: string;
  description: string;
  inputSchema: z.ZodObject;
  outputSchema: z.ZodObject;
  annotations: { readOnlyHint: true; openWorldHint: false };
  run(input: unknown): Promise<Record<string, unknown>>;
}

function defineTool<I extends z.ZodObject, O extends z.ZodObject>(definition: {
  name: string;
  title: string;
  description: string;
  inputSchema: I;
  outputSchema: O;
  execute(input: z.output<I>): Promise<z.input<O>>;
}): McpTool {
  const { execute, ...tool } = definition;
  return {
    ...tool,
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run(raw) {
      const input = tool.inputSchema.safeParse(raw ?? {});
      if (!input.success) throw new McpToolError(`Parámetros inválidos: ${z.prettifyError(input.error)}`);
      try {
        // El esquema estricto es la última barrera: un campo de más corta la respuesta.
        return tool.outputSchema.parse(await execute(input.data)) as Record<string, unknown>;
      } catch (error) {
        if (error instanceof McpToolError) throw error;
        console.error(`[mcp] ${tool.name}`, error);
        throw new McpToolError("No se pudo completar la consulta.");
      }
    },
  };
}

const normalize = (value: string) =>
  value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Busca por id, nombre exacto o parte del nombre. Si hay más de uno pide precisar en vez de elegir. */
function findOne<T>(kind: string, query: string, items: T[], name: (item: T) => string, detail: (item: T) => string): T {
  const byId = items.find((item) => idOf(item) === query);
  if (byId) return byId;
  const needle = normalize(query);
  const exact = items.filter((item) => normalize(name(item)) === needle);
  const matches = exact.length ? exact : items.filter((item) => normalize(name(item)).includes(needle));
  if (matches.length === 1) return matches[0];
  if (!matches.length) throw new McpToolError(`No encontré ${kind} "${query}".`);
  const options = matches.slice(0, 10).map((item) => `${name(item)} (${detail(item)}, id: ${idOf(item)})`);
  throw new McpToolError(`Hay más de un resultado para "${query}". Repetí la consulta con el id: ${options.join("; ")}.`);
}

const isActiveRoster = (player: Player) => player.status !== "inactive" && player.status !== "pre_approved";
const byDate = (left: Game, right: Game) => left.scheduledDate.getTime() - right.scheduledDate.getTime();

const id = (what: string) => z.string().trim().min(2).max(100).describe(`Nombre o id de ${what}`);
const modalidadInput = modalidad.optional().describe("flag o tackle. Algunos equipos existen en las dos.");
const day = z.iso.date().optional();

/** Jugadas del ataque: en ellas el equipo del evento es el del quarterback. En las demás es el rival. */
const OFFENSIVE: readonly GameEventType[] = ["touchdown", "extra_point", "two_point_conversion"];
const DIMENSIONS = {
  jugador: "player",
  equipo: "team",
  tipo_de_jugada: "event_type",
  torneo: "tournament",
  fase: "phase",
  semana: "week",
} as const;

export function createMcpTools(services: McpServices, now: () => Date = () => new Date()): McpTool[] {
  const findTournament = async (query: string, modality?: Modality) =>
    findOne(
      "el torneo",
      query,
      await services.tournamentService.listTournaments(modality ? { modality } : {}),
      (item) => item.name,
      (item) => `${item.modality}, ${item.year}`,
    );

  const loadTeams = async (modality?: Modality) => {
    const [teams, divisions] = await Promise.all([
      services.teamService.listTeams(modality ? { modality } : {}),
      services.divisionService.listDivisions(modality ? { modality } : {}),
    ]);
    const divisionById = new Map(divisions.map((division) => [idOf(division), division]));
    return { teams, divisionOf: (team: Team) => divisionById.get(idOf(team.division)) };
  };

  const findTeam = async (query: string, modality?: Modality) => {
    const { teams, divisionOf } = await loadTeams(modality);
    const team = findOne("el equipo", query, teams, (item) => item.name, (item) => {
      const division = divisionOf(item);
      return `${division?.modality}, ${division?.name}`;
    });
    const division = divisionOf(team);
    if (!division) throw new Error("El equipo no tiene división");
    return { team, division };
  };

  const toDivision = (division: Division) => ({ id: idOf(division), nombre: division.name, categoria: division.category });

  return [
    defineTool({
      name: "listar_torneos",
      title: "Listar torneos",
      description:
        "Torneos de LUFA con fechas y avance. Mirá fechaFinSuperada y partidos.sinResultado: un torneo puede seguir 'activo' después de terminar.",
      inputSchema: z.strictObject({ modalidad: modalidadInput, anio: z.number().int().min(2000).max(2100).optional() }),
      outputSchema: output.listarTorneos,
      async execute(input) {
        const [tournaments, games] = await Promise.all([
          services.tournamentService.listTournaments({ modality: input.modalidad, year: input.anio }),
          services.gameService.listGames({ modality: input.modalidad }),
        ]);
        return {
          torneos: [...tournaments]
            .sort((left, right) => right.startDate.getTime() - left.startDate.getTime())
            .map((tournament) => toTorneo(tournament, games, now())),
        };
      },
    }),

    defineTool({
      name: "ver_torneo",
      title: "Ver torneo",
      description: "Divisiones, equipos participantes, partidos de eliminatorias y posiciones finales de un torneo.",
      inputSchema: z.strictObject({ torneo: id("torneo"), modalidad: modalidadInput }),
      outputSchema: output.verTorneo,
      async execute(input) {
        const tournament = await findTournament(input.torneo, input.modalidad);
        const tournamentId = idOf(tournament);
        const [games, { teams }, divisions, bracket] = await Promise.all([
          services.gameService.listGames({ tournament: tournamentId }),
          loadTeams(tournament.modality),
          services.divisionService.listDivisions({ modality: tournament.modality }),
          tournament.format === GROUPS_PLAYOFFS_FORMAT ? services.tournamentBracketService.getView(tournamentId) : null,
        ]);
        const teamName = new Map(teams.map((team) => [idOf(team), team.name]));
        const toTeamRef = (teamId: string) => ({ id: teamId, nombre: teamName.get(teamId) || "Equipo" });

        const final = games.find((game) => game.phase === "final" && game.status === "completed");
        const finalPositions = () => {
          if (bracket) {
            return bracket.finalPositions.flatMap(({ position, teamId }) =>
              teamId ? [{ posicion: position, equipo: toTeamRef(teamId) }] : [],
            );
          }
          if (!final || final.score.home.total === final.score.away.total) return [];
          const sides = [final.homeTeam, final.awayTeam];
          if (final.score.home.total < final.score.away.total) sides.reverse();
          return sides.map((team, index) => ({ posicion: index + 1, equipo: toRef(team, "Equipo") }));
        };

        const formatTeam = new Map(bracket?.teams.map((team) => [team.teamId, team]));
        return {
          torneo: toTorneo(tournament, games, now()),
          divisiones: divisions.filter((division) => tournament.divisions.includes(idOf(division))).map(toDivision),
          equipos: tournament.participatingTeams.map((teamId) => ({
            ...toTeamRef(teamId),
            grupo: formatTeam.get(teamId)?.groupCode ?? null,
            invitado: formatTeam.get(teamId)?.isGuest ?? false,
          })),
          eliminatorias: games.filter((game) => game.phase !== "regular").sort(byDate).map((game) => toPartido(game, now())),
          posicionesFinales: finalPositions(),
        };
      },
    }),

    defineTool({
      name: "listar_partidos",
      title: "Listar partidos",
      description:
        "Fixture y resultados, en hora de Uruguay. 'sin_resultado' son partidos programados cuya fecha ya pasó: no asumas que se jugaron.",
      inputSchema: z.strictObject({
        torneo: id("torneo").optional(),
        equipo: id("equipo").optional(),
        modalidad: modalidadInput,
        estado: z.enum(["todos", "jugados", "proximos", "sin_resultado"]).default("todos"),
        desde: day.describe("AAAA-MM-DD, inclusive"),
        hasta: day.describe("AAAA-MM-DD, inclusive"),
        limite: z.number().int().min(1).max(50).default(20),
        pagina: z.number().int().min(1).default(1),
      }),
      outputSchema: output.listarPartidos,
      async execute(input) {
        const tournament = input.torneo ? await findTournament(input.torneo, input.modalidad) : null;
        const modality = tournament?.modality ?? input.modalidad;
        const team = input.equipo ? (await findTeam(input.equipo, modality)).team : null;
        const current = now();
        const matches = (
          await services.gameService.listGames({
            tournament: tournament ? idOf(tournament) : undefined,
            team: team ? idOf(team) : undefined,
            modality,
          })
        ).filter((game) => {
          const { fecha } = localDateTime(game.scheduledDate);
          if ((input.desde && fecha < input.desde) || (input.hasta && fecha > input.hasta)) return false;
          if (input.estado === "jugados") return isPlayed(game);
          if (input.estado === "sin_resultado") return isOverdue(game, current);
          if (input.estado === "proximos") {
            return ["scheduled", "postponed"].includes(game.status) && game.scheduledDate >= current;
          }
          return true;
        });
        matches.sort(input.estado === "proximos" ? byDate : (left, right) => byDate(right, left));
        const start = (input.pagina - 1) * input.limite;
        return {
          total: matches.length,
          pagina: input.pagina,
          hayMas: start + input.limite < matches.length,
          partidos: matches.slice(start, start + input.limite).map((game) => toPartido(game, current)),
        };
      },
    }),

    defineTool({
      name: "ver_partido",
      title: "Ver partido",
      description: "Resultado por período y jugadas de un partido. El id sale de listar_partidos.",
      inputSchema: z.strictObject({ partido_id: z.string().trim().min(1).max(100) }),
      outputSchema: output.verPartido,
      async execute(input) {
        const game = await services.gameService.getGameById(input.partido_id);
        if (!game) throw new McpToolError("No encontré ese partido.");
        const jugadas = toJugadas(game);
        return {
          partido: toPartido(game, now()),
          puntosPorPeriodo: isPlayed(game) ? toPuntosPorPeriodo(game) : [],
          jugadasRegistradas: jugadas.length > 0,
          jugadas,
          avisos: [
            ...avisosEnJuego([game], now()),
            ...(game.status === "completed" && !jugadas.length
              ? ["Este partido tiene resultado, pero no se registraron sus jugadas ni quién anotó."]
              : []),
          ],
        };
      },
    }),

    defineTool({
      name: "tabla_posiciones",
      title: "Tabla de posiciones",
      description:
        "Posiciones de la fase regular, con los desempates oficiales. Devuelve una tabla por división, o por grupo si el torneo tiene grupos. Para el campeón usá ver_torneo. Leé avisos: puede sumar partidos sin cerrar.",
      inputSchema: z.strictObject({ torneo: id("torneo"), modalidad: modalidadInput }),
      outputSchema: output.tablaPosiciones,
      async execute(input) {
        const tournament = await findTournament(input.torneo, input.modalidad);
        const base = { torneo: { id: idOf(tournament), nombre: tournament.name }, modalidad: tournament.modality };
        const games = await services.gameService.listGames({ tournament: idOf(tournament), phase: "regular" });
        // Los grupos sólo suman partidos finalizados; las demás tablas, también los que están en juego.
        const grouped = tournament.format === GROUPS_PLAYOFFS_FORMAT;
        const sinJugar = games.some((game) => (grouped ? game.status === "completed" : isPlayed(game)))
          ? []
          : ["Todavía no hay partidos jugados: el orden de la tabla no indica posiciones."];

        if (grouped) {
          const view = await services.tournamentBracketService.getView(idOf(tournament));
          const names = new Map(view.teams.map((team) => [team.teamId, team.name]));
          type Row = { teamId: string; played: number; wins: number; ties: number; losses: number; pointsFor: number; pointsAgainst: number };
          const toRow = (row: Row) => ({
            equipo: { id: row.teamId, nombre: names.get(row.teamId) || "Equipo" },
            jugados: row.played,
            ganados: row.wins,
            empatados: row.ties,
            perdidos: row.losses,
            puntosAFavor: row.pointsFor,
            puntosEnContra: row.pointsAgainst,
            diferencia: row.pointsFor - row.pointsAgainst,
          });
          return {
            ...base,
            tablas: view.groups.map((group) => ({
              nombre: `Grupo ${group.group}`,
              completa: group.complete,
              filas: group.rows.map((row) => ({ posicion: row.position, ...toRow(row) })),
            })),
            invitados: view.guests.map(toRow),
            avisos: sinJugar,
          };
        }

        const [{ teams }, divisions] = await Promise.all([
          loadTeams(tournament.modality),
          services.divisionService.listDivisions({ modality: tournament.modality }),
        ]);
        const names = new Map(teams.map((team) => [idOf(team), team.name]));
        const tablas = await Promise.all(
          divisions
            .filter((division) => tournament.divisions.includes(idOf(division)))
            .map(async (division) => {
              const own = games.filter((game) => idOf(game.division) === idOf(division) && game.status !== "cancelled");
              const standings = await services.standingService.readStandings(idOf(tournament), idOf(division));
              return {
                nombre: division.name,
                completa: own.length > 0 && own.every((game) => game.status === "completed"),
                filas: standings.map((row) => ({
                  posicion: row.position,
                  equipo: { id: idOf(row.team), nombre: names.get(idOf(row.team)) || "Equipo" },
                  jugados: row.wins + row.losses + row.ties,
                  ganados: row.wins,
                  empatados: row.ties,
                  perdidos: row.losses,
                  puntosAFavor: row.pointsFor,
                  puntosEnContra: row.pointsAgainst,
                  diferencia: row.pointsFor - row.pointsAgainst,
                })),
              };
            }),
        );
        return { ...base, tablas, invitados: [], avisos: [...sinJugar, ...avisosEnJuego(games, now())] };
      },
    }),

    defineTool({
      name: "ver_equipo",
      title: "Ver equipo",
      description:
        "Plantel, balance por torneo (sólo partidos finalizados, incluye eliminatorias) y partidos recientes y próximos de un equipo.",
      inputSchema: z.strictObject({ equipo: id("equipo"), modalidad: modalidadInput }),
      outputSchema: output.verEquipo,
      async execute(input) {
        const { team, division } = await findTeam(input.equipo, input.modalidad);
        const teamId = idOf(team);
        const [players, games] = await Promise.all([
          // Suma el equipo principal y las membresías: team.players por sí solo está incompleto.
          services.playerService.listPlayers({ team: teamId, modality: division.modality }),
          services.gameService.listGames({ team: teamId }),
        ]);
        const current = now();
        const completed = games.filter((game) => game.status === "completed").sort(byDate);
        const upcoming = games
          .filter((game) => ["scheduled", "postponed"].includes(game.status) && game.scheduledDate >= current)
          .sort(byDate);
        const tournaments = new Map(completed.map((game) => [idOf(game.tournament), toRef(game.tournament, "Torneo")]));
        return {
          equipo: {
            id: teamId,
            nombre: team.name,
            nombreCorto: team.shortName ?? null,
            modalidad: division.modality,
            division: toDivision(division),
          },
          plantel: players.filter(isActiveRoster).map(toJugador),
          torneos: [...tournaments.values()].map((tournament) => ({
            torneo: tournament,
            ...toBalance(completed.filter((game) => idOf(game.tournament) === tournament.id), teamId),
          })),
          ultimosPartidos: completed.slice(-5).reverse().map((game) => toPartido(game, current)),
          proximosPartidos: upcoming.slice(0, 5).map((game) => toPartido(game, current)),
        };
      },
    }),

    defineTool({
      name: "buscar_jugadores",
      title: "Buscar jugadores",
      description:
        "Busca jugadores por nombre y devuelve equipos, número y posición en cada modalidad. No hay datos de contacto, edad ni salud.",
      inputSchema: z.strictObject({
        nombre: z.string().trim().min(2).max(80),
        modalidad: modalidadInput,
        limite: z.number().int().min(1).max(50).default(20),
      }),
      outputSchema: output.buscarJugadores,
      async execute(input) {
        const words = normalize(input.nombre).split(" ");
        const found = await Promise.all(
          (input.modalidad ? [input.modalidad] : MODALITIES).map(async (modality) => {
            // Se filtra acá y no en SQL para ignorar tildes y aceptar "nombre apellido"; son unos cientos de filas.
            const [players, { teams }] = await Promise.all([
              services.playerService.listPlayers({ modality }),
              loadTeams(modality),
            ]);
            return players
              .filter((player) => player.status !== "pre_approved")
              .filter((player) => words.every((word) => normalize(fullName(player)).includes(word)))
              .map((player) => ({
                ...toJugador(player),
                modalidad: modality,
                equipos: teams
                  .filter((team) => idOf(team) === idOf(player.team) || team.players.includes(idOf(player)))
                  .map((team) => ({ id: idOf(team), nombre: team.name })),
              }));
          }),
        );
        const jugadores = found.flat().sort((left, right) => left.nombre.localeCompare(right.nombre, "es"));
        return { total: jugadores.length, jugadores: jugadores.slice(0, input.limite) };
      },
    }),

    defineTool({
      name: "consultar_estadisticas",
      title: "Consultar estadísticas",
      description:
        "Rankings y totales calculados desde las jugadas registradas. Ejemplo, goleadores: metrica 'jugadas', agrupar_por 'jugador', tipos ['touchdown']. " +
        "Para pases usá rol 'quarterback'. No existen yardas. Leé siempre cobertura y avisos: sin jugadas registradas no significa cero.",
      inputSchema: z.strictObject({
        metrica: z.enum(["jugadas", "puntos"]),
        agrupar_por: z.enum(["jugador", "equipo", "tipo_de_jugada", "torneo", "fase", "semana"]),
        tipos: z.array(z.enum(PLAY_TYPES)).min(1).optional().describe("Tipos de jugada. Por defecto, todos."),
        rol: z
          .enum(["protagonista", "quarterback"])
          .default("protagonista")
          .describe("protagonista: quien anotó, interceptó, etc. quarterback: quien lanzó."),
        modalidad: modalidadInput,
        torneo: id("torneo").optional(),
        equipo: id("equipo").optional(),
        jugador: id("jugador").optional(),
        fase: z.enum(["regular", "playoff", "final"]).optional(),
        limite: z.number().int().min(1).max(50).default(10),
      }),
      outputSchema: output.consultarEstadisticas,
      async execute(input) {
        const asQuarterback = input.rol === "quarterback";
        const types = input.tipos ?? (asQuarterback ? OFFENSIVE : PLAY_TYPES);
        const defensive = types.some((type) => !OFFENSIVE.includes(type));
        if (asQuarterback && defensive && (input.metrica === "puntos" || input.equipo || input.agrupar_por === "equipo")) {
          throw new McpToolError(
            "Las jugadas defensivas contra un quarterback figuran con el equipo rival: consultalas con metrica 'jugadas', sin equipo.",
          );
        }

        const tournament = input.torneo ? await findTournament(input.torneo, input.modalidad) : null;
        const modality = tournament?.modality ?? input.modalidad ?? "flag";
        const team = input.equipo ? (await findTeam(input.equipo, modality)).team : null;
        const player = input.jugador
          ? findOne(
              "el jugador",
              input.jugador,
              (await services.playerService.listPlayers({ modality })).filter((item) => item.status !== "pre_approved"),
              fullName,
              (item) => (item.team as unknown as { name?: string })?.name || "sin equipo",
            )
          : null;

        const byPlayer = asQuarterback || Boolean(player) || input.agrupar_por === "jugador";
        const [analytics, allGames] = await Promise.all([
          services.analyticsService.query(
            {
              widgets: [
                {
                  id: "mcp",
                  title: "mcp",
                  source: byPlayer ? "players" : "teams",
                  metric: input.metrica === "puntos" ? "points" : "event_count",
                  dimension: DIMENSIONS[input.agrupar_por],
                  visualization: "table",
                  limit: 50,
                },
              ],
              filters: {
                // La analítica separa el punto extra según su valor.
                eventTypes: types.flatMap((type) =>
                  type === "extra_point" ? [type, "extra_point_1", "extra_point_2"] : [type],
                ),
                ...(tournament ? { tournamentIds: [idOf(tournament)] } : {}),
                ...(team ? { teamIds: [idOf(team)] } : {}),
                ...(player ? { playerIds: [idOf(player)] } : {}),
                ...(input.fase ? { phases: [input.fase] } : {}),
                ...(byPlayer ? { participationRoles: [asQuarterback ? "quarterback" : "primary"] } : {}),
              },
            },
            modality,
          ),
          services.gameService.listGames({
            modality,
            tournament: tournament ? idOf(tournament) : undefined,
            team: team ? idOf(team) : undefined,
            phase: input.fase,
          }),
        ]);

        const played = allGames.filter(isPlayed);
        const touchdowns = played
          .flatMap(playsOf)
          .filter((event) => event.type === "touchdown" && (!team || idOf(event.team) === idOf(team)));
        const cobertura = {
          partidosJugados: played.length,
          partidosConJugadas: played.filter((game) => playsOf(game).length > 0).length,
          touchdowns: touchdowns.length,
          // Las corridas no llevan quarterback: no son un dato faltante.
          touchdownsSinQuarterback: touchdowns.filter((event) => {
            const details = event.details as { qb?: unknown; playType?: unknown } | undefined;
            return !details?.qb && details?.playType !== "run";
          }).length,
        };
        const avisos = avisosEnJuego(played, now());
        if (!played.length) avisos.push("Todavía no hay partidos jugados con estos filtros.");
        else if (!cobertura.partidosConJugadas) {
          avisos.push("Los partidos tienen resultado, pero no se registraron sus jugadas. No equivale a cero.");
        } else if (cobertura.partidosConJugadas < cobertura.partidosJugados) {
          avisos.push(`Sólo ${cobertura.partidosConJugadas} de ${cobertura.partidosJugados} partidos tienen jugadas registradas.`);
        }
        if (asQuarterback && cobertura.touchdownsSinQuarterback) {
          avisos.push(
            `Datos de pase incompletos: ${cobertura.touchdownsSinQuarterback} de ${cobertura.touchdowns} touchdowns no indican el quarterback.`,
          );
        }

        const [result] = analytics.results;
        return {
          modalidad: modality,
          metrica: input.metrica,
          agrupadoPor: input.agrupar_por,
          provisional: result.provisional,
          filas: result.rows.slice(0, input.limite).map((row) => ({
            id: row.key.split("::")[0],
            nombre: row.label,
            valor: row.value,
          })),
          cobertura,
          avisos,
        };
      },
    }),
  ];
}
