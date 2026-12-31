import { z } from "zod";
import { MODALITIES } from "@lufa/sports/entities/Modality";

/**
 * Todo lo que el MCP puede devolver. Los objetos son estrictos a propósito: un
 * campo que no esté escrito acá hace fallar la respuesta en vez de filtrarse.
 * No agregar datos personales, de salud (estado, lesiones) ni nada que
 * permita deducir la edad de un jugador.
 */
export const modalidad = z.enum(MODALITIES);

const ref = z.strictObject({ id: z.string(), nombre: z.string() });

export const jugador = z.strictObject({
  id: z.string(),
  nombre: z.string(),
  numero: z.number().nullable(),
  posicion: z.string(),
  posicionSecundaria: z.string().nullable(),
});

const jugadorDeJugada = z.strictObject({ id: z.string(), nombre: z.string(), numero: z.number().nullable() });

export const torneo = z.strictObject({
  id: z.string(),
  nombre: z.string(),
  modalidad,
  temporada: z.string(),
  anio: z.number(),
  estado: z.string(),
  formato: z.string(),
  fechaInicio: z.string(),
  fechaFin: z.string(),
  fechaFinSuperada: z.boolean(),
  partidos: z.strictObject({ total: z.number(), jugados: z.number(), sinResultado: z.number() }),
});

export const partido = z.strictObject({
  id: z.string(),
  torneo: ref,
  division: ref,
  modalidad,
  etapa: z.string(),
  semana: z.number().nullable(),
  fecha: z.string(),
  hora: z.string(),
  sede: z.string().nullable(),
  cancha: z.number().nullable(),
  local: z.strictObject({ id: z.string().nullable(), nombre: z.string() }),
  visitante: z.strictObject({ id: z.string().nullable(), nombre: z.string() }),
  marcador: z.strictObject({ local: z.number(), visitante: z.number() }).nullable(),
  estado: z.string(),
  sinResultado: z.boolean(),
});

const jugada = z.strictObject({
  periodo: z.string(),
  tiempo: z.string().nullable(),
  tipo: z.string(),
  equipo: ref,
  jugador: jugadorDeJugada.nullable(),
  quarterback: jugadorDeJugada.nullable(),
  forma: z.enum(["pase", "corrida"]).nullable(),
  puntos: z.number(),
});

const posicionFinal = z.strictObject({ posicion: z.number(), equipo: ref });

const balance = {
  jugados: z.number(),
  ganados: z.number(),
  empatados: z.number(),
  perdidos: z.number(),
  puntosAFavor: z.number(),
  puntosEnContra: z.number(),
  diferencia: z.number(),
};

const filaInvitado = z.strictObject({ equipo: ref, ...balance });
const fila = z.strictObject({ posicion: z.number(), equipo: ref, ...balance });

const division = z.strictObject({ id: z.string(), nombre: z.string(), categoria: z.string() });

export const output = {
  listarTorneos: z.strictObject({ torneos: z.array(torneo) }),
  verTorneo: z.strictObject({
    torneo,
    divisiones: z.array(division),
    equipos: z.array(z.strictObject({ id: z.string(), nombre: z.string(), grupo: z.string().nullable(), invitado: z.boolean() })),
    eliminatorias: z.array(partido),
    posicionesFinales: z.array(posicionFinal),
  }),
  listarEquipos: z.strictObject({
    divisiones: z.array(z.strictObject({ ...division.shape, modalidad, equipos: z.array(ref) })),
  }),
  /** Los cambios van en palabras: así no hace falta exponer valores que las consultas no muestran. */
  torneoEditado: z.strictObject({ torneo, cambios: z.array(z.string()), avisos: z.array(z.string()) }),
  partidosCreados: z.strictObject({ partidos: z.array(partido), avisos: z.array(z.string()) }),
  partidoEditado: z.strictObject({ partido, cambios: z.array(z.string()), avisos: z.array(z.string()) }),
  listarPartidos: z.strictObject({ total: z.number(), pagina: z.number(), hayMas: z.boolean(), partidos: z.array(partido) }),
  verPartido: z.strictObject({
    partido,
    puntosPorPeriodo: z.array(z.strictObject({ periodo: z.string(), local: z.number(), visitante: z.number() })),
    jugadasRegistradas: z.boolean(),
    jugadas: z.array(jugada),
    avisos: z.array(z.string()),
  }),
  tablaPosiciones: z.strictObject({
    torneo: ref,
    modalidad,
    tablas: z.array(z.strictObject({ nombre: z.string(), completa: z.boolean(), filas: z.array(fila) })),
    invitados: z.array(filaInvitado),
    avisos: z.array(z.string()),
  }),
  verEquipo: z.strictObject({
    equipo: z.strictObject({ id: z.string(), nombre: z.string(), nombreCorto: z.string().nullable(), modalidad, division }),
    plantel: z.array(jugador),
    torneos: z.array(z.strictObject({ torneo: ref, ...balance })),
    ultimosPartidos: z.array(partido),
    proximosPartidos: z.array(partido),
  }),
  buscarJugadores: z.strictObject({
    total: z.number(),
    jugadores: z.array(jugador.extend({ modalidad, equipos: z.array(ref) })),
  }),
  consultarEstadisticas: z.strictObject({
    modalidad,
    metrica: z.string(),
    agrupadoPor: z.string(),
    provisional: z.boolean(),
    filas: z.array(z.strictObject({ id: z.string(), nombre: z.string(), valor: z.number() })),
    cobertura: z.strictObject({
      partidosJugados: z.number(),
      partidosConJugadas: z.number(),
      touchdowns: z.number(),
      touchdownsSinQuarterback: z.number(),
    }),
    avisos: z.array(z.string()),
  }),
};

export type Partido = z.infer<typeof partido>;
export type Torneo = z.infer<typeof torneo>;
export type Jugador = z.infer<typeof jugador>;
export type Jugada = z.infer<typeof jugada>;
export type JugadorDeJugada = z.infer<typeof jugadorDeJugada>;
