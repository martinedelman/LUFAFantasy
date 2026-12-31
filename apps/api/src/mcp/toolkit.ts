import { z } from "zod";
import type { DivisionService, TeamService, TournamentService } from "@lufa/sports";
import { MCP_SCOPE, MCP_WRITE_SCOPE, type McpAccess } from "@lufa/identity-institutional";
import type { Division } from "@lufa/sports/entities/Division";
import type { Modality } from "@lufa/sports/entities/Modality";
import type { Team } from "@lufa/sports/entities/Team";
import { idOf } from "./format";
import { modalidad } from "./schemas";

/** Error con un mensaje pensado para quien usa la herramienta. */
export class McpToolError extends Error {}

export interface McpTool {
  name: string;
  title: string;
  description: string;
  inputSchema: z.ZodObject;
  outputSchema: z.ZodObject;
  /** Permiso que la conexión necesita para ver y usar la herramienta. */
  scope: typeof MCP_SCOPE | typeof MCP_WRITE_SCOPE;
  annotations: { readOnlyHint: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint: false };
  run(input: unknown, access?: McpAccess): Promise<Record<string, unknown>>;
}

interface Definition<I extends z.ZodObject, O extends z.ZodObject> {
  name: string;
  title: string;
  description: string;
  inputSchema: I;
  outputSchema: O;
}

function buildTool<I extends z.ZodObject, O extends z.ZodObject>(
  tool: Definition<I, O> & Pick<McpTool, "scope" | "annotations">,
  failure: string,
  execute: (input: z.output<I>, access?: McpAccess) => Promise<z.input<O>>,
): McpTool {
  return {
    ...tool,
    async run(raw, access) {
      const input = tool.inputSchema.safeParse(raw ?? {});
      if (!input.success) throw new McpToolError(`Parámetros inválidos: ${z.prettifyError(input.error)}`);
      try {
        // El esquema estricto es la última barrera: un campo de más corta la respuesta.
        return tool.outputSchema.parse(await execute(input.data, access)) as Record<string, unknown>;
      } catch (error) {
        if (error instanceof McpToolError) throw error;
        console.error(`[mcp] ${tool.name}`, error);
        throw new McpToolError(failure);
      }
    },
  };
}

export function defineTool<I extends z.ZodObject, O extends z.ZodObject>({
  execute,
  ...definition
}: Definition<I, O> & { execute(input: z.output<I>): Promise<z.input<O>> }): McpTool {
  return buildTool(
    { ...definition, scope: MCP_SCOPE, annotations: { readOnlyHint: true, openWorldHint: false } },
    "No se pudo completar la consulta.",
    execute,
  );
}

/** Herramienta que escribe. Vuelve a exigir el permiso aunque el endpoint ya no la ofrezca sin él. */
export function defineEditTool<I extends z.ZodObject, O extends z.ZodObject>({
  execute,
  overwrites,
  ...definition
}: Definition<I, O> & {
  /** Si pisa datos existentes. Los asistentes lo usan para pedir confirmación. */
  overwrites: boolean;
  execute(input: z.output<I>, access: McpAccess): Promise<z.input<O>>;
}): McpTool {
  return buildTool(
    {
      ...definition,
      scope: MCP_WRITE_SCOPE,
      annotations: { readOnlyHint: false, destructiveHint: overwrites, idempotentHint: overwrites, openWorldHint: false },
    },
    "No se pudo confirmar el cambio. Antes de repetirlo, consultá si quedó hecho.",
    async (input, access) => {
      if (!access || access.role !== "admin" || !access.scope.split(" ").includes(MCP_WRITE_SCOPE)) {
        throw new McpToolError("Esta conexión no tiene permiso para editar.");
      }
      return execute(input, access);
    },
  );
}

export const normalize = (value: string) =>
  value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Busca por id, nombre exacto o parte del nombre. Si hay más de uno pide precisar en vez de elegir. */
export function findOne<T>(
  kind: string,
  query: string,
  items: T[],
  name: (item: T) => string,
  detail: (item: T) => string,
): T {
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

export const findDivision = (query: string, divisions: Division[]) =>
  findOne("la división", query, divisions, (item) => item.name, (item) => `${item.modality}, ${item.category}`);

export const id = (what: string) => z.string().trim().min(2).max(100).describe(`Nombre o id de ${what}`);
export const modalidadInput = modalidad.optional().describe("flag o tackle. Algunos equipos existen en las dos.");

/** Búsquedas por nombre que comparten las consultas y la edición. */
export function createLookups(services: {
  divisionService: Pick<DivisionService, "listDivisions">;
  teamService: Pick<TeamService, "listTeams">;
  tournamentService: Pick<TournamentService, "listTournaments">;
}) {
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
    return { teams, divisions, divisionOf: (team: Team) => divisionById.get(idOf(team.division)) };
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

  return { findTournament, loadTeams, findTeam };
}
