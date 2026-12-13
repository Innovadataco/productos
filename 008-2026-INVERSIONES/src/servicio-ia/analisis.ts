/**
 * El análisis a demanda del servicio inv-008-ia («Analizar con IA»): la corrida de UNA tarea cuando el dueño la pide.
 * Las condiciones de PI (26-nov-2026), cada una con su prueba en tests/unit/servicio-ia/analisis.test.ts:
 * - interruptor en config_ia (`analisisDemanda`, apagado por omisión): se lee en CADA pedido, así que apagarlo desde la
 *   pantalla vale sin reiniciar; sin configuración, o con la IA apagada, no corre nada (falla cerrada);
 * - como máximo UNO en curso y UNO en espera: los demás pedidos se descartan (OCUPADO);
 * - un mínimo de 2 minutos entre análisis, en total y no por tarea, contados desde que TERMINÓ el anterior: el que
 *   espera arranca cuando termina el que corre Y se cumplen los 2 minutos; un pedido sin nada en curso antes de ese
 *   plazo se descarta diciendo cuántos segundos faltan (ESPERA_MINIMA);
 * - un pedido a la vez hacia el modelo: solo corre uno, y además el turno (semáforo) del servicio es el mismo de la
 *   corrida diaria y de «Identificar»/«Probar»;
 * - un registro por llamada al terminar (tarea, modelo, inicio, fin y ms), sin cifras del portafolio, y de un error solo
 *   su código, nunca su mensaje.
 * Sin límite de cantidad por día: es decisión de Jelk. El pedido responde enseguida (202) y la app consulta el estado.
 * SIMULACION («Explicar con IA» de /operar) comparte ESTA cola: el mismo 1 en curso, 1 en espera y los 2 minutos, con sus
 * dos interruptores (`analisisDemanda` y `tareas.SIMULACION.activo`) releídos en cada pedido y antes de arrancar el que
 * espera (así se apaga cuando PI pide el Ollama). Lleva su paquete (ya armado por la app y validado) y el estado dice su
 * hash; el registro no lleva cifras ni el hash. Su tope total es de 60 s más un margen: una sola puerta, la local.
 * Puro: el reloj, el temporizador y la corrida se inyectan.
 */
import { corridaDe } from "../ia/config/cableado";
import type { ConfigIaVigente } from "../ia/config/leer";
import { LIMITE_MAX_S, type TareaIa } from "../ia/config/parametros";
import type { PaqueteHechos, TipoCiego } from "../ia/contrato";
import { PATRON_NOMBRE_MODELO_LOCAL } from "../ia/local/modelos";
import { codigoDeError, type EstadoTipo } from "./corrida";

/** El mínimo entre un análisis y el siguiente: 2 minutos, en total. */
export const ESPERA_MINIMA_MS = 120_000;
const MS_POR_S = 1000;
/**
 * El tope total de una corrida: el servicio puede probar dos puertas, cada una con el límite máximo por pedido, más un margen.
 * Pasado el tope se libera el «en curso» (la corrida abandonada sigue sin que nadie la espere) y queda ERROR `TOPE_TOTAL`.
 */
export const TOPE_TOTAL_MS = (2 * LIMITE_MAX_S + 30) * MS_POR_S;
/** El de SIMULACION: una sola puerta (la local), así que el límite máximo por pedido más el mismo margen. */
export const TOPE_TOTAL_SIMULACION_MS = (LIMITE_MAX_S + 30) * MS_POR_S;
/** Las tareas que se piden solo con el nombre (todas menos SIMULACION, que lleva su paquete). */
export type TareaSinPaquete = Exclude<TareaIa, "SIMULACION" | "RECOMENDACION">;
const CODIGO_TOPE_TOTAL = "TOPE_TOTAL";

export type MotivoDescarte = "APAGADO" | "TAREA_INACTIVA" | "OCUPADO" | "ESPERA_MINIMA";
export type ResultadoPedido =
  | { readonly ok: true; readonly lugar: "EN_CURSO" | "EN_ESPERA" }
  | { readonly ok: false; readonly motivo: MotivoDescarte; readonly reintentarEnS?: number };

export interface EstadoAnalisis {
  readonly enCurso: TareaIa | null;
  readonly enEspera: TareaIa | null;
  /** El hash del paquete de SIMULACION que corre o espera (null en las demás tareas): así la app reconoce su pedido. */
  readonly hashEnCurso: string | null;
  readonly hashEnEspera: string | null;
  /** Los segundos que faltan para poder pedir otro (0 si ya se puede). */
  readonly reintentarEnS: number;
  /** `hash` solo en SIMULACION (el del paquete); las demás tareas no lo traen. */
  readonly ultimo: { readonly tarea: TareaIa; readonly estado: EstadoTipo | "ERROR" | "DESCARTADO"; readonly hash?: string } | null;
}

export interface DependenciasAnalisis {
  leerConfig(): Promise<ConfigIaVigente | null>;
  /** La corrida de una sola tarea (correrUna con las dependencias reales; con `paquete`, correrConPaquete de SIMULACION). Puede lanzar. */
  correr(config: ConfigIaVigente, tarea: TareaIa, paquete?: PaqueteHechos<TipoCiego>): Promise<EstadoTipo>;
  /** El instante actual (ms Unix). */
  ahora(): number;
  /** Ejecuta `accion` pasados `ms`. */
  programar(accion: () => void, ms: number): void;
  registrar(mensaje: string): void;
}

export interface AnalisisDemanda {
  pedir(tarea: TareaSinPaquete): Promise<ResultadoPedido>;
  /** SIMULACION: el paquete ya validado (la ruta lo lee con `leerPaquete`); entra a la misma cola. */
  pedirSimulacion(paquete: PaqueteHechos<TipoCiego>): Promise<ResultadoPedido>;
  estado(): EstadoAnalisis;
}

/** Lo que espera o corre en la cola: una tarea y, en SIMULACION, su paquete. */
interface Elemento {
  readonly tarea: TareaIa;
  readonly paquete: PaqueteHechos<TipoCiego> | null;
}

const descarte = (motivo: MotivoDescarte, reintentarEnS?: number): ResultadoPedido =>
  Object.freeze(reintentarEnS === undefined ? { ok: false, motivo } : { ok: false, motivo, reintentarEnS });

/** ¿La configuración deja correr esta tarea a demanda? Si no, el motivo. */
function motivoDeNo(config: ConfigIaVigente | null, tarea: TareaIa): MotivoDescarte | null {
  if (config === null || !config.analisisDemanda || config.modo === "apagado") return "APAGADO";
  return corridaDe(config, tarea).estado === "APAGADO" ? "TAREA_INACTIVA" : null;
}

export function crearAnalisisDemanda(deps: DependenciasAnalisis): AnalisisDemanda {
  let enCurso: Elemento | null = null;
  let enEspera: Elemento | null = null;
  let ultimoFinMs: number | null = null;
  let ultimo: EstadoAnalisis["ultimo"] = null;

  const faltanMs = (): number => (ultimoFinMs === null ? 0 : Math.max(0, ultimoFinMs + ESPERA_MINIMA_MS - deps.ahora()));
  const hashDe = (e: Elemento): { readonly hash: string } | Record<string, never> => (e.paquete === null ? {} : { hash: e.paquete.hash });

  /** El nombre del modelo para el registro: solo con la forma de siempre (el de config_ia podría traer saltos de línea). */
  const modeloParaLog = (config: ConfigIaVigente, tarea: TareaIa): string => {
    const m = config.tareas[tarea].modeloLocal;
    return m === null ? "sin modelo" : PATRON_NOMBRE_MODELO_LOCAL.test(m) ? m : "MODELO_INVALIDO";
  };

  /** Un registro que falla no puede romper el estado ni dejar la espera sin programar. */
  const anotar = (mensaje: string): void => {
    try {
      deps.registrar(mensaje);
    } catch {
      // sin registro no hay nada más que hacer: el servicio sigue.
    }
  };

  const linea = (tarea: TareaIa, config: ConfigIaVigente, inicio: number, fin: number, estado: string, codigo: string | null): string =>
    `análisis a demanda · tarea=${tarea} · modelo=${modeloParaLog(config, tarea)} · inicio=${new Date(inicio).toISOString()} · fin=${new Date(fin).toISOString()} · ms=${fin - inicio} · estado=${estado}${codigo === null ? "" : ` · código=${codigo}`}`;

  /** Corre el elemento (el lugar ya está reservado); al terminar deja el registro y, si hay uno en espera, lo programa. */
  async function correr(elemento: Elemento, config: ConfigIaVigente): Promise<void> {
    const { tarea, paquete } = elemento;
    const inicio = deps.ahora();
    let estado: EstadoTipo | "ERROR" = "ERROR";
    let codigo: string | null = null;
    try {
      const topeMs = tarea === "SIMULACION" ? TOPE_TOTAL_SIMULACION_MS : TOPE_TOTAL_MS;
      const tope = new Promise<"TOPE">((resolver) => deps.programar(() => resolver("TOPE"), topeMs));
      const trabajo = Promise.resolve().then(() => (paquete === null ? deps.correr(config, tarea) : deps.correr(config, tarea, paquete)));
      trabajo.catch(() => undefined); // si pierde la carrera y falla después, nadie lo espera: no es un rechazo sin captura
      const r = await Promise.race([trabajo, tope]);
      if (r === "TOPE") codigo = CODIGO_TOPE_TOTAL;
      else estado = r;
    } catch (error) {
      codigo = codigoDeError(error);
    }
    const fin = deps.ahora();
    ultimoFinMs = fin;
    ultimo = Object.freeze({ tarea, estado, ...hashDe(elemento) });
    enCurso = null;
    // Primero la espera, después el registro: si el registro falla, la espera no se pierde.
    if (enEspera !== null) deps.programar(() => void arrancarEnEspera().catch(() => undefined), faltanMs());
    anotar(linea(tarea, config, inicio, fin, estado, codigo));
  }

  async function arrancarEnEspera(): Promise<void> {
    const elemento = enEspera;
    if (elemento === null || enCurso !== null) return;
    const { tarea } = elemento;
    // Se reserva el lugar ANTES de leer la configuración: un pedido que llegue en ese hueco ya ve «en curso».
    enEspera = null;
    enCurso = elemento;
    let entregado = false;
    try {
      let config: ConfigIaVigente | null = null;
      try {
        config = await deps.leerConfig();
      } catch {
        config = null;
      }
      // Si mientras esperaba se apagó el interruptor (o la tarea), o la base no contesta, no arranca: queda dicho.
      if (config === null || motivoDeNo(config, tarea) !== null) {
        const ahora = deps.ahora();
        ultimo = Object.freeze({ tarea, estado: "DESCARTADO" as const, ...hashDe(elemento) });
        anotar(`análisis a demanda · tarea=${tarea} · modelo=${config === null ? "sin modelo" : modeloParaLog(config, tarea)} · inicio=${new Date(ahora).toISOString()} · fin=${new Date(ahora).toISOString()} · ms=0 · estado=DESCARTADO`);
        return;
      }
      entregado = true;
      await correr(elemento, config);
    } finally {
      // Si algo lanzó antes de entregarle el turno a `correr`, el lugar reservado no se queda ocupado para siempre.
      if (!entregado) enCurso = null;
    }
  }

  /** Un pedido de cualquier tarea: los interruptores se leen AHORA y todo lo que sigue es síncrono (dos pedidos a la vez no se cruzan). */
  async function solicitar(elemento: Elemento): Promise<ResultadoPedido> {
    const config = await deps.leerConfig();
    const motivo = motivoDeNo(config, elemento.tarea);
    if (motivo !== null || config === null) return descarte(motivo ?? "APAGADO");
    if (enCurso !== null) {
      if (enEspera !== null) return descarte("OCUPADO");
      enEspera = elemento;
      return Object.freeze({ ok: true, lugar: "EN_ESPERA" });
    }
    if (enEspera !== null) return descarte("OCUPADO");
    const faltan = faltanMs();
    if (faltan > 0) return descarte("ESPERA_MINIMA", Math.ceil(faltan / MS_POR_S));
    enCurso = elemento;
    void correr(elemento, config).catch(() => undefined);
    return Object.freeze({ ok: true, lugar: "EN_CURSO" });
  }

  return Object.freeze({
    // SIMULACION lleva su paquete: por este camino (solo el nombre) no se pide.
    pedir: (tarea: TareaSinPaquete): Promise<ResultadoPedido> => (tarea === ("SIMULACION" as string) || tarea === ("RECOMENDACION" as string) ? Promise.resolve(descarte("TAREA_INACTIVA")) : solicitar({ tarea, paquete: null })),
    pedirSimulacion: (paquete: PaqueteHechos<TipoCiego>): Promise<ResultadoPedido> => (paquete.tipo === "SIMULACION" ? solicitar({ tarea: "SIMULACION", paquete }) : Promise.resolve(descarte("TAREA_INACTIVA"))),
    estado(): EstadoAnalisis {
      return Object.freeze({
        enCurso: enCurso?.tarea ?? null,
        enEspera: enEspera?.tarea ?? null,
        hashEnCurso: enCurso?.paquete?.hash ?? null,
        hashEnEspera: enEspera?.paquete?.hash ?? null,
        reintentarEnS: enEspera === null && enCurso === null ? Math.ceil(faltanMs() / MS_POR_S) : 0,
        ultimo,
      });
    },
  });
}
