import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { McpAccess } from "@lufa/identity-institutional";
import type { IMcpAccessLog } from "@lufa/identity-institutional/ports";
import { createMcpEndpoint, MCP_CALLS_PER_MINUTE } from "./endpoint";
import { createMcpEditTools, type McpEditServices } from "./editTools";
import { McpToolError, type McpTool } from "./toolkit";
import { createMcpTools, type McpServices } from "./tools";

const URL_MCP = "https://api.lufa.test/api/mcp";
const TOKEN = "lufa_access_bueno";
const CHALLENGE = 'resource_metadata="https://api.lufa.test/api/oauth/protected-resource"';

const run = vi.fn();
const tool = {
  name: "eco",
  title: "Eco",
  description: "Prueba",
  inputSchema: z.strictObject({ nombre: z.string() }),
  outputSchema: z.strictObject({ saludo: z.string() }),
  scope: "lufa:read",
  annotations: { readOnlyHint: true, openWorldHint: false },
  run,
} as unknown as McpTool;

let access: McpAccess | null;
let recentCalls: number;
const log = {
  begin: vi.fn<IMcpAccessLog["begin"]>(async () => ({ id: "llamada", recentCalls })),
  finish: vi.fn<IMcpAccessLog["finish"]>(async () => {}),
};
const oauth = {
  protectedResourceMetadata: () => ({ resource: URL_MCP }) as never,
  verifyAccessToken: vi.fn(async (token: string) => (token === TOKEN ? access : null)),
};
const endpointWith = (tools: McpTool[]) => createMcpEndpoint({ oauth, accessLog: log, tools });
const endpoint = endpointWith([tool]);

const post = (headers: Record<string, string> = {}, body = '{"jsonrpc":"2.0","id":1,"method":"tools/list"}') =>
  endpoint(new Request(URL_MCP, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers },
    body,
  }));

async function connect(handler = endpoint, mode: "auto" | "legacy" = "auto") {
  const client = new Client({ name: "prueba", version: "1" }, { versionNegotiation: { mode } });
  await client.connect(new StreamableHTTPClientTransport(new URL(URL_MCP), {
    fetch: (url, init) => handler(new Request(url, init)),
    requestInit: { headers: { Authorization: `Bearer ${TOKEN}` } },
  }));
  return client;
}

beforeEach(() => {
  vi.clearAllMocks();
  run.mockResolvedValue({ saludo: "hola Ana" });
  recentCalls = 1;
  access = {
    connectionId: "c1", userId: "u1", userName: "Ana", userEmail: "ana@lufa.test", role: "redes", clientId: "https://claude.ai/x", clientName: "Claude",
    scope: "lufa:read", expiresAt: new Date(Date.now() + 60_000),
  };
});

describe("acceso", () => {
  it.each([
    ["sin token", {}],
    ["con un token desconocido", { Authorization: "Bearer otro" }],
    ["con otro esquema", { Authorization: `Basic ${TOKEN}` }],
    ["con la cookie de sesión del sitio", { Cookie: "lufa_session=algo" }],
  ])("%s responde 401 y dice dónde iniciar sesión", async (_name, headers) => {
    const response = await post(headers as Record<string, string>);
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain(CHALLENGE);
    expect(response.headers.get("www-authenticate")).toContain('scope="lufa:read"');
    expect(await response.text()).not.toContain("eco");
  });

  it("un GET sin token también indica cómo iniciar sesión", async () => {
    const response = await endpoint(new Request(URL_MCP));
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain(CHALLENGE);
  });

  it("rechaza un token sin el permiso o vencido", async () => {
    access = { ...access!, scope: "otro" };
    expect((await post({ Authorization: `Bearer ${TOKEN}` })).status).toBe(403);
    access = { ...access, scope: "lufa:read", expiresAt: new Date(Date.now() - 1000) };
    expect((await post({ Authorization: `Bearer ${TOKEN}` })).status).toBe(401);
  });

  it("si falla la verificación no deja pasar ni revela el motivo", async () => {
    oauth.verifyAccessToken.mockRejectedValueOnce(new Error("postgres://secreto"));
    const response = await post({ Authorization: `Bearer ${TOKEN}` });
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("secreto");
  });

  it("rechaza pedidos enormes", async () => {
    const response = await post({ Authorization: `Bearer ${TOKEN}` }, JSON.stringify({ relleno: "x".repeat(70_000) }));
    expect(response.status).toBe(413);
  });
});

describe.each(["auto", "legacy"] as const)("con un cliente MCP real (%s)", (mode) => {
  it("lista y usa las herramientas", async () => {
    const client = await connect(endpoint, mode);
    const { tools } = await client.listTools();
    expect(tools).toMatchObject([{
      name: "eco",
      annotations: { readOnlyHint: true },
      _meta: { securitySchemes: [{ type: "oauth2", scopes: ["lufa:read"] }] },
    }]);
    const result = await client.callTool({ name: "eco", arguments: { nombre: "Ana" } });
    expect(result.structuredContent).toEqual({ saludo: "hola Ana" });
    expect(result.content).toEqual([{ type: "text", text: '{"saludo":"hola Ana"}' }]);
  });
});

describe("consultas", () => {
  it("publica las nueve consultas de LUFA con sus esquemas", async () => {
    const client = await connect(endpointWith(createMcpTools({} as McpServices)));
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(9);
    for (const item of tools) expect(item.outputSchema).toMatchObject({ type: "object", additionalProperties: false });
  });

  it("registra quién usó qué, sin los parámetros ni la respuesta", async () => {
    const client = await connect();
    await client.callTool({ name: "eco", arguments: { nombre: "Ana" } });
    expect(log.begin.mock.calls[0][0]).toEqual({ userId: "u1", clientId: "https://claude.ai/x", tool: "eco", at: expect.any(Date) });
    expect(log.finish).toHaveBeenCalledWith("llamada", "ok", expect.any(Number));
    expect(JSON.stringify([log.begin.mock.calls, log.finish.mock.calls])).not.toContain("Ana");
  });

  it("frena al pasar el límite, sin ejecutar la consulta", async () => {
    const client = await connect();
    recentCalls = MCP_CALLS_PER_MINUTE;
    expect((await client.callTool({ name: "eco", arguments: { nombre: "Ana" } })).isError).toBeFalsy();
    run.mockClear();
    recentCalls = MCP_CALLS_PER_MINUTE + 1;
    const result = await client.callTool({ name: "eco", arguments: { nombre: "Ana" } });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toContain("Esperá un minuto");
    expect(run).not.toHaveBeenCalled();
    expect(log.finish).toHaveBeenLastCalledWith("llamada", "limited", expect.any(Number));
  });

  it("muestra los errores pensados para la persona y oculta los internos", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const client = await connect();
    run.mockRejectedValueOnce(new McpToolError("No encontré ese torneo."));
    const known = await client.callTool({ name: "eco", arguments: { nombre: "Ana" } });
    expect(known).toMatchObject({ isError: true, content: [{ text: "No encontré ese torneo." }] });
    run.mockRejectedValueOnce(new Error("postgres://secreto"));
    const internal = await client.callTool({ name: "eco", arguments: { nombre: "Ana" } });
    expect(internal.isError).toBe(true);
    expect(JSON.stringify(internal)).not.toContain("secreto");
  });

  it("sin registro no hay consulta, pero un cierre fallido no pierde la respuesta", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const client = await connect();
    log.begin.mockRejectedValueOnce(new Error("base caída"));
    expect((await client.callTool({ name: "eco", arguments: { nombre: "Ana" } })).isError).toBe(true);
    expect(run).not.toHaveBeenCalled();
    log.finish.mockRejectedValueOnce(new Error("base caída"));
    expect((await client.callTool({ name: "eco", arguments: { nombre: "Ana" } })).structuredContent).toEqual({ saludo: "hola Ana" });
  });
});

describe("edición", () => {
  const all = endpointWith([
    ...createMcpTools({} as McpServices),
    ...createMcpEditTools({} as McpEditServices, () => {}),
  ]);
  const EDIT_TOOLS = ["crear_partidos", "crear_torneo", "editar_partido", "editar_torneo"];

  it("una conexión de sólo lectura no ve ni puede llamar a las herramientas de edición", async () => {
    const client = await connect(all);
    const { tools } = await client.listTools();
    expect(tools.every((item) => item.annotations?.readOnlyHint)).toBe(true);
    expect(client.getInstructions()).toContain("sólo lectura");
    for (const name of EDIT_TOOLS) {
      const result = await client.callTool({ name, arguments: {} }).catch((error: Error) => ({ isError: true, content: error.message }));
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result.content)).toMatch(/not found|unknown/i);
    }
    expect(log.begin).not.toHaveBeenCalled();
  });

  it("con el permiso aparecen, marcadas como escritura y con su permiso declarado", async () => {
    access = { ...access!, role: "admin", scope: "lufa:read lufa:write" };
    const client = await connect(all);
    const { tools } = await client.listTools();
    const editing = tools.filter((item) => !item.annotations?.readOnlyHint);
    expect(editing.map((item) => item.name).sort()).toEqual(EDIT_TOOLS);
    for (const item of editing) {
      expect(item._meta).toEqual({ securitySchemes: [{ type: "oauth2", scopes: ["lufa:read", "lufa:write"] }] });
      expect(item.annotations?.destructiveHint).toBe(item.name.startsWith("editar"));
    }
    expect(client.getInstructions()).toContain("esperá que confirme");
  });

  it("el permiso de edición solo, sin el de lectura, no alcanza", async () => {
    access = { ...access!, role: "admin", scope: "lufa:write" };
    expect((await post({ Authorization: `Bearer ${TOKEN}` })).status).toBe(403);
  });
});
