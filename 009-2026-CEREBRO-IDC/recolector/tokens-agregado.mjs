/**
 * Tokens de Claude Code de este Mac (contrato `monitor-5`, campo `tokens`), en PURO: una linea de transcripcion
 * (`leerUso`) y el agregado del mes en memoria (`crearAgregado`). Nada de esto toca el disco, el reloj ni el estado.
 *
 * Se cuenta el objeto `usage` de cada linea `assistant` (sesiones, subagentes y tareas programadas): `output_tokens` es salida,
 * `input_tokens` entrada, `cache_creation_input_tokens` cache escrita y `cache_read_input_tokens` cache leida. Una respuesta que se
 * repite en varias lineas (un bloque por linea) cuenta UNA vez, con la clave `message.id` + `requestId`; si una repeticion trae un
 * valor mayor (la salida va creciendo mientras llega) se suma solo la diferencia. La clave y las respuestas vistas viven solo en
 * memoria: nunca en disco, en `monitor.json` ni en `--estado`. Del agregado solo salen sumas: por hora de hoy, por dia del mes y
 * por clase; ningun id, sesion, ruta, proyecto ni modelo.
 * Ademas se acumula por CONVERSACION (la que pasa quien suma; por omision una sola): al armar `por_rol` cada conversacion se resuelve a su
 * rol (`rolDe`) y solo salen sumas por rol. Los totales de `hoy`, `mes`, `ahora_por_minuto` y `ultimos_60_min` (los 60 minutos hasta el actual, suma de las 4 clases por minuto; lo no leido es 0) no dependen de eso.
 * Dia y mes son de Bogota (UTC-5 fijo). Una linea con hora posterior a la de la corrida se guarda (si es de hasta 5 minutos despues) pero no sale hasta que le toca: la hora por venir va en 0.
 */
import { paredBogota, generada } from './tiempo.mjs';
import { MINUTO_MS } from './constantes.mjs';
import { MAXIMO_LINEA } from './transcripcion.mjs';
import { TOKENS_CLASES, TOKENS_MINUTOS } from '../sitio/esquema/monitor-esquema.mjs';
import { armarPorRol, celdasPorRol, totalesPorHora, SIN_HISTORIA, UMBRAL_POR_OMISION } from './tokens-por-rol.mjs';

const RE_ISO = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?Z$/;
const RE_CLAVE = /^[A-Za-z0-9_-]{1,100}$/;
const FUENTE = 'claude-code-mac';
const HORAS = 24;
const DIAS_MAX = 31;
const CLASES = TOKENS_CLASES.length;
/** Una respuesta real no pasa de unos cientos de miles por clase: lo que pase de este tope es un archivo ajeno o roto y esa linea no cuenta. */
export const TOPE_CLASE = 2 ** 27;
/** Respuestas distintas que se recuerdan en memoria (un mes real tiene decenas de miles); al pasar este tope el agregado dice «sin dato». */
export const TOPE_RESPUESTAS = 1000 * 1000;
/** Una respuesta con una cifra fuera de rango (negativa, fraccion, mas de `TOPE_CLASE`): se descarta y se cuenta aparte, sin tumbar el total. */
export const DESCARTADA = Object.freeze({ descartada: true });
const VENTANA_AHORA_MIN = 5;
/** Minutos que se guardan hacia atras: los de la serie `ultimos_60_min` mas 5 de margen (la ventana de «Ahora» es de 5 y cabe dentro). */
const MINUTOS_GUARDADOS = TOKENS_MINUTOS + 5;
/** Una linea puede llevar una hora un poco posterior a la de la corrida (se escribio mientras el lector avanzaba): se guarda y `instantanea` la deja fuera hasta que le toque. */
const MARGEN_FUTURO_MS = 5 * MINUTO_MS;

/** La conversacion de quien suma sin decirla (las pruebas del agregado solo). */
const CONVERSACION_UNICA = '';

const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const esConteo = (v) => Number.isSafeInteger(v) && v >= 0 && v <= TOPE_CLASE;

/**
 * @param {unknown} crudo una linea del JSONL
 * @returns {{ms: number, clave: string, clases: number[]}|typeof DESCARTADA|null} `clases` en el orden de `TOKENS_CLASES` (salida, entrada, cache escrita, cache leida);
 *   `DESCARTADA` si es una respuesta del asistente con una cifra fuera de rango (el tope es POR RESPUESTA y por clase, no sobre las sumas); `null` si no es una respuesta con uso
 */
export function leerUso(crudo) {
  if (typeof crudo !== 'string' || crudo.length === 0 || crudo.length > MAXIMO_LINEA || !crudo.includes('"usage"')) return null;
  let o;
  try {
    o = JSON.parse(crudo);
  } catch {
    return null;
  }
  if (!esObjeto(o) || o.type !== 'assistant' || !esObjeto(o.message) || !esObjeto(o.message.usage)) return null;
  if (typeof o.timestamp !== 'string' || !RE_ISO.test(o.timestamp)) return null;
  const ms = Date.parse(o.timestamp);
  const u = o.message.usage;
  const clases = [u.output_tokens, u.input_tokens, u.cache_creation_input_tokens, u.cache_read_input_tokens].map((v) => (v === undefined || v === null ? 0 : v));
  if (!Number.isFinite(ms)) return null;
  if (!clases.every(esConteo)) return DESCARTADA;
  const { id } = o.message;
  const clave = typeof id === 'string' && RE_CLAVE.test(id) && typeof o.requestId === 'string' && RE_CLAVE.test(o.requestId)
    ? `${id}|${o.requestId}` : (typeof o.uuid === 'string' && RE_CLAVE.test(o.uuid) ? `u:${o.uuid}` : null);
  return clave === null ? null : { ms, clave, clases };
}

const diasDelMes = (anio, mes) => new Date(Date.UTC(anio, mes, 0)).getUTCDate();
const sumar = (lista) => lista.reduce((a, b) => a + b, 0);

/**
 * El agregado de UN mes de Bogota. Una linea de otro mes no entra: al cambiar el mes se crea otro agregado.
 * @param {{anio: number, mes: number}} mes mes 1-12
 */
export function crearAgregado({ anio, mes }) {
  const dias = diasDelMes(anio, mes);
  /** Por (dia, hora): las 4 clases. */
  const celdas = new Float64Array(DIAS_MAX * HORAS * CLASES);
  /** clave -> [indice de celda, minuto, salida, entrada, escrita, leida]: lo ya contado de esa respuesta. */
  const vistas = new Map();
  /** minuto (ms / un minuto) -> total de esa respuesta en ese minuto, solo los ultimos `MINUTOS_GUARDADOS`. */
  const minutos = new Map();
  /** conversacion -> celda (dia, hora) -> las 4 clases; solo celdas con datos. */
  const convs = new Map();
  /** minuto -> conversacion -> total de ese minuto, los ultimos `MINUTOS_GUARDADOS`. */
  const minutosConv = new Map();
  const estado = { ultimoMs: null, minutoMaximo: 0, lleno: false };

  const sumarMinuto = (minuto, cantidad, conv) => {
    if (minuto < estado.minutoMaximo - MINUTOS_GUARDADOS) return;
    minutos.set(minuto, (minutos.get(minuto) ?? 0) + cantidad);
    const delMinuto = minutosConv.get(minuto) ?? new Map();
    delMinuto.set(conv, (delMinuto.get(conv) ?? 0) + cantidad);
    minutosConv.set(minuto, delMinuto);
    if (minuto > estado.minutoMaximo) {
      estado.minutoMaximo = minuto;
      for (const k of minutos.keys()) if (k < minuto - MINUTOS_GUARDADOS) { minutos.delete(k); minutosConv.delete(k); }
    }
  };

  /** Suma `mas` (una clase) a la celda de la conversacion. */
  const sumarConversacion = (conv, celda, clase, mas) => {
    const celdas = convs.get(conv) ?? new Map();
    const v = celdas.get(celda) ?? [0, 0, 0, 0];
    v[clase] += mas;
    celdas.set(celda, v);
    convs.set(conv, celdas);
  };

  return {
    anio,
    mes,
    /** @returns {number} cuantas conversaciones distintas tienen respuestas contadas (solo el conteo; ningun id sale) */
    conversaciones: () => convs.size,
    /** @returns {Map<string, Map<number, number>>} rol -> clave de hora (`claveHora`) -> total (4 clases) de las horas del mes hasta la hora de `ahoraMs`; solo sumas */
    horas(ahoraMs, rolDe) {
      return totalesPorHora(celdasPorRol(convs, rolDe, paredBogota(ahoraMs)), anio, mes);
    },
    /**
     * @param {{ms: number, clave: string, clases: number[]}} uso lo que da `leerUso`
     * @param {number} ahoraMs la hora de la corrida: una respuesta de mas de 5 minutos despues no se cuenta (reloj roto o archivo ajeno)
     * @param {string} [conv] la conversacion de la respuesta (el nombre de su archivo; un subagente, la de su madre); solo en memoria
     * @returns {boolean} si sumo algo
     */
    sumar(uso, ahoraMs, conv = CONVERSACION_UNICA) {
      if (uso.ms > ahoraMs + MARGEN_FUTURO_MS) return false;
      const p = paredBogota(uso.ms);
      if (p.anio !== anio || p.mes !== mes) return false;
      const previa = vistas.get(uso.clave);
      if (previa === undefined && vistas.size >= TOPE_RESPUESTAS) {
        estado.lleno = true;
        return false;
      }
      const celda = previa === undefined ? ((p.dia - 1) * HORAS + p.hora) * CLASES : previa[0];
      const minuto = previa === undefined ? Math.floor(uso.ms / MINUTO_MS) : previa[1];
      const registro = previa ?? [celda, minuto, 0, 0, 0, 0];
      let nuevo = 0;
      for (let c = 0; c < CLASES; c += 1) {
        const mas = Math.max(0, uso.clases[c] - registro[2 + c]);
        registro[2 + c] += mas;
        celdas[celda + c] += mas;
        if (mas > 0) sumarConversacion(conv, celda / CLASES, c, mas);
        nuevo += mas;
      }
      vistas.set(uso.clave, registro);
      if (nuevo > 0) sumarMinuto(minuto, nuevo, conv);
      if (estado.ultimoMs === null || uso.ms > estado.ultimoMs) estado.ultimoMs = uso.ms;
      return nuevo > 0;
    },
    /**
     * Las cifras para `monitor.json` a la hora `ahoraMs` (lo posterior a esa hora de Bogota se deja fuera, para que cuadre con `generado`).
     * @param {{sinLeer?: number, rolDe?: (conv: string) => string, esTarea?: (conv: string) => boolean, historia?: object, umbral?: number}} [leido] `sinLeer`: archivos y subcarpetas del mes que no se pudieron leer (la cifra es parcial si es > 0);
     *   `rolDe`: el rol de una conversacion (por omision todo es `otras`); `esTarea`: si es una tarea programada (por omision ninguna; solo parte `otras_hoy`); `historia`, `historiaHora` y `umbral` (veces) son de `por_rol`
     * @returns {object|null} el campo `tokens` completo, o `null` si `ahoraMs` no es del mes de este agregado o se paso el tope de respuestas
     */
    instantanea(ahoraMs, { sinLeer = 0, rolDe = () => 'otras', esTarea = () => false, historia = SIN_HISTORIA, umbral = UMBRAL_POR_OMISION, historiaHora = null } = {}) {
      const p = paredBogota(ahoraMs);
      if (estado.lleno || p.anio !== anio || p.mes !== mes) return null;
      const porHora = Array.from({ length: HORAS }, () => 0);
      const clases = Array.from({ length: CLASES }, () => 0);
      const porDia = Array.from({ length: dias }, () => 0);
      for (let dia = 1; dia <= p.dia; dia += 1) {
        for (let hora = 0; hora < HORAS && (dia < p.dia || hora <= p.hora); hora += 1) {
          for (let c = 0; c < CLASES; c += 1) {
            const v = celdas[((dia - 1) * HORAS + hora) * CLASES + c];
            porDia[dia - 1] += v;
            if (dia === p.dia) { porHora[hora] += v; clases[c] += v; }
          }
        }
      }
      const minutoActual = Math.floor(ahoraMs / MINUTO_MS);
      let reciente = 0;
      for (let m = minutoActual - VENTANA_AHORA_MIN + 1; m <= minutoActual; m += 1) reciente += minutos.get(m) ?? 0;
      return {
        fuente: FUENTE,
        ahora_por_minuto: Math.round(reciente / VENTANA_AHORA_MIN),
        ultimos_60_min: Array.from({ length: TOKENS_MINUTOS }, (_, i) => minutos.get(minutoActual - TOKENS_MINUTOS + 1 + i) ?? 0),
        hoy: {
          fecha: `${anio}-${String(mes).padStart(2, '0')}-${String(p.dia).padStart(2, '0')}`,
          total: sumar(porHora),
          por_hora: porHora,
          clases: Object.fromEntries(TOKENS_CLASES.map((nombre, c) => [nombre, clases[c]])),
        },
        mes: { mes: `${anio}-${String(mes).padStart(2, '0')}`, total: sumar(porDia), por_dia: porDia },
        sin_leer: sinLeer,
        ultimo_dato: estado.ultimoMs === null ? null : generada(Math.min(estado.ultimoMs, ahoraMs)),
        por_rol: armarPorRol({ anio, mes, p, convs, minutosConv, minutoActual, rolDe, esTarea, historia, umbral, historiaHora }),
      };
    },
  };
}
