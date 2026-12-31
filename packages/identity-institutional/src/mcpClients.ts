export interface McpClient {
  /** URL del documento de identidad que publica la aplicación (Client ID Metadata Document). */
  id: string;
  name: string;
  redirectUris: string[];
}

/**
 * Aplicaciones que pueden pedir acceso. Los datos se copiaron de los documentos
 * que publica cada una en su `id`, y no se descargan en cada login: así nadie
 * puede sumar una aplicación ni hacer que la API visite una URL ajena. Si una
 * aplicación cambia su dirección de retorno, hay que actualizarla acá.
 */
export const MCP_CLIENTS: readonly McpClient[] = [
  {
    id: "https://claude.ai/oauth/mcp-oauth-client-metadata",
    name: "Claude",
    redirectUris: ["https://claude.ai/api/mcp/auth_callback"],
  },
  {
    id: "https://claude.ai/oauth/claude-code-client-metadata",
    name: "Claude Code",
    redirectUris: ["http://localhost/callback", "http://127.0.0.1/callback"],
  },
  {
    id: "https://chatgpt.com/oauth/client.json",
    name: "ChatGPT",
    redirectUris: ["https://chatgpt.com/connector_platform_oauth_redirect"],
  },
  {
    id: "https://vscode.dev/oauth/client-metadata.json",
    name: "Visual Studio Code",
    redirectUris: ["http://127.0.0.1:33418/", "https://vscode.dev/redirect"],
  },
];

export const findMcpClient = (id: string | null) => MCP_CLIENTS.find((client) => client.id === id);

export const isLoopback = (uri: string) => ["localhost", "127.0.0.1"].includes(new URL(uri).hostname);

/** Coincidencia exacta, salvo el puerto en esta misma computadora, que cambia en cada login (RFC 8252 §7.3). */
export function allowsRedirect(client: McpClient, uri: string) {
  if (client.redirectUris.includes(uri)) return true;
  if (!URL.canParse(uri)) return false;
  const requested = new URL(uri);
  return client.redirectUris.filter(isLoopback).some((registered) => {
    const allowed = new URL(registered);
    allowed.port = requested.port;
    // Comparar la URL completa también descarta usuario, query y fragmento.
    return allowed.href === requested.href;
  });
}
