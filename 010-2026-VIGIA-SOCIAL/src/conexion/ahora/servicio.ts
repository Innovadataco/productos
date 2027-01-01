/** Las rutas de «Ahora» y la de salir, desde el navegador. Ninguna respuesta se cree sin mirar su forma. */
import type { LecturaAhora, RespuestaAhora } from "../../pantallas/contrato/ahora";
import { AJUSTE_ILEGIBLE, MOTIVO_PAUSA, MOTIVO_SIN_ANALIZAR } from "../../pantallas/ahora/textos";
import type { CargaAhora } from "./cuerpos";

/** La base corta a los 15 s. */
export const PLAZO_MS = 30_000;

/** `fuera`: ya no hay sesión. `fallo`: no se sabe; la sesión puede seguir viva. `sinConexion`: el pedido no llegó. */
export type Traida<C> =
  | ({ readonly tipo: "bien" } & C)
  | { readonly tipo: "fuera" }
  | { readonly tipo: "fallo"; readonly sinConexion?: true };
export type Contestada = { readonly respuesta: RespuestaAhora; readonly carga: CargaAhora };

export interface ServicioAhora {
  cargar(): Promise<Traida<{ readonly carga: CargaAhora }>>;
  preguntar(opcionId: string): Promise<Traida<Contestada>>;
  /** Si de verdad quedó por fuera. */
  salir(): Promise<boolean>;
}

type Objeto = Readonly<Record<string, unknown>>;
const FALLO = { tipo: "fallo" } as const;
const SIN_CONEXION = { tipo: "fallo", sinConexion: true } as const;
const FUERA = { tipo: "fuera" } as const;

const esObjeto = (valor: unknown): valor is Objeto => typeof valor === "object" && valor !== null && !Array.isArray(valor);
const conTexto = (valor: unknown): valor is Objeto => esObjeto(valor) && typeof valor.id === "string" && typeof valor.texto === "string";

const NIVELES: ReadonlySet<unknown> = new Set(["calma", "alerta", null]);
const esMomento = (valor: unknown): boolean => esObjeto(valor) && typeof valor.etiqueta === "string";
const esMomentoONulo = (valor: unknown): boolean => valor === null || esMomento(valor);
const esClaveDe = (textos: object, clave: unknown): boolean => typeof clave === "string" && Object.hasOwn(textos, clave);
const LECTURAS: Readonly<Record<LecturaAhora["tipo"], (lectura: Objeto) => boolean>> = {
  al_dia: ({ ultima }) => esMomento(ultima),
  atrasada: ({ ultima }) => esMomento(ultima),
  en_pausa: ({ motivo, ultima, hasta }) => esClaveDe(MOTIVO_PAUSA, motivo) && esMomentoONulo(ultima) && esMomentoONulo(hasta),
  primera_lectura: () => true,
  sin_conectar: ({ ultima }) => esMomentoONulo(ultima),
};
const esLectura = (valor: unknown): boolean =>
  esObjeto(valor) && esClaveDe(LECTURAS, valor.tipo) && LECTURAS[valor.tipo as LecturaAhora["tipo"]](valor);

function sonPendientes(valor: unknown): boolean {
  if (!esObjeto(valor) || typeof valor.porRevisar !== "number" || typeof valor.vencidas !== "number") return false;
  const { sinAnalizar } = valor;
  if (sinAnalizar === null) return true;
  return (
    esObjeto(sinAnalizar) && typeof sinAnalizar.cantidad === "number" && esMomento(sinAnalizar.desde) &&
    esClaveDe(MOTIVO_SIN_ANALIZAR, sinAnalizar.motivo)
  );
}

/** Falta si no hay nada que avisar. */
const esAjuste = (valor: unknown): boolean => valor === undefined || esClaveDe(AJUSTE_ILEGIBLE, valor);

/** Lo que la pantalla lee sin preguntar: si falta, es otra versión del servidor o no contestó él. */
function esCarga(valor: unknown): valor is CargaAhora {
  if (!esObjeto(valor)) return false;
  if (valor.tipo === "sin_datos") return esLectura(valor.lectura) && esAjuste(valor.ajuste);
  if (valor.tipo !== "datos" || !esObjeto(valor.datos)) return false;
  const { mensaje, horas, lectura, pendientes, ajuste } = valor.datos;
  return (
    conTexto(mensaje) && NIVELES.has(mensaje.nivel) && Array.isArray(mensaje.opciones) && mensaje.opciones.every(conTexto) &&
    Array.isArray(horas) && esLectura(lectura) && sonPendientes(pendientes) && esAjuste(ajuste)
  );
}

const esRespuesta = (valor: unknown): valor is RespuestaAhora =>
  conTexto(valor) && esObjeto(valor.pregunta) && typeof valor.pregunta.texto === "string" && esMomento(valor.calculada);

export function crearServicioAhora(traer: typeof fetch = (url, opciones) => fetch(url, opciones)): ServicioAhora {
  async function pedir<C>(ruta: string, opciones: RequestInit, leer: (cuerpo: Objeto) => C | null): Promise<Traida<C>> {
    let respuesta: Response;
    try {
      // `manual`: con `error`, una redirección se vería igual que no tener red. Su respuesta llega vacía y es un fallo.
      respuesta = await traer(ruta, { ...opciones, redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(PLAZO_MS) });
    } catch (error) {
      // `fetch` rechaza con TypeError cuando no hay red. Si se agota el plazo es otro error: pudo ser el servidor.
      return error instanceof TypeError ? SIN_CONEXION : FALLO;
    }
    try {
      const cuerpo: unknown = await respuesta.json();
      if (!esObjeto(cuerpo)) return FALLO;
      // El 401 de un intermediario no dice nada de la sesión: vale con su cuerpo.
      if (respuesta.status === 401) return cuerpo.estado === "sin_sesion" ? FUERA : FALLO;
      const bueno = respuesta.status === 200 ? leer(cuerpo) : null;
      return bueno ? { tipo: "bien", ...bueno } : FALLO;
    } catch {
      return FALLO;
    }
  }
  /** Sin `mode`: con él, el navegador mandaría `Origin: null`. */
  const enviar = (envia: object): RequestInit => ({
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(envia),
  });

  return {
    cargar: () => pedir("/api/ahora", {}, ({ estado, carga }) => (estado === "listo" && esCarga(carga) ? { carga } : null)),
    preguntar: (opcionId) =>
      pedir("/api/ahora/pregunta", enviar({ opcionId }), ({ estado, respuesta, carga }) =>
        estado === "respondida" && esRespuesta(respuesta) && esCarga(carga) ? { respuesta, carga } : null,
      ),
    salir: async () => {
      const { tipo } = await pedir("/api/acceso/salir", enviar({}), ({ estado }) => (estado === "fuera" ? {} : null));
      return tipo !== "fallo";
    },
  };
}
