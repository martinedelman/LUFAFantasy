import type { IMcpAccessLog, McpCallStatus } from "@lufa/identity-institutional/ports";
import { getPrismaClient } from "../prisma";

/** Registro de uso del MCP. Vive en la base porque también cuenta el límite entre instancias de la API. */
export class PrismaMcpAccessLog implements IMcpAccessLog {
  private get db() {
    return getPrismaClient();
  }

  async begin(
    { at, ...call }: { userId: string; clientId: string; tool: string; at: Date },
    { windowStart, keepAfter }: { windowStart: Date; keepAfter: Date },
  ) {
    await this.db.mcpToolCall.deleteMany({ where: { createdAt: { lt: keepAfter } } });
    // Primero anotar y después contar: así las consultas simultáneas se ven entre sí.
    const { id } = await this.db.mcpToolCall.create({ data: { ...call, createdAt: at }, select: { id: true } });
    const recentCalls = await this.db.mcpToolCall.count({
      where: { userId: call.userId, createdAt: { gt: windowStart }, status: { not: "limited" } },
    });
    return { id, recentCalls };
  }

  async finish(id: string, status: McpCallStatus, durationMs: number): Promise<void> {
    await this.db.mcpToolCall.updateMany({ where: { id }, data: { status, durationMs } });
  }
}
