import type {
  IMcpOAuthRepository,
  McpConnectionRecord,
  McpCredentialKind,
  McpCredentialRecord,
  NewMcpCredential,
} from "@lufa/identity-institutional/ports";
import { getPrismaClient } from "../prisma";

/** Conexiones OAuth del MCP. Sólo existe implementación PostgreSQL. */
export class PrismaMcpOAuthRepository implements IMcpOAuthRepository {
  private get db() {
    return getPrismaClient();
  }

  async createConnection(
    data: Pick<McpConnectionRecord, "userId" | "clientId" | "resource" | "scope">,
    code: NewMcpCredential,
    now: Date,
  ): Promise<void> {
    // Limpieza oportunista: conexiones que ya no pueden usarse ni renovarse.
    await this.db.mcpConnection.deleteMany({ where: { credentials: { none: { expiresAt: { gt: now } } } } });
    await this.db.mcpConnection.create({ data: { ...data, createdAt: now, lastUsedAt: now, credentials: { create: code } } });
  }

  async findCredential(tokenHash: string): Promise<McpCredentialRecord | null> {
    const row = await this.db.mcpCredential.findUnique({ where: { tokenHash }, include: { connection: true } });
    if (!row) return null;
    return {
      tokenHash: row.tokenHash,
      kind: row.kind as McpCredentialKind,
      redirectUri: row.redirectUri ?? undefined,
      codeChallenge: row.codeChallenge ?? undefined,
      expiresAt: row.expiresAt,
      usedAt: row.usedAt ?? undefined,
      connection: row.connection,
    };
  }

  async exchange(tokenHash: string, connectionId: string, issued: NewMcpCredential[], now: Date): Promise<boolean> {
    return this.db.$transaction(async (tx) => {
      // updateMany es atómico: de dos canjes simultáneos sólo uno encuentra usedAt en null.
      const { count } = await tx.mcpCredential.updateMany({ where: { tokenHash, usedAt: null }, data: { usedAt: now } });
      if (count !== 1) return false;
      await tx.mcpCredential.deleteMany({ where: { connectionId, expiresAt: { lte: now } } });
      await tx.mcpCredential.createMany({ data: issued.map((credential) => ({ ...credential, connectionId })) });
      await tx.mcpConnection.update({ where: { id: connectionId }, data: { lastUsedAt: now } });
      return true;
    });
  }

  async listConnections(userId: string, now: Date): Promise<McpConnectionRecord[]> {
    // Un código sin canjear todavía no es una conexión.
    return this.db.mcpConnection.findMany({
      where: { userId, credentials: { some: { kind: "refresh", usedAt: null, expiresAt: { gt: now } } } },
      orderBy: { createdAt: "asc" },
    });
  }

  async deleteConnection(id: string): Promise<void> {
    await this.db.mcpConnection.deleteMany({ where: { id } });
  }

  async deleteUserConnection(userId: string, id: string): Promise<boolean> {
    const { count } = await this.db.mcpConnection.deleteMany({ where: { id, userId } });
    return count > 0;
  }
}
