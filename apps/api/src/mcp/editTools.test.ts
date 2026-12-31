import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { McpAccess } from "@lufa/identity-institutional";
import { GameAlreadyPlayedError } from "@lufa/sports";
import { createMcpEditTools, type McpEditServices } from "./editTools";

const NOW = new Date("2026-06-10T15:00:00Z");
const ADDRESS = "PRIVADO dirección";

const divisions = [
  { id: "div-fem", name: "Femenino", category: "femenino", modality: "flag" },
  { id: "div-mix", name: "Mixto", category: "mixto", modality: "flag" },
];
const team = (id: string, name: string, division = "div-fem") => ({ id, name, division, players: [] });
const teams = [team("halcones", "Halcones"), team("pumas", "Pumas"), team("lobas", "Lobas"), team("tigres", "Tigres", "div-mix")];
const tournament = (overrides = {}) => ({
  id: "torneo-1", name: "Apertura", season: "Apertura", year: 2026, modality: "flag",
  startDate: new Date("2026-05-01T00:00:00Z"), endDate: new Date("2026-06-30T00:00:00Z"),
  status: "active", format: "league", playoffCriteria: "SEMIFINAL",
  divisions: ["div-fem"], participatingTeams: ["halcones", "pumas"], ...overrides,
});
const score = { home: { total: 0 }, away: { total: 0 } };
const game = (id: string, overrides = {}) => ({
  id, tournament: { id: "torneo-1", name: "Apertura", modality: "flag" }, division: { id: "div-fem", name: "Femenino" },
  homeTeam: { id: "halcones", name: "Halcones" }, awayTeam: { id: "pumas", name: "Pumas" },
  venue: { name: "Rambla", address: ADDRESS }, scheduledDate: new Date("2026-06-20T15:00:00Z"),
  status: "scheduled", phase: "regular", week: 1, score, ...overrides,
});

let tournaments: ReturnType<typeof tournament>[];
let games: ReturnType<typeof game>[];
const related = (id: string | null) => (id ? { id, name: teams.find((item) => item.id === id)!.name } : null);

const services = {
  auditLog: { createAuditLog: vi.fn() },
  divisionService: { listDivisions: async () => divisions },
  teamService: { listTeams: async () => teams },
  gameService: {
    getGameById: async (id: string) => games.find((item) => item.id === id) ?? null,
    listGames: async () => games,
    createGame: vi.fn(),
    editUnplayedGame: vi.fn(),
  },
  tournamentService: {
    listTournaments: async (filters?: { year?: number }) => tournaments.filter((item) => !filters?.year || item.year === filters.year),
    createTournament: vi.fn(),
    updateTournament: vi.fn(),
  },
};
const onChange = vi.fn();
const tools = createMcpEditTools(services as unknown as McpEditServices, onChange, () => NOW);
const ADMIN: McpAccess = {
  connectionId: "c1", userId: "u1", userName: "Ana", userEmail: "ana@lufa.test", role: "admin", clientId: "x",
  clientName: "Claude", scope: "lufa:read lufa:write", expiresAt: NOW,
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- se valida con expect.
const run = (name: string, input: object, access: McpAccess | null = ADMIN): Promise<any> =>
  tools.find((tool) => tool.name === name)!.run(input, access ?? undefined);

const { createGame, editUnplayedGame } = services.gameService;
const { createTournament, updateTournament } = services.tournamentService;
const nothingWritten = () => {
  for (const write of [createGame, editUnplayedGame, createTournament, updateTournament, services.auditLog.createAuditLog, onChange]) {
    expect(write).not.toHaveBeenCalled();
  }
};

beforeEach(() => {
  vi.resetAllMocks();
  tournaments = [tournament()];
  games = [game("futuro")];
  createGame.mockImplementation(async (data) =>
    game("nuevo", { ...data, tournament: game("x").tournament, division: game("x").division, homeTeam: related(data.homeTeam), awayTeam: related(data.awayTeam) }));
  editUnplayedGame.mockImplementation(async (id, data) => {
    const current = games.find((item) => item.id === id)!;
    return {
      ...current, ...data,
      homeTeam: data.homeTeam === undefined ? current.homeTeam : related(data.homeTeam),
      awayTeam: data.awayTeam === undefined ? current.awayTeam : related(data.awayTeam),
    };
  });
  createTournament.mockImplementation(async (data) => ({ ...data, id: "torneo-2" }));
  updateTournament.mockImplementation(async (_id, data) => ({ ...tournaments[0], ...data }));
});

const NEW_GAME = { fecha: "2026-06-21", hora: "12:00", local: "Halcones", visitante: "Pumas", sede: "rambla" };
const NEW_TOURNAMENT = {
  nombre: "Clausura", modalidad: "flag", temporada: "Clausura", fecha_inicio: "2026-08-01", fecha_fin: "2026-11-30",
  divisiones: ["Femenino"], equipos: ["Halcones", "lobas"],
};

describe("alcance", () => {
  it("no ofrece nada sobre jugadores, equipos, Live Match, resultados ni estadísticas", () => {
    expect(tools.map((tool) => tool.name)).toEqual(["crear_torneo", "editar_torneo", "crear_partidos", "editar_partido"]);
    const inputs = JSON.stringify(tools.map((tool) => z.toJSONSchema(tool.inputSchema, { io: "input" })));
    expect(inputs).not.toMatch(/jugador|marcador|puntaje|resultado|jugada|estad[ií]stica|"en_juego"/i);
  });

  it.each([
    ["sin conexión", null],
    ["sin el permiso", { ...ADMIN, scope: "lufa:read" }],
    ["sin ser admin", { ...ADMIN, role: "redes" as const }],
  ])("%s no edita", async (_name, access) => {
    await expect(run("editar_partido", { partido_id: "futuro", semana: 2 }, access)).rejects.toThrow("no tiene permiso");
    nothingWritten();
  });

  it.each([
    ["editar_partido", { partido_id: "futuro", marcador: { local: 7 } }],
    ["editar_partido", { partido_id: "futuro", estado: "finalizado" }],
    ["editar_partido", { partido_id: "futuro", estado: "en juego" }],
    ["editar_partido", { partido_id: "futuro", fecha: "2026-02-30" }],
    ["crear_partidos", { torneo: "Apertura", partidos: [{ ...NEW_GAME, estado: "en juego" }] }],
    ["crear_partidos", { torneo: "Apertura", partidos: [{ ...NEW_GAME, hora: "25:00" }] }],
    ["crear_torneo", { ...NEW_TOURNAMENT, formato: "groups_playoffs" }],
  ])("%s rechaza %j", async (name, input) => {
    await expect(run(name, input)).rejects.toThrow("Parámetros inválidos");
    nothingWritten();
  });
});

describe("editar_partido", () => {
  it("reprograma en hora de Uruguay, escribe sólo eso, lo registra y limpia la caché", async () => {
    const result = await run("editar_partido", { partido_id: "futuro", fecha: "2026-06-21" });
    expect(editUnplayedGame).toHaveBeenCalledWith("futuro", { scheduledDate: new Date("2026-06-21T15:00:00Z") });
    expect(result).toMatchObject({ partido: { fecha: "2026-06-21", hora: "12:00" }, cambios: ["fecha: 2026-06-20 12:00 → 2026-06-21 12:00"], avisos: [] });
    expect(services.auditLog.createAuditLog).toHaveBeenCalledWith(expect.objectContaining({
      actorId: "u1", actorName: "Ana", actorEmail: "ana@lufa.test", action: "game.updated", entityId: "futuro",
      metadata: { source: "mcp", client: "Claude" },
      before: expect.objectContaining({ fecha: "2026-06-20" }), after: expect.objectContaining({ fecha: "2026-06-21" }),
    }));
    expect(onChange).toHaveBeenCalledOnce();
    expect(JSON.stringify(result)).not.toContain(ADDRESS);
  });

  it.each(["in_progress", "completed"])("no toca un partido %s", async (status) => {
    games = [game("futuro", { status })];
    await expect(run("editar_partido", { partido_id: "futuro", estado: "cancelado" })).rejects.toThrow("ya empezó o terminó");
    nothingWritten();
  });

  it("si empieza justo durante la edición, lo dice y no registra nada", async () => {
    editUnplayedGame.mockRejectedValue(new GameAlreadyPlayedError());
    await expect(run("editar_partido", { partido_id: "futuro", semana: 2 })).rejects.toThrow("ya empezó o terminó");
    expect(services.auditLog.createAuditLog).not.toHaveBeenCalled();
  });

  it("repetir el mismo pedido no vuelve a escribir", async () => {
    const result = await run("editar_partido", { partido_id: "futuro", fecha: "2026-06-20", hora: "12:00", sede: "Rambla", local: "Halcones", semana: 1 });
    expect(result).toMatchObject({ cambios: [], avisos: ["No había nada para cambiar."] });
    nothingWritten();
  });

  it("sólo acepta equipos del torneo", async () => {
    await expect(run("editar_partido", { partido_id: "futuro", local: "Lobas" })).rejects.toThrow('"Lobas" no participa en Apertura');
    await expect(run("editar_partido", { partido_id: "futuro", local: "Pumas" })).rejects.toThrow("contra sí mismo");
    await expect(run("editar_partido", { partido_id: "futuro", local: null })).rejects.toThrow("necesita los dos equipos");
    nothingWritten();
  });

  it("asigna un cruce, que define la fase, y no deja repetirlo", async () => {
    games.push(game("semi", { phase: "playoff", playoffSlot: "semifinal_1_4", scheduledDate: new Date("2026-06-28T15:00:00Z") }));
    await run("editar_partido", { partido_id: "futuro", cruce: "semifinal_2_3" });
    expect(editUnplayedGame).toHaveBeenCalledWith("futuro", { phase: "playoff", playoffSlot: "semifinal_2_3" });
    await expect(run("editar_partido", { partido_id: "futuro", cruce: "semifinal_1_4" })).rejects.toThrow("ya tiene un partido");
    await expect(run("editar_partido", { partido_id: "futuro", cruce: "playin_2_7" })).rejects.toThrow("Opciones: semifinal_1_4");
  });

  it("cancelar no exige horario ni cruce libres", async () => {
    games.push(game("otro"));
    expect((await run("editar_partido", { partido_id: "futuro", estado: "cancelado" })).partido.estado).toBe("cancelado");
  });

  it("en un torneo de grupos sólo reprograma", async () => {
    tournaments = [tournament({ format: "groups_playoffs" })];
    await expect(run("editar_partido", { partido_id: "futuro", local: "Pumas" })).rejects.toThrow("desde el panel");
    await run("editar_partido", { partido_id: "futuro", hora: "13:00" });
    expect(editUnplayedGame).toHaveBeenCalledOnce();
  });

  it("un torneo terminado no se toca", async () => {
    tournaments = [tournament({ status: "completed" })];
    await expect(run("editar_partido", { partido_id: "futuro", semana: 2 })).rejects.toThrow("Primero reabrilo");
    nothingWritten();
  });

  it("un registro caído no convierte un cambio hecho en un error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    services.auditLog.createAuditLog.mockRejectedValue(new Error("base caída"));
    expect((await run("editar_partido", { partido_id: "futuro", semana: 2 })).cambios).toEqual(["semana: 1 → 2"]);
  });
});

describe("crear_partidos", () => {
  it("crea programado, sin marcador, y reutiliza la dirección conocida de la cancha", async () => {
    const result = await run("crear_partidos", { torneo: "apertura", partidos: [NEW_GAME] });
    const data = createGame.mock.calls[0][0];
    expect(data).toMatchObject({
      tournament: "torneo-1", division: "div-fem", homeTeam: "halcones", awayTeam: "pumas", phase: "regular",
      scheduledDate: new Date("2026-06-21T15:00:00Z"), venue: { name: "Rambla", address: ADDRESS },
    });
    expect(data).not.toHaveProperty("status");
    expect(result.partidos).toMatchObject([{ id: "nuevo", estado: "programado", marcador: null }]);
    expect(JSON.stringify(result)).not.toContain(ADDRESS);
  });

  it("revisa todos antes de crear el primero", async () => {
    const partidos = [NEW_GAME, { ...NEW_GAME, fecha: "2026-06-22", visitante: "Tigres" }];
    await expect(run("crear_partidos", { torneo: "Apertura", partidos })).rejects.toThrow("no participa");
    nothingWritten();
  });

  it("no duplica un partido existente ni repetido en la lista", async () => {
    await expect(run("crear_partidos", { torneo: "Apertura", partidos: [{ ...NEW_GAME, fecha: "2026-06-20" }] })).rejects.toThrow("ya existe");
    await expect(run("crear_partidos", { torneo: "Apertura", partidos: [NEW_GAME, { ...NEW_GAME, local: "Pumas", visitante: "Halcones" }] })).rejects.toThrow("ya existe");
    nothingWritten();
  });

  it("pide la dirección de una cancha nueva", async () => {
    await expect(run("crear_partidos", { torneo: "Apertura", partidos: [{ ...NEW_GAME, sede: "Estadio Nuevo" }] })).rejects.toThrow("indicá también la dirección");
  });

  it("en playoffs acepta equipos por definir", async () => {
    await run("crear_partidos", { torneo: "Apertura", partidos: [{ fecha: "2026-06-28", hora: "15:00", sede: "Rambla", cruce: "final" }] });
    expect(createGame).toHaveBeenCalledWith(expect.objectContaining({ homeTeam: null, awayTeam: null, division: "div-fem", phase: "final", playoffSlot: "final" }));
  });

  it("avisa si queda fuera del torneo, en el pasado o encimado", async () => {
    const { avisos } = await run("crear_partidos", { torneo: "Apertura", partidos: [
      { ...NEW_GAME, fecha: "2026-07-05" }, { ...NEW_GAME, fecha: "2026-06-01" }, { ...NEW_GAME, fecha: "2026-06-20", hora: "12:30" },
    ] });
    expect(avisos.join("\n")).toMatch(/fuera de las fechas[\s\S]*ya pasó[\s\S]*Halcones tiene otro partido/);
  });

  it("si falla a mitad de camino informa cuántos quedaron creados", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const create = createGame.getMockImplementation()!;
    createGame.mockImplementationOnce(create).mockRejectedValueOnce(new Error("postgres://secreto"));
    const result = await run("crear_partidos", { torneo: "Apertura", partidos: [NEW_GAME, { ...NEW_GAME, fecha: "2026-06-23" }] });
    expect(result.partidos).toHaveLength(1);
    expect(result.avisos[0]).toContain("Se crearon 1 partidos y 1 quedaron sin confirmar");
    expect(JSON.stringify(result)).not.toContain("secreto");
  });
});

describe("torneos", () => {
  it("crea con equipos existentes y con reglamento, que la ficha del sitio necesita", async () => {
    const result = await run("crear_torneo", NEW_TOURNAMENT);
    expect(createTournament).toHaveBeenCalledWith(expect.objectContaining({
      name: "Clausura", year: 2026, status: "upcoming", format: "league", modality: "flag",
      divisions: ["div-fem"], participatingTeams: ["halcones", "lobas"], startDate: new Date("2026-08-01T00:00:00Z"),
      rules: expect.objectContaining({ scoringRules: expect.any(Object) }),
    }));
    expect(result.torneo).toMatchObject({ id: "torneo-2", estado: "próximo", fechaInicio: "2026-08-01" });
    expect(services.auditLog.createAuditLog).toHaveBeenCalledWith(expect.objectContaining({ action: "tournament.created" }));
  });

  it.each([
    ["un nombre repetido", { nombre: "APERTURA" }, "Ya existe"],
    ["fechas al revés", { fecha_fin: "2026-07-01" }, "anterior a la de fin"],
    ["un equipo de otra división", { equipos: ["Tigres"] }, "No encontré el equipo"],
    ["un equipo que no existe", { equipos: ["Equipo Nuevo"] }, "No encontré el equipo"],
  ])("no crea con %s", async (_name, overrides, message) => {
    await expect(run("crear_torneo", { ...NEW_TOURNAMENT, ...overrides })).rejects.toThrow(message);
    nothingWritten();
  });

  it("edita sólo lo indicado", async () => {
    const result = await run("editar_torneo", { torneo: "Apertura", fecha_fin: "2026-07-15", estado: "activo" });
    expect(updateTournament).toHaveBeenCalledWith("torneo-1", { endDate: new Date("2026-07-15T00:00:00Z") });
    expect(result.cambios).toEqual(["fin: 2026-06-30 → 2026-07-15"]);
  });

  it("suma participantes y no saca a quien ya tiene partidos", async () => {
    await run("editar_torneo", { torneo: "Apertura", agregar_equipos: ["Lobas"] });
    expect(updateTournament).toHaveBeenCalledWith("torneo-1", { divisions: ["div-fem"], participatingTeams: ["halcones", "pumas", "lobas"] });
    await expect(run("editar_torneo", { torneo: "Apertura", quitar_equipos: ["Pumas"] })).rejects.toThrow("tienen partidos en el torneo: Pumas");
    await expect(run("editar_torneo", { torneo: "Apertura", agregar_equipos: ["Tigres"] })).rejects.toThrow("No encontré el equipo");
  });

  it("avisa si se cierra con partidos pendientes", async () => {
    expect((await run("editar_torneo", { torneo: "Apertura", estado: "finalizado" })).avisos).toEqual(["Quedan 1 partido(s) sin terminar."]);
  });

  it("no cambia equipos ni formato de un torneo de grupos", async () => {
    tournaments = [tournament({ format: "groups_playoffs" })];
    await expect(run("editar_torneo", { torneo: "Apertura", formato: "liga" })).rejects.toThrow("desde el panel");
    nothingWritten();
  });
});
