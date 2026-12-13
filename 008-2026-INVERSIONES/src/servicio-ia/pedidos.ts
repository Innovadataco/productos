/**
 * Los pedidos a demanda de la app al servicio inv-008-ia (E6): «Identificar modelos» y «Probar» de /edicion/ia. Puro
 * (sin HTTP): recibe el pedido ya leído y devuelve el estado y el cuerpo. El servidor es `servidor.ts`.
 * - Solo POST /identificar y POST /probar. El resto, 404 o 405.
 * - Token compartido en `authorization: Bearer`, comparado en tiempo constante (sobre sus sha256). Sin él, 401, antes de
 *   mirar nada más.
 * - El destino del Ollama es SIEMPRE el guardado en config_ia: el cuerpo no puede traer uno (claves exactas; 400 si trae
 *   otra cosa). De «Probar» solo se acepta el nombre de un modelo de una tarea ACTIVA de la configuración; la
 *   temperatura y el límite son los guardados.
 * - Uno a la vez (429 si hay otro en curso): «Probar» carga el modelo en el Mac de PI.
 * - POST /analizar `{"tarea"}` (el botón «Analizar con IA») y POST /estado-analisis `{}`: responden enseguida, sin
 *   esperar al modelo; sus condiciones (interruptor, 1 en curso y 1 en espera, 2 minutos entre análisis) son de
 *   `analisis.ts`. No pasan por el «uno a la vez» de arriba: el turno hacia el Mac lo da el semáforo del servicio.
 * - POST /analizar-simulacion `{"paquete"}` (el botón «Explicar con IA» de /operar): el paquete de SIMULACION, armado por
 *   la app, se relee con `leerPaquete` (adulterado, de otro tipo, de otro día de Bogotá o de otra versión de los puntos: 400 PAQUETE_INVALIDO SIN
 *   llamar a la configuración ni a la cola) y entra a la MISMA cola que «Analizar»: 202 con el lugar y el hash, o el descarte.
 * - Una excepción no sale: 500 con un código, sin el mensaje.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { destinoDe, type ConfigIaVigente } from "../ia/config/leer";
import { TAREAS_IA, TAREAS_OBLIGATORIAS } from "../ia/config/parametros";
import type { SondaOllama } from "../ia/config/sonda-ollama";
import { RUTA_ANALIZAR, RUTA_ANALIZAR_SIMULACION, RUTA_ESTADO_ANALISIS, RUTA_IDENTIFICAR, RUTA_PROBAR } from "../ia/config/sonda-servicio";
import { esDe, esObjetoPlano, soloCampos } from "../ia/formas";
import type { AnalisisDemanda, MotivoDescarte } from "./analisis";
import { leerPaqueteDeSimulacion } from "./corrida-simulacion";

export interface PedidoHttp {
  readonly metodo: string;
  readonly ruta: string;
  readonly autorizacion: string | undefined;
  readonly cuerpo: string;
}

export interface RespuestaIa {
  readonly estado: number;
  readonly cuerpo: unknown;
}

export interface DependenciasPedidos {
  readonly token: string;
  leerConfig(): Promise<ConfigIaVigente | null>;
  /** La sonda directa del servicio (con su `fetch` acotado y su turno). */
  readonly sonda: SondaOllama;
  /** El análisis a demanda (los botones «Analizar con IA» y «Explicar con IA»). */
  readonly analisis: AnalisisDemanda;
  /** El día de hoy en Bogotá (AAAA-MM-DD): un paquete de SIMULACION de otro día no entra a la cola. */
  hoyEnBogota(): string;
}

export type Atender = (pedido: PedidoHttp) => Promise<RespuestaIa>;

const MS_POR_S = 1000;
const PREFIJO = "Bearer ";
const RUTAS: readonly string[] = [RUTA_IDENTIFICAR, RUTA_PROBAR, RUTA_ANALIZAR, RUTA_ESTADO_ANALISIS, RUTA_ANALIZAR_SIMULACION];
/** El estado y el código con que sale cada pedido de análisis que se descarta. */
const DESCARTES: Readonly<Record<MotivoDescarte, readonly [number, string]>> = Object.freeze({
  APAGADO: [403, "ANALISIS_APAGADO"], TAREA_INACTIVA: [409, "TAREA_INACTIVA"], OCUPADO: [429, "OCUPADO"], ESPERA_MINIMA: [429, "ESPERA_MINIMA"],
});
const error = (estado: number, codigo: string): RespuestaIa => Object.freeze({ estado, cuerpo: Object.freeze({ error: codigo }) });
const sha256 = (texto: string): Buffer => createHash("sha256").update(texto, "utf8").digest();

/** ¿La cabecera `authorization` trae el token? En tiempo constante. La usan la atención y el filtro previo del servidor. */
export function tokenAutorizado(autorizacion: string | undefined, token: string): boolean {
  if (typeof autorizacion !== "string" || !autorizacion.startsWith(PREFIJO)) return false;
  return timingSafeEqual(sha256(autorizacion.slice(PREFIJO.length)), sha256(token));
}

/** El cuerpo como objeto con exactamente esas claves; null si no. */
function leerCuerpo(cuerpo: string, claves: readonly string[]): Record<string, unknown> | null {
  let datos: unknown;
  try {
    datos = JSON.parse(cuerpo);
  } catch {
    return null;
  }
  return esObjetoPlano(datos) && soloCampos(datos, claves) && claves.every((c) => Object.hasOwn(datos, c)) ? datos : null;
}

const modelosActivos = (config: ConfigIaVigente): readonly string[] =>
  TAREAS_IA.filter((t) => config.tareas[t].activo).map((t) => config.tareas[t].modeloLocal).filter((m): m is string => m !== null);

async function identificar(deps: DependenciasPedidos, cuerpo: string): Promise<RespuestaIa> {
  if (leerCuerpo(cuerpo, []) === null) return error(400, "CUERPO_INVALIDO");
  const destino = destinoDe(await deps.leerConfig());
  if (destino === null) return { estado: 200, cuerpo: { ok: false, motivo: "ERROR_PROVEEDOR", detalle: "SIN_DESTINO" } };
  return { estado: 200, cuerpo: await deps.sonda.identificar(destino) };
}

async function probar(deps: DependenciasPedidos, cuerpo: string): Promise<RespuestaIa> {
  const datos = leerCuerpo(cuerpo, ["modelo"]);
  if (datos === null || typeof datos.modelo !== "string") return error(400, "CUERPO_INVALIDO");
  const config = await deps.leerConfig();
  const destino = destinoDe(config);
  const fallo = (detalle: string): RespuestaIa => ({ estado: 200, cuerpo: { ok: false, etapa: "PING", motivo: "ERROR_PROVEEDOR", detalle, latenciaMs: 0 } });
  if (config === null || destino === null) return fallo("SIN_DESTINO");
  if (!modelosActivos(config).includes(datos.modelo)) return fallo("MODELO_NO_CONFIGURADO");
  return { estado: 200, cuerpo: await deps.sonda.probar(destino, datos.modelo, config.temperaturaCentesimas, config.limiteSegundos * MS_POR_S) };
}

async function analizar(deps: DependenciasPedidos, cuerpo: string): Promise<RespuestaIa> {
  const datos = leerCuerpo(cuerpo, ["tarea"]);
  // «Analizar» pide solo las tareas diarias: SIMULACION lleva su paquete y entra por /analizar-simulacion.
  if (datos === null || !esDe(TAREAS_OBLIGATORIAS, datos.tarea)) return error(400, "CUERPO_INVALIDO");
  const r = await deps.analisis.pedir(datos.tarea);
  if (r.ok) return { estado: 202, cuerpo: { estado: "ACEPTADO", lugar: r.lugar } };
  const [estado, codigo] = DESCARTES[r.motivo];
  return { estado, cuerpo: r.reintentarEnS === undefined ? { error: codigo } : { error: codigo, reintentarEnS: r.reintentarEnS } };
}

async function analizarSimulacion(deps: DependenciasPedidos, cuerpo: string): Promise<RespuestaIa> {
  const datos = leerCuerpo(cuerpo, ["paquete"]);
  if (datos === null) return error(400, "CUERPO_INVALIDO");
  const paquete = leerPaqueteDeSimulacion(datos.paquete);
  // Adulterado, de otro tipo o de otra versión de los puntos (leerPaqueteDeSimulacion), o de otro día: no entra a la cola.
  if (paquete === null || paquete.hoy !== deps.hoyEnBogota()) return error(400, "PAQUETE_INVALIDO");
  const r = await deps.analisis.pedirSimulacion(paquete);
  if (r.ok) return { estado: 202, cuerpo: { estado: "ACEPTADO", lugar: r.lugar, hash: paquete.hash } };
  const [estado, codigo] = DESCARTES[r.motivo];
  return { estado, cuerpo: r.reintentarEnS === undefined ? { error: codigo } : { error: codigo, reintentarEnS: r.reintentarEnS } };
}

function estadoAnalisis(deps: DependenciasPedidos, cuerpo: string): RespuestaIa {
  return leerCuerpo(cuerpo, []) === null ? error(400, "CUERPO_INVALIDO") : { estado: 200, cuerpo: deps.analisis.estado() };
}

export function crearAtencion(deps: DependenciasPedidos): Atender {
  let enCurso = false;
  return async (pedido) => {
    if (!tokenAutorizado(pedido.autorizacion, deps.token)) return error(401, "NO_AUTORIZADO");
    if (!RUTAS.includes(pedido.ruta)) return error(404, "RUTA_DESCONOCIDA");
    if (pedido.metodo !== "POST") return error(405, "METODO_NO_PERMITIDO");
    if (pedido.ruta === RUTA_ANALIZAR || pedido.ruta === RUTA_ESTADO_ANALISIS || pedido.ruta === RUTA_ANALIZAR_SIMULACION) {
      try {
        if (pedido.ruta === RUTA_ANALIZAR_SIMULACION) return await analizarSimulacion(deps, pedido.cuerpo);
        return pedido.ruta === RUTA_ANALIZAR ? await analizar(deps, pedido.cuerpo) : estadoAnalisis(deps, pedido.cuerpo);
      } catch {
        return error(500, "ERROR_INTERNO");
      }
    }
    if (enCurso) return error(429, "OCUPADO");
    enCurso = true;
    try {
      return await (pedido.ruta === RUTA_IDENTIFICAR ? identificar(deps, pedido.cuerpo) : probar(deps, pedido.cuerpo));
    } catch {
      return error(500, "ERROR_INTERNO");
    } finally {
      enCurso = false;
    }
  };
}
