/**
 * Todo lo que falla en la API queda en los logs de Vercel: cada respuesta 4xx/5xx
 * (aunque la ruta la arme a mano) y cada excepción sin atrapar. Sin query string ni
 * cuerpo del pedido: pueden traer tokens, emails o contraseñas.
 */
function describeRequest(request: Request | undefined) {
  if (!request) return "?";
  return `${request.method} ${new URL(request.url).pathname}`;
}

async function responseMessage(response: Response) {
  if (!response.headers.get("content-type")?.includes("json")) return "";
  const body = (await response.clone().json().catch(() => null)) as Record<string, unknown> | null;
  return String(body?.message ?? body?.error_description ?? body?.error ?? "");
}

export function withErrorLog<A extends unknown[]>(handler: (...args: A) => Response | Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    const request = args[0] as Request | undefined;
    const requestId = request?.headers.get("x-vercel-id") ?? undefined;
    try {
      const response = await handler(...args);
      if (response.status >= 400) {
        const log = response.status >= 500 ? console.error : console.warn;
        log(`[HTTP_${response.status}] ${describeRequest(request)} - ${await responseMessage(response)}`, { requestId });
      }
      return response;
    } catch (error) {
      console.error(`[HTTP_500] ${describeRequest(request)} - excepción sin atrapar`, { requestId }, error);
      throw error;
    }
  };
}
