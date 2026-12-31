"use client";

import { useEffect, useState } from "react";
// Comparte la tarjeta con las passkeys: son los dos ajustes de acceso de la cuenta.
import "./PasskeySettings.css";

type Connection = { id: string; clientName: string; canEdit: boolean; createdAt: string; lastUsedAt: string };
type Payload = { success?: boolean; message?: string; data?: Connection[] } | null;

const dateFormat = new Intl.DateTimeFormat("es-UY", { day: "numeric", month: "short", year: "numeric" });
const formatDate = (value: string) => dateFormat.format(new Date(value));

/** Asistentes conectados a la cuenta. No se muestra si nunca se conectó ninguno. */
export function ConnectedApps() {
  const [connections, setConnections] = useState<Connection[]>([]);
  const [pending, setPending] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "error" | "success"; message: string } | null>(null);

  useEffect(() => {
    void fetch("/api/oauth/connections", { cache: "no-store" })
      .then(async (response) => {
        const payload = (await response.json()) as Payload;
        if (response.ok && payload?.data) setConnections(payload.data);
      })
      .catch(() => {});
  }, []);

  async function disconnect(connection: Connection) {
    if (!window.confirm(`¿Desconectar ${connection.clientName}? Va a dejar de tener acceso enseguida.`)) return;
    setPending(connection.id);
    setFeedback(null);
    try {
      const response = await fetch(`/api/oauth/connections/${encodeURIComponent(connection.id)}`, { method: "DELETE" });
      // 404: ya se había desconectado desde otro lado.
      if (!response.ok && response.status !== 404) throw new Error();
      setConnections((current) => current.filter((item) => item.id !== connection.id));
      setFeedback({ tone: "success", message: `${connection.clientName} ya no tiene acceso.` });
    } catch {
      setFeedback({ tone: "error", message: "No pudimos desconectar la aplicación. Probá nuevamente." });
    } finally {
      setPending(null);
    }
  }

  if (!connections.length && !feedback) return null;

  return (
    <section className="passkeys" aria-labelledby="connected-apps-title">
      <div className="passkeys-header">
        <div>
          <h2 id="connected-apps-title">Aplicaciones conectadas</h2>
          <p>Asistentes que pueden usar datos de LUFA en tu nombre.</p>
        </div>
      </div>
      {feedback ? (
        <p className={`passkeys-feedback ${feedback.tone}`} role={feedback.tone === "error" ? "alert" : "status"}>
          {feedback.message}
        </p>
      ) : null}
      {connections.length ? (
        <ul className="passkeys-list">
          {connections.map((connection) => (
            <li key={connection.id}>
              <div>
                <strong>{connection.clientName}</strong>
                <span>{connection.canEdit ? "Consulta y edita" : "Sólo consulta"} · Conectada el {formatDate(connection.createdAt)} · Último uso: {formatDate(connection.lastUsedAt)}</span>
              </div>
              <button type="button" onClick={() => disconnect(connection)} disabled={pending !== null}>
                {pending === connection.id ? "Desconectando…" : "Desconectar"}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
