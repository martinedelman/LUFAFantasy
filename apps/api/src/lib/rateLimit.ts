import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getDatabaseProvider } from "@lufa/database/databaseProvider";
import { hitRateLimit } from "@lufa/database/repositories/rateLimit";

interface RateLimitConfig {
  key: string;
  limit: number;
  windowMs: number;
}

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const rateLimitStore = new Map<string, RateLimitEntry>();

function getClientIp(request: NextRequest) {
  // En Vercel estos headers los escribe la plataforma y pisan lo que mande el cliente.
  // Fuera de Vercel son falsificables.
  const forwardedFor =
    (process.env.VERCEL ? request.headers.get("x-vercel-forwarded-for") : null) ||
    request.headers.get("x-forwarded-for");
  if (forwardedFor) {
    return forwardedFor.split(",")[0]?.trim() || "unknown";
  }

  return request.headers.get("x-real-ip") || "unknown";
}

function pruneExpiredEntries(now: number) {
  for (const [key, entry] of rateLimitStore.entries()) {
    if (entry.resetAt <= now) {
      rateLimitStore.delete(key);
    }
  }
}

function hitMemory(storeKey: string, windowMs: number): RateLimitEntry {
  const now = Date.now();
  if (rateLimitStore.size > 1000) {
    pruneExpiredEntries(now);
  }

  const current = rateLimitStore.get(storeKey);
  const entry = !current || current.resetAt <= now
    ? { count: 1, resetAt: now + windowMs }
    : { count: current.count + 1, resetAt: current.resetAt };
  rateLimitStore.set(storeKey, entry);
  return entry;
}

/**
 * El contador vive en PostgreSQL para que valga entre instancias. Con el proveedor
 * MongoDB, o si la base falla, se degrada a un contador en memoria por instancia:
 * no deja a nadie afuera por un problema del limitador ni queda totalmente abierto.
 */
async function hit(storeKey: string, config: RateLimitConfig): Promise<RateLimitEntry> {
  if (getDatabaseProvider() === "postgres") {
    try {
      const { count, resetInMs } = await hitRateLimit(storeKey, config.limit, config.windowMs);
      return { count, resetAt: Date.now() + resetInMs };
    } catch (error) {
      console.error("Rate limit sin base de datos; se usa memoria", error);
    }
  }
  return hitMemory(storeKey, config.windowMs);
}

/** `subject` limita por cuenta en vez de por IP; se guarda hasheado para no dejar emails en la tabla. */
/** Contador compartido para los topes de envío de correo. */
export async function countHit(key: string, limit: number, windowMs: number) {
  return (await hit(key, { key, limit, windowMs })).count;
}

export async function checkRateLimit(request: NextRequest, config: RateLimitConfig, subject?: string) {
  const who = subject
    ? createHash("sha256").update(subject.trim().toLowerCase()).digest("hex")
    : getClientIp(request);
  const { count, resetAt } = await hit(`${config.key}:${who}`, config);

  return {
    allowed: count <= config.limit,
    remaining: Math.max(0, config.limit - count),
    resetAt,
  };
}

export function rateLimitResponse(resetAt: number) {
  const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - Date.now()) / 1000));

  return NextResponse.json(
    {
      success: false,
      message: "Demasiados intentos. Probá de nuevo más tarde.",
    },
    {
      status: 429,
      headers: {
        "Retry-After": String(retryAfterSeconds),
      },
    },
  );
}
