"use client";

import { useEffect, useState } from "react";
import { AuthFrame } from "./CentralAuth";
import authStyles from "./CentralAuth.module.css";
import styles from "./AuthorizeApp.module.css";

type View =
  | { status: "login" }
  | { status: "redirect"; redirectTo: string }
  | {
      status: "consent" | "forbidden";
      clientName: string;
      redirectHost: string;
      isLocalApp: boolean;
      canEdit: boolean;
      account: { name: string; email: string };
    };
type Payload<T> = { success?: boolean; message?: string; data?: T } | null;

const GENERIC_ERROR = "No pudimos completar la autorización. Volvé a la aplicación y probá de nuevo.";
const endpoint = () => `/api/oauth/authorization${window.location.search}`;
const loginUrl = () => `/auth/login?${new URLSearchParams({ returnTo: window.location.href })}`;

async function call<T>(init?: RequestInit): Promise<T> {
  const response = await fetch(endpoint(), { cache: "no-store", ...init });
  const payload = (await response.json().catch(() => null)) as Payload<T>;
  if (!response.ok || !payload?.success || !payload.data) throw new Error(payload?.message || GENERIC_ERROR);
  return payload.data;
}

/** Pantalla donde la persona decide si una aplicación (Claude, ChatGPT, VS Code) puede usar LUFA en su nombre. */
export function AuthorizeApp() {
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState("");
  // Apagado a propósito: editar es una decisión aparte de conectar.
  const [allowEdit, setAllowEdit] = useState(false);
  const [pending, setPending] = useState<"approve" | "deny" | null>(null);

  useEffect(() => {
    let active = true;
    call<View>()
      .then((result) => {
        if (!active) return;
        if (result.status === "login") window.location.replace(loginUrl());
        else if (result.status === "redirect") window.location.replace(result.redirectTo);
        else setView(result);
      })
      .catch((caught: Error) => active && setError(caught.message));
    return () => {
      active = false;
    };
  }, []);

  async function decide(approve: boolean) {
    setPending(approve ? "approve" : "deny");
    setError("");
    try {
      const { redirectTo } = await call<{ redirectTo: string }>({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approve, allowEdit: approve && allowEdit }),
      });
      window.location.assign(redirectTo);
    } catch (caught) {
      setError((caught as Error).message);
      setPending(null);
    }
  }

  const feedback = error ? <p className={authStyles.error} role="alert">{error}</p> : null;

  if (!view || view.status === "login" || view.status === "redirect") {
    return error ? (
      <AuthFrame eyebrow="Conectar aplicación" title="No pudimos continuar." description="Volvé a la aplicación e iniciá la conexión otra vez.">
        <div className={authStyles.form}>{feedback}</div>
      </AuthFrame>
    ) : (
      <AuthFrame eyebrow="Conectar aplicación" title="Un momento." description="Estamos revisando la solicitud…">{null}</AuthFrame>
    );
  }

  const account = (
    <p className={authStyles.switcher}>
      Ingresaste como {view.account.email}. <a href={loginUrl()}>Usar otra cuenta</a>
    </p>
  );

  if (view.status === "forbidden") {
    return (
      <AuthFrame
        eyebrow="Conectar aplicación"
        title="Tu cuenta no tiene acceso."
        description={`Para conectar ${view.clientName} necesitás una cuenta de administración, redes o entrenador de juveniles. Pedile el permiso a LUFA.`}
      >
        <div className={authStyles.form}>
          {feedback}
          <button type="button" className={authStyles.secondaryAction} disabled={pending !== null} onClick={() => decide(false)}>
            Volver a {view.clientName}
          </button>
        </div>
        {account}
      </AuthFrame>
    );
  }

  return (
    <AuthFrame
      eyebrow="Conectar aplicación"
      title={`¿Conectar ${view.clientName}?`}
      description={`${view.clientName} va a poder ${allowEdit ? "consultar y editar" : "consultar"} datos de LUFA en tu nombre.`}
    >
      <div className={authStyles.form}>
        {feedback}
        <div className={styles.permissions}>
          <h2>Puede ver</h2>
          <p>Torneos, partidos, posiciones, estadísticas, equipos y planteles, con nombre, número y posición de cada jugador.</p>
          {allowEdit ? (
            <>
              <h2>Puede cambiar</h2>
              <p>Crear y editar torneos y partidos que no empezaron. Cada cambio queda registrado a tu nombre.</p>
            </>
          ) : null}
          <h2>No puede</h2>
          <p>
            {allowEdit
              ? "Tocar equipos, jugadores, Live Match, resultados o estadísticas, ni ver datos de contacto, fechas de nacimiento o información de salud."
              : "Cambiar nada ni ver datos de contacto, fechas de nacimiento o información de salud."}
          </p>
        </div>
        {view.canEdit ? (
          <label className={styles.edit}>
            <input
              type="checkbox"
              checked={allowEdit}
              disabled={pending !== null}
              onChange={(event) => setAllowEdit(event.target.checked)}
            />
            <span>Permitir también crear y editar torneos y partidos</span>
          </label>
        ) : null}
        <p className={styles.destination}>
          {view.isLocalApp ? (
            <>Vas a volver a una aplicación de esta computadora (<strong>{view.redirectHost}</strong>). Continuá sólo si acabás de iniciar la conexión desde {view.clientName}.</>
          ) : (
            <>Vas a volver a <strong>{view.redirectHost}</strong>.</>
          )}
        </p>
        <button type="button" className={authStyles.primaryAction} disabled={pending !== null} onClick={() => decide(true)}>
          {pending === "approve" ? "Conectando…" : `Conectar ${view.clientName}`}
        </button>
        <button type="button" className={authStyles.secondaryAction} disabled={pending !== null} onClick={() => decide(false)}>
          Cancelar
        </button>
      </div>
      {account}
      <p className={styles.note}>Podés desconectarla cuando quieras desde Mi ID Digital.</p>
    </AuthFrame>
  );
}
