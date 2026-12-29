export type McpCallStatus = "ok" | "error" | "limited";

/** Quién usó qué herramienta del MCP y cuándo. Nunca recibe los parámetros ni la respuesta. */
export interface IMcpAccessLog {
  /**
   * Anota el inicio de una consulta y devuelve cuántas lleva el usuario desde
   * `windowStart`, contando ésta pero no las rechazadas. Borra lo anterior a `keepAfter`.
   */
  begin(
    call: { userId: string; clientId: string; tool: string; at: Date },
    range: { windowStart: Date; keepAfter: Date },
  ): Promise<{ id: string; recentCalls: number }>;
  finish(id: string, status: McpCallStatus, durationMs: number): Promise<void>;
}
