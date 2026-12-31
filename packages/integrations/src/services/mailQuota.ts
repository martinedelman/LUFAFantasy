import { createHash } from "node:crypto";

/**
 * Topes de envío para no acercarse al límite de la cuenta de Gmail (500 por día) ni
 * dejar que un abuso la marque como spam. Se cuentan destinatarios, no mensajes.
 * Los avisos y los correos críticos (códigos) tienen cupos separados: agotar uno no frena al otro.
 */
export const MAIL_LIMITS = { critical: 150, notice: 100, criticalPerRecipient: 5 };
const DAY_MS = 24 * 60 * 60 * 1000;

/** Suma un envío a la ventana de `key` y devuelve cuántos van. */
export type MailCounter = (key: string, limit: number, windowMs: number) => Promise<number>;

export function memoryMailCounter(): MailCounter {
  const entries = new Map<string, { count: number; resetAt: number }>();
  return async (key, _limit, windowMs) => {
    const now = Date.now();
    const current = entries.get(key);
    const entry = !current || current.resetAt <= now
      ? { count: 1, resetAt: now + windowMs }
      : { count: current.count + 1, resetAt: current.resetAt };
    entries.set(key, entry);
    return entry.count;
  };
}

export async function takeMailQuota(hit: MailCounter, recipients: string[], critical: boolean) {
  const kind = critical ? "critical" : "notice";
  for (const recipient of recipients) {
    // El tope por persona va primero: un destinatario bloqueado no gasta el cupo del día.
    if (critical) {
      const hash = createHash("sha256").update(recipient.trim().toLowerCase()).digest("hex");
      const perRecipient = MAIL_LIMITS.criticalPerRecipient;
      if ((await hit(`mail:to:${hash}`, perRecipient, DAY_MS)) > perRecipient) return false;
    }
    if ((await hit(`mail:${kind}`, MAIL_LIMITS[kind], DAY_MS)) > MAIL_LIMITS[kind]) return false;
  }
  return true;
}
