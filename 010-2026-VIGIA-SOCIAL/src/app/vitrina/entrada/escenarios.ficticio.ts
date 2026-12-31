/**
 * Variantes de las pantallas de entrada que muestra la vitrina. Todo es inventado.
 * Lo que llega en la dirección es texto de fuera: solo elige entre listas cerradas y nunca se pinta.
 */
import type { Equipo, EstadoEntrada } from "../../../pantallas/entrada/contrato";

export type Parametros = Readonly<Record<string, string | readonly string[] | undefined>>;

export interface Escenario {
  readonly estado: EstadoEntrada;
  readonly equipo: Equipo;
  /** Si la simulación debe fallar cuando «el equipo» responda. */
  readonly falla: boolean;
}

const sinEspera = { esperando: false } as const;

/** La sesión cerrada se arma aparte: depende del motivo. */
const ESTADOS = {
  primera: { tipo: "primera", ...sinEspera },
  que_guarda: { tipo: "que_guarda", ...sinEspera },
  registrado: { tipo: "registrado", ...sinEspera },
  registro_fallido: { tipo: "registro_fallido", ...sinEspera },
  enlace_no_sirve: { tipo: "enlace_no_sirve" },
  entrar: { tipo: "entrar", ...sinEspera },
  entrada_fallida: { tipo: "entrada_fallida", ...sinEspera },
  celular_perdido: { tipo: "celular_perdido" },
  sesion_cerrada: { tipo: "sesion_cerrada", ...sinEspera },
  equipo_no_sirve: { tipo: "equipo_no_sirve" },
  sin_conexion: { tipo: "sin_conexion", ...sinEspera },
  dentro: { tipo: "dentro" },
  enlace_sin_codigo: { tipo: "enlace_sin_codigo" },
  no_responde: { tipo: "no_responde", ...sinEspera },
  ya_registrado: { tipo: "ya_registrado", ...sinEspera },
  sin_cliente: { tipo: "sin_cliente", ...sinEspera },
  varios_clientes: { tipo: "varios_clientes", ...sinEspera },
  registro_incierto: { tipo: "registro_incierto", ...sinEspera },
} as const satisfies Readonly<Record<EstadoEntrada["tipo"], EstadoEntrada>>;

export const VARIANTES: readonly { readonly nombre: string; readonly parametros: Parametros }[] = [
  ...Object.keys(ESTADOS).map((estado) => ({ nombre: estado, parametros: { estado } })),
  { nombre: "sesion_inactividad", parametros: { estado: "sesion_cerrada", motivo: "inactividad" } },
  { nombre: "preparando", parametros: { estado: "entrar", preparacion: "breve" } },
  { nombre: "preparando_lento", parametros: { estado: "entrar", preparacion: "lenta" } },
  { nombre: "no_pudo_prepararse", parametros: { estado: "entrar", preparacion: "fallo" } },
  { nombre: "listo_tras_fallar", parametros: { estado: "entrar", preparacion: "lista" } },
  { nombre: "sesion_leyendo", parametros: { estado: "sesion_cerrada", motivo: "inactividad", leyendo: "1" } },
];

const esNombre = (valor: unknown): valor is keyof typeof ESTADOS =>
  typeof valor === "string" && Object.hasOwn(ESTADOS, valor);

function elegirEstado({ estado, motivo, leyendo }: Parametros): EstadoEntrada {
  const nombre = esNombre(estado) ? estado : "primera";
  if (nombre === "sesion_cerrada" && motivo === "inactividad") {
    return { tipo: nombre, motivo, leyendo: leyendo === "1", ...sinEspera };
  }
  return ESTADOS[nombre];
}

/** La espera solo existe en las pantallas que la tienen. `ventanaAbierta`: el «equipo» está pidiendo la cara. */
export const conEspera = (estado: EstadoEntrada, ventanaAbierta = false): EstadoEntrada =>
  "esperando" in estado ? { ...estado, esperando: true, ...(ventanaAbierta && { ventanaAbierta }) } : estado;

function conPreparacion(estado: EstadoEntrada, preparacion: Parametros[string]): EstadoEntrada {
  if (!("esperando" in estado)) return estado;
  if (preparacion === "breve") return { ...estado, preparando: "ventana" };
  if (preparacion === "lenta") return { ...estado, preparando: "ventana", preparacion };
  return preparacion === "fallo" || preparacion === "lista" ? { ...estado, preparacion } : estado;
}

/** Ausente, desconocido o repetido (llega como arreglo): el valor por omisión. */
export function elegirEscenario(parametros: Parametros): Escenario {
  const estado = conPreparacion(elegirEstado(parametros), parametros.preparacion);
  return {
    estado: parametros.espera === "1" ? conEspera(estado) : estado,
    equipo: parametros.equipo === "computador" ? "computador" : "celular",
    falla: parametros.resultado === "falla",
  };
}
