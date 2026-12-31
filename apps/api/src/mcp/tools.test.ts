import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AnalyticsService, type AnalyticsEventFact } from "@lufa/sports";
import { createMcpTools, type McpServices } from "./tools";

const NOW = new Date("2026-06-10T15:00:00Z");
/** Todo valor que no debe salir nunca lleva esta marca. */
const PRIVATE = "PRIVADO";
const coach = { name: `${PRIVATE} coach`, email: `${PRIVATE}@coach.test`, phone: `${PRIVATE}-099` };

const tournament = (overrides = {}) => ({
  id: "torneo-1",
  name: "Apertura",
  description: `${PRIVATE} descripción`,
  season: "Apertura",
  year: 2026,
  startDate: new Date("2026-05-01T00:00:00Z"),
  endDate: new Date("2026-06-30T00:00:00Z"),
  status: "active",
  format: "league",
  modality: "flag",
  divisions: ["div-flag"],
  participatingTeams: ["halcones", "pumas"],
  ...overrides,
});
const team = (id: string, name: string, division = "div-flag", players: string[] = []) => ({
  id, name, shortName: undefined, division, players, coach, coaches: [coach],
  contact: { email: `${PRIVATE}@equipo.test`, phone: `${PRIVATE}-098`, address: `${PRIVATE} calle` },
});
const player = (id: string, firstName: string, lastName: string, overrides = {}) => ({
  id, firstName, lastName, jerseyNumber: 7, position: "WR", secondaryPosition: undefined, status: "active",
  team: { id: "halcones", name: "Halcones" },
  email: `${PRIVATE}@jugador.test`,
  phone: `${PRIVATE}-097`,
  dateOfBirth: new Date("2011-03-04T00:00:00Z"),
  height: 1234.5,
  weight: 5432.1,
  experience: `${PRIVATE} experiencia`,
  profilePicture: `https://${PRIVATE}.test/foto.jpg`,
  emergencyContact: { name: `${PRIVATE} contacto`, phone: `${PRIVATE}-096` },
  registrationDate: new Date("2025-02-03T00:00:00Z"),
  ...overrides,
});
const quarter = (q1: number, q2 = 0) => ({ q1, q2, q3: 0, q4: 0, overtime: 0, total: q1 + q2 });
const ana = { id: "ana", firstName: "Ana", lastName: "Núñez", jerseyNumber: 7, status: "injured", email: `${PRIVATE}@x.test` };
const eva = { id: "eva", firstName: "Eva", lastName: "Paz", jerseyNumber: 12, status: "active" };
const event = (type: string, overrides = {}) => ({
  _id: `e-${type}`, quarter: 1, time: "05:10", type, team: { id: "halcones", name: "Halcones", coach, coaches: [coach] },
  player: ana, points: 0, description: `${PRIVATE} descripción`, yards: 9876,
  details: { qb: "eva", playType: "pass", description: `${PRIVATE} detalle` },
  ...overrides,
});
const game = (id: string, overrides = {}) => ({
  id,
  tournament: { id: "torneo-1", name: "Apertura", modality: "flag" },
  division: { id: "div-flag", name: "Femenino" },
  homeTeam: { id: "halcones", name: "Halcones", coach, coaches: [coach] },
  awayTeam: { id: "pumas", name: "Pumas", coach, coaches: [coach] },
  venue: { name: "Rambla", address: `${PRIVATE} dirección` },
  scheduledDate: new Date("2026-06-01T01:30:00Z"),
  status: "completed",
  phase: "regular",
  week: 1,
  score: { home: quarter(6, 1), away: quarter(0) },
  officials: [{ judgeId: `${PRIVATE}-juez`, name: `${PRIVATE} juez`, role: "referee" }],
  notes: `${PRIVATE} notas`,
  presentPlayers: { home: [ana, eva], away: [] },
  events: [
    event("touchdown", { points: 6 }),
    event("injury"),
    event("quarter_end", { player: undefined, time: `${PRIVATE} tiempo` }),
  ],
  ...overrides,
});
const fact = (overrides: Partial<AnalyticsEventFact> = {}): AnalyticsEventFact => ({
  eventId: "f1", gameId: "jugado", tournamentId: "torneo-1", tournamentName: "Apertura", divisionId: "div-flag",
  divisionName: "Femenino", teamId: "halcones", teamName: "Halcones", eventType: "touchdown", phase: "regular", week: 1,
  quarter: 1, date: "2026-06-01T01:30:00.000Z", status: "completed", playType: "pass", points: 6, yards: 0,
  participants: [
    { id: "ana", name: "Ana Núñez", role: "primary", attributedPoints: 6 },
    { id: "eva", name: "Eva Paz", role: "quarterback", attributedPoints: 6 },
  ],
  ...overrides,
});

let data: {
  tournaments: ReturnType<typeof tournament>[];
  teams: ReturnType<typeof team>[];
  players: ReturnType<typeof player>[];
  games: ReturnType<typeof game>[];
  facts: AnalyticsEventFact[];
};

const divisions = [
  { id: "div-flag", name: "Femenino", category: "femenino", modality: "flag", ageGroup: `${PRIVATE} edad` },
  { id: "div-tackle", name: "Masculino", category: "masculino", modality: "tackle" },
];
const inModality = <T extends { modality: string }>(items: T[], modality?: string) =>
  items.filter((item) => !modality || item.modality === modality);
const divisionModality = (id: string) => divisions.find((division) => division.id === id)?.modality;

const services = {
  analyticsService: new AnalyticsService({ getAnalyticsFacts: async () => data.facts }),
  divisionService: { listDivisions: async (filters?: { modality?: string }) => inModality(divisions, filters?.modality) },
  gameService: {
    getGameById: async (id: string) => data.games.find((item) => item.id === id) ?? null,
    listGames: async (filters: { tournament?: string; team?: string; phase?: string; modality?: string }) =>
      data.games.filter(
        (item) =>
          (!filters.tournament || item.tournament.id === filters.tournament) &&
          (!filters.team || item.homeTeam?.id === filters.team || item.awayTeam?.id === filters.team) &&
          (!filters.phase || item.phase === filters.phase) &&
          (!filters.modality || item.tournament.modality === filters.modality),
      ),
  },
  playerService: { listPlayers: vi.fn() },
  standingService: { readStandings: vi.fn() },
  teamService: {
    listTeams: async (filters?: { modality?: string }) =>
      data.teams.filter((item) => !filters?.modality || divisionModality(item.division) === filters.modality),
  },
  tournamentBracketService: { getView: vi.fn() },
  tournamentService: {
    listTournaments: async (filters?: { modality?: string }) => inModality(data.tournaments, filters?.modality),
  },
};

const tools = createMcpTools(services as unknown as McpServices, () => NOW);
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- se valida con expect; el esquema ya lo garantiza.
const run = (name: string, input: object = {}): Promise<any> => tools.find((tool) => tool.name === name)!.run(input);

const bracketView = {
  teams: [
    { teamId: "halcones", name: "Halcones", groupCode: "A", isGuest: false },
    { teamId: "pumas", name: "Pumas", groupCode: null, isGuest: true },
  ],
  groups: [{ group: "A", complete: true, rows: [
    { teamId: "halcones", position: 1, played: 1, wins: 1, ties: 0, losses: 0, pointsFor: 7, pointsAgainst: 0 },
  ] }],
  guests: [{ teamId: "pumas", played: 1, wins: 0, ties: 0, losses: 1, pointsFor: 0, pointsAgainst: 7 }],
  finalPositions: [{ position: 1, teamId: "halcones" }, { position: 2, teamId: null }],
};

beforeEach(() => {
  vi.clearAllMocks();
  data = {
    tournaments: [tournament()],
    teams: [team("halcones", "Halcones", "div-flag", ["eva"]), team("pumas", "Pumas")],
    players: [player("ana", "Ana", "Núñez", { status: "injured" }), player("eva", "Eva", "Paz", { position: "SIN_DEFINIR" })],
    games: [
      game("jugado"),
      game("vencido", { scheduledDate: new Date("2026-06-08T15:00:00Z"), status: "scheduled", events: [] }),
      game("futuro", { scheduledDate: new Date("2026-06-20T15:00:00Z"), status: "scheduled", events: [] }),
    ],
    facts: [fact()],
  };
  services.playerService.listPlayers.mockImplementation(async (filters?: { modality?: string }) =>
    filters?.modality === "tackle" ? [] : data.players,
  );
  services.standingService.readStandings.mockResolvedValue([
    { team: "halcones", position: 1, wins: 1, losses: 0, ties: 0, pointsFor: 7, pointsAgainst: 0, notes: PRIVATE },
  ]);
  services.tournamentBracketService.getView.mockResolvedValue(bracketView);
});

/** Una llamada por herramienta, y las variantes que recorren otro camino. */
const CALLS: Array<[string, object]> = [
  ["listar_torneos", {}],
  ["ver_torneo", { torneo: "torneo-1" }],
  ["listar_equipos", {}],
  ["listar_partidos", {}],
  ["ver_partido", { partido_id: "jugado" }],
  ["tabla_posiciones", { torneo: "torneo-1" }],
  ["ver_equipo", { equipo: "halcones" }],
  ["buscar_jugadores", { nombre: "ana" }],
  ["consultar_estadisticas", { metrica: "jugadas", agrupar_por: "jugador" }],
  ["consultar_estadisticas", { metrica: "puntos", agrupar_por: "equipo", rol: "quarterback" }],
];

describe("privacidad del MCP", () => {
  it("cubre las nueve consultas, todas de sólo lectura", () => {
    expect(tools).toHaveLength(9);
    expect(new Set(CALLS.map(([name]) => name))).toEqual(new Set(tools.map((tool) => tool.name)));
    for (const tool of tools) expect(tool.annotations.readOnlyHint).toBe(true);
  });

  it.each(CALLS)("%s %j no devuelve datos confidenciales", async (name, input) => {
    const text = JSON.stringify(await run(name, input));
    expect(text).not.toContain(PRIVATE);
    // Nacimiento, registro, altura, peso, yardas, estado de salud y lesiones.
    expect(text).not.toMatch(/2011|2025-02-03|1234\.5|5432\.1|9876|injur|lesi[oó]n/i);
    expect(text).not.toContain("@");
  });

  it("tampoco en un torneo de grupos", async () => {
    data.tournaments = [tournament({ format: "groups_playoffs" })];
    for (const name of ["ver_torneo", "tabla_posiciones"]) {
      expect(JSON.stringify(await run(name, { torneo: "torneo-1" }))).not.toContain(PRIVATE);
    }
  });

  it("ningún esquema de salida declara un campo confidencial", () => {
    const forbidden = /mail|phone|tel[eé]fono|birth|nacim|edad|\bage|altura|height|peso|weight|emerg|foto|picture|contact|coach|entrenador|juez|judge|nota|status|salud|direcc|address/i;
    const keys = (schema: unknown): string[] => {
      if (!schema || typeof schema !== "object") return [];
      const { properties } = schema as { properties?: Record<string, unknown> };
      return [...Object.keys(properties || {}), ...Object.values(schema).flatMap(keys)];
    };
    for (const tool of tools) {
      const json = z.toJSONSchema(tool.outputSchema);
      expect(keys(json).filter((key) => forbidden.test(key)), tool.name).toEqual([]);
      const objects = JSON.stringify(json).match(/"type":"object"/g)!.length;
      expect(JSON.stringify(json).match(/"additionalProperties":false/g), `${tool.name} es estricto`).toHaveLength(objects);
    }
  });

  it("no permite buscar por email ni por parámetros desconocidos", async () => {
    await expect(run("buscar_jugadores", { nombre: "ana", email: "a@b.test" })).rejects.toThrow("Parámetros inválidos");
    expect((await run("buscar_jugadores", { nombre: PRIVATE })).total).toBe(0);
  });

  it("no revela el detalle de un error interno", async () => {
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    services.playerService.listPlayers.mockRejectedValue(new Error(`${PRIVATE} postgres://usuario`));
    await expect(run("buscar_jugadores", { nombre: "ana" })).rejects.toThrow(/^No se pudo completar la consulta\.$/);
  });
});

describe("partidos y torneos", () => {
  it("usa hora de Uruguay y marca los partidos vencidos sin resultado", async () => {
    const { partidos } = await run("listar_partidos");
    // 01:30 UTC del 1 de junio todavía es 31 de mayo en Uruguay.
    expect(partidos.find((item: { id: string }) => item.id === "jugado")).toMatchObject({
      fecha: "2026-05-31", hora: "22:30", marcador: { local: 7, visitante: 0 }, sinResultado: false,
    });
    expect(partidos.find((item: { id: string }) => item.id === "vencido")).toMatchObject({ marcador: null, sinResultado: true });
  });

  it.each([
    ["jugados", ["jugado"]],
    ["sin_resultado", ["vencido"]],
    ["proximos", ["futuro"]],
  ])("filtra %s", async (estado, ids) => {
    const { partidos } = await run("listar_partidos", { estado });
    expect(partidos.map((item: { id: string }) => item.id)).toEqual(ids);
  });

  it("filtra por fecha local y pagina", async () => {
    expect((await run("listar_partidos", { hasta: "2026-05-31" })).total).toBe(1);
    expect(await run("listar_partidos", { limite: 2 })).toMatchObject({ total: 3, hayMas: true });
    expect(await run("listar_partidos", { limite: 2, pagina: 2 })).toMatchObject({ hayMas: false, partidos: [{ id: "jugado" }] });
  });

  it("muestra de dónde sale un equipo todavía no definido", async () => {
    data.games = [game("llave", {
      homeTeam: null, awayTeam: null, status: "scheduled",
      format: { homeSource: { type: "group_position", group: "A", position: 1 }, awaySource: null },
    })];
    const { partidos } = await run("listar_partidos");
    expect(partidos[0]).toMatchObject({ local: { id: null, nombre: "1°A" }, visitante: { id: null, nombre: "A definir" } });
  });

  it("avisa que un torneo activo ya pasó su fecha de fin, sin correr las fechas", async () => {
    data.tournaments = [tournament({ endDate: new Date("2026-06-09T00:00:00Z") })];
    expect((await run("listar_torneos")).torneos[0]).toMatchObject({
      estado: "activo", fechaInicio: "2026-05-01", fechaFin: "2026-06-09", fechaFinSuperada: true,
      partidos: { total: 3, jugados: 1, sinResultado: 1 },
    });
  });

  it("saca el campeón de la final y lista sólo a los participantes", async () => {
    data.teams.push(team("ajeno", "Ajeno"));
    data.games.push(game("final", { phase: "final", score: { home: quarter(0), away: quarter(6) } }));
    const result = await run("ver_torneo", { torneo: "apertura" });
    expect(result.posicionesFinales.map((item: { equipo: { nombre: string } }) => item.equipo.nombre)).toEqual(["Pumas", "Halcones"]);
    expect(result.equipos.map((item: { nombre: string }) => item.nombre)).toEqual(["Halcones", "Pumas"]);
  });

  it("muestra las jugadas con su quarterback y omite las que no son jugadas", async () => {
    const result = await run("ver_partido", { partido_id: "jugado" });
    expect(result.jugadas).toEqual([expect.objectContaining({
      tipo: "Touchdown", periodo: "1T", tiempo: "05:10", forma: "pase", puntos: 6,
      jugador: { id: "ana", nombre: "Ana Núñez", numero: 7 }, quarterback: { id: "eva", nombre: "Eva Paz", numero: 12 },
    })]);
  });

  it("aclara cuando hay resultado pero no jugadas", async () => {
    data.games = [game("jugado", { events: [] })];
    const result = await run("ver_partido", { partido_id: "jugado" });
    expect(result).toMatchObject({ jugadasRegistradas: false, partido: { marcador: { local: 7, visitante: 0 } } });
    expect(result.avisos).toHaveLength(1);
  });

  it("avisa que un partido sin cerrar ya suma en la tabla y en las estadísticas", async () => {
    data.games = [game("abierto", { status: "in_progress", events: [] })];
    const results = [
      await run("ver_partido", { partido_id: "abierto" }),
      await run("tabla_posiciones", { torneo: "torneo-1" }),
      await run("consultar_estadisticas", { metrica: "jugadas", agrupar_por: "jugador" }),
    ];
    for (const { avisos } of results) {
      expect(avisos[0]).toBe(
        "Halcones - Pumas (2026-05-31) figura en juego desde esa fecha: probablemente nadie lo cerró. Su resultado no es confiable y ya está sumado.",
      );
    }
    // No tiene un resultado final: el otro aviso no corresponde.
    expect(results[0].avisos).toHaveLength(1);
  });

  it("no da por abandonado un partido que se está jugando", async () => {
    data.games = [game("vivo", { status: "in_progress", scheduledDate: new Date("2026-06-10T14:00:00Z") })];
    expect((await run("tabla_posiciones", { torneo: "torneo-1" })).avisos).toEqual([
      "Halcones - Pumas (2026-06-10) está en juego: su resultado es provisorio y ya está sumado.",
    ]);
  });

  it("aclara que una tabla sin partidos jugados no indica posiciones", async () => {
    expect((await run("tabla_posiciones", { torneo: "torneo-1" })).avisos).toEqual([]);
    data.games = [game("futuro", { status: "scheduled", events: [] })];
    for (const format of ["league", "groups_playoffs"]) {
      data.tournaments = [tournament({ format })];
      expect((await run("tabla_posiciones", { torneo: "torneo-1" })).avisos[0]).toContain("no indica posiciones");
    }
  });

  it("separa grupos e invitados", async () => {
    data.tournaments = [tournament({ format: "groups_playoffs" })];
    const table = await run("tabla_posiciones", { torneo: "torneo-1" });
    expect(table.tablas).toMatchObject([{ nombre: "Grupo A", filas: [{ equipo: { nombre: "Halcones" }, diferencia: 7 }] }]);
    expect(table.invitados).toMatchObject([{ equipo: { nombre: "Pumas" } }]);
    expect((await run("ver_torneo", { torneo: "torneo-1" })).posicionesFinales).toHaveLength(1);
  });
});

describe("equipos y jugadores", () => {
  it("pide precisar cuando un equipo existe en flag y en tackle", async () => {
    data.teams.push(team("halcones-tackle", "Halcones", "div-tackle"));
    await expect(run("ver_equipo", { equipo: "halcónes" })).rejects.toThrow(/flag, Femenino.*tackle, Masculino.*halcones-tackle/);
    expect((await run("ver_equipo", { equipo: "Halcones", modalidad: "tackle" })).equipo).toMatchObject({ id: "halcones-tackle", modalidad: "tackle" });
  });

  it("arma el plantel con el servicio, sin inactivos ni pendientes de aprobación", async () => {
    data.players.push(player("ex", "Ex", "Jugadora", { status: "inactive" }), player("nueva", "Nueva", "Jugadora", { status: "pre_approved" }));
    const { plantel, torneos } = await run("ver_equipo", { equipo: "halcones" });
    // "ana" no figura en team.players: el plantel sale de equipo principal más membresías.
    expect(plantel.map((item: { id: string }) => item.id)).toEqual(["ana", "eva"]);
    expect(plantel[1].posicion).toBe("Sin definir");
    expect(services.playerService.listPlayers).toHaveBeenCalledWith({ team: "halcones", modality: "flag" });
    expect(torneos).toMatchObject([{ jugados: 1, ganados: 1, diferencia: 7 }]);
  });

  it("busca por nombre completo, sin tildes, y no muestra pendientes de aprobación", async () => {
    data.players.push(player("ana-2", "Ana", "Nunez", { status: "pre_approved" }));
    const { jugadores } = await run("buscar_jugadores", { nombre: "nunez  ANA" });
    expect(jugadores).toMatchObject([{ id: "ana", modalidad: "flag", equipos: [{ nombre: "Halcones" }] }]);
  });
});

describe("estadísticas", () => {
  it("distingue entre quien anota y quien lanza", async () => {
    const query = { metrica: "jugadas", agrupar_por: "jugador", tipos: ["touchdown"] };
    expect((await run("consultar_estadisticas", query)).filas).toEqual([{ id: "ana", nombre: "Ana Núñez", valor: 1 }]);
    expect((await run("consultar_estadisticas", { ...query, rol: "quarterback" })).filas).toEqual([{ id: "eva", nombre: "Eva Paz", valor: 1 }]);
  });

  it("cuenta el punto extra, que la analítica separa por valor", async () => {
    data.facts = [fact({ eventType: "extra_point", points: 1 }), fact({ eventId: "f2", eventType: "extra_point", points: 2 })];
    const result = await run("consultar_estadisticas", { metrica: "jugadas", agrupar_por: "equipo", tipos: ["extra_point"] });
    expect(result.filas).toEqual([{ id: "halcones", nombre: "Halcones", valor: 2 }]);
  });

  it("nunca cuenta lesiones ni permite pedirlas", async () => {
    data.facts = [fact({ eventType: "injury" })];
    expect((await run("consultar_estadisticas", { metrica: "jugadas", agrupar_por: "tipo_de_jugada" })).filas).toEqual([]);
    await expect(run("consultar_estadisticas", { metrica: "jugadas", agrupar_por: "jugador", tipos: ["injury"] })).rejects.toThrow("Parámetros inválidos");
  });

  it("avisa que faltan jugadas en vez de mostrar cero", async () => {
    data.facts = [];
    data.games = [game("jugado", { events: [] })];
    const result = await run("consultar_estadisticas", { metrica: "jugadas", agrupar_por: "jugador" });
    expect(result).toMatchObject({ filas: [], cobertura: { partidosJugados: 1, partidosConJugadas: 0 } });
    expect(result.avisos[0]).toContain("No equivale a cero");
  });

  it("avisa cuando faltan quarterbacks, sin contar las corridas", async () => {
    const touchdown = (details: object) => event("touchdown", { details });
    data.games = [game("jugado", { events: [touchdown({ qb: "eva", playType: "pass" }), touchdown({ playType: "run" }), touchdown({})] })];
    const result = await run("consultar_estadisticas", { metrica: "jugadas", agrupar_por: "jugador", rol: "quarterback" });
    expect(result.cobertura).toMatchObject({ touchdowns: 3, touchdownsSinQuarterback: 1 });
    expect(result.avisos[0]).toContain("1 de 3");
  });

  it("no atribuye al rival las intercepciones de un quarterback", async () => {
    const query = { metrica: "jugadas", rol: "quarterback", tipos: ["interception"] };
    await expect(run("consultar_estadisticas", { ...query, agrupar_por: "equipo" })).rejects.toThrow("equipo rival");
    await expect(run("consultar_estadisticas", { ...query, agrupar_por: "jugador", equipo: "halcones" })).rejects.toThrow("equipo rival");
    await expect(run("consultar_estadisticas", { ...query, agrupar_por: "jugador" })).resolves.toBeDefined();
  });
});
