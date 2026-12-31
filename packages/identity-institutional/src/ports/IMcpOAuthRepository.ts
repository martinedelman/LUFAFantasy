export type McpCredentialKind = "code" | "access" | "refresh";

export interface McpConnectionRecord {
  id: string;
  userId: string;
  clientId: string;
  resource: string;
  scope: string;
  createdAt: Date;
  lastUsedAt: Date;
}

export interface McpCredentialRecord {
  tokenHash: string;
  kind: McpCredentialKind;
  redirectUri?: string;
  codeChallenge?: string;
  expiresAt: Date;
  usedAt?: Date;
  connection: McpConnectionRecord;
}

export type NewMcpCredential = Pick<
  McpCredentialRecord,
  "tokenHash" | "kind" | "redirectUri" | "codeChallenge" | "expiresAt"
>;

export interface IMcpOAuthRepository {
  createConnection(
    data: Pick<McpConnectionRecord, "userId" | "clientId" | "resource" | "scope">,
    code: NewMcpCredential,
    now: Date,
  ): Promise<void>;
  findCredential(tokenHash: string): Promise<McpCredentialRecord | null>;
  /**
   * Marca la credencial como usada y guarda las nuevas en una sola transacción.
   * Devuelve false si ya estaba usada: sólo un pedido puede canjearla.
   */
  exchange(tokenHash: string, connectionId: string, issued: NewMcpCredential[], now: Date): Promise<boolean>;
  /** Conexiones que todavía pueden usarse o renovarse. */
  listConnections(userId: string, now: Date): Promise<McpConnectionRecord[]>;
  /** Borra la conexión con todos sus tokens. */
  deleteConnection(id: string): Promise<void>;
  /** Igual, pero sólo si pertenece al usuario. Devuelve si existía. */
  deleteUserConnection(userId: string, id: string): Promise<boolean>;
}
