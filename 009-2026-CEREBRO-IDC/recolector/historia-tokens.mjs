/**
 * Historia de tokens por DIA (`cerebro-tokens-dia.jsonl`, contrato v0.6): una linea por dia CERRADO,
 * `{"fecha":"AAAA-MM-DD","roles":{rol:[4]},"origen":"recolector"|"reconstruido"|"recuperado"}`
 * («recuperado»: un dia que el residente completo despues de un hueco, por haber estado caido a la medianoche o en el cambio de mes). Solo CRECE: se abre en
 * `O_APPEND|O_CREAT|O_NOFOLLOW` con modo 0600, nunca se reescribe ni se trunca; una fecha que ya esta no se agrega; las lineas corruptas o
 * invalidas se saltan al leer SIN tocarlas; la carpeta no se crea si falta; un enlace simbolico se rechaza y un archivo con permisos
 * para otros no se escribe. Solo lleva roles de la lista cerrada y cifras: ningun id, titulo ni ruta. `completo_desde` es su fecha mas antigua.
 */
import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import { abrirRegular } from './lectura.mjs';
import { saltoPendiente } from './salto-final.mjs';
import { ok, falla } from './resultado.mjs';
import { ROLES_TOKENS, MONITOR_TOKENS_MAX, TOKENS_CLASES } from '../sitio/esquema/monitor-esquema.mjs';
import { FORMATOS_FECHA } from '../sitio/esquema/fecha-bogota.mjs';

/** Tope de lo que se lee del archivo: una linea por dia son unos cientos de bytes; esto cubre decadas. */
const TOPE_LECTURA_BYTES = 8 * 1024 * 1024;
const ORIGENES = Object.freeze(['recolector', 'reconstruido', 'recuperado']);
const SIN_OTROS = 0o077;
const MODO = 0o600;
const RE_FECHA = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const esConteo = (v) => Number.isSafeInteger(v) && v >= 0 && v <= MONITOR_TOKENS_MAX;
const tiposValidos = (v) => Array.isArray(v) && v.length === TOKENS_CLASES.length && v.every(esConteo) && v.some((n) => n > 0);

/** @returns {boolean} la fila tiene la forma de una linea de la historia (fecha real, roles de la lista con sus 4 tipos, origen conocido) */
export function filaValida(fila) {
  if (!esObjeto(fila) || Object.keys(fila).length !== 3) return false;
  if (typeof fila.fecha !== 'string' || !RE_FECHA.test(fila.fecha) || !FORMATOS_FECHA.fecha(fila.fecha)) return false;
  if (!ORIGENES.includes(fila.origen) || !esObjeto(fila.roles)) return false;
  return Object.entries(fila.roles).every(([rol, tipos]) => ROLES_TOKENS.includes(rol) && tiposValidos(tipos));
}

/**
 * @param {unknown} ruta ruta absoluta del archivo
 * @returns {Promise<Readonly<{ok: true, valor: {completoDesde: string|null, dias: Map<string, object>}}|{ok: false, codigo: string}>>}
 *   sin archivo, historia vacia; un enlace o un archivo que no se puede leer es `ok: false`
 */
export async function leerHistoria(ruta) {
  if (ruta === null || ruta === undefined) return ok({ completoDesde: null, dias: new Map() });
  const abierto = await abrirRegular(ruta);
  if (!abierto.ok) return abierto.codigo === 'AUSENTE' ? ok({ completoDesde: null, dias: new Map() }) : falla('ILEGIBLE');
  const { manejador, st } = abierto.valor;
  try {
    if (st.size > TOPE_LECTURA_BYTES) return falla('ILEGIBLE');
    const texto = (await manejador.readFile()).toString('utf8');
    const dias = new Map();
    for (const crudo of texto.split('\n')) {
      let fila;
      try { fila = JSON.parse(crudo); } catch { continue; }
      if (filaValida(fila) && !dias.has(fila.fecha)) dias.set(fila.fecha, fila.roles);
    }
    const fechas = [...dias.keys()].sort();
    return ok({ completoDesde: fechas[0] ?? null, dias });
  } catch {
    return falla('ILEGIBLE');
  } finally {
    await manejador.close().catch(() => {});
  }
}

/**
 * Agrega al FINAL las filas cuya fecha aun no esta. No crea la carpeta, no reescribe y no trunca.
 * @param {unknown} ruta ruta absoluta del archivo
 * @param {Array<{fecha: string, roles: object, origen: string}>} filas
 * @returns {Promise<Readonly<{ok: true, valor: number}|{ok: false, codigo: string}>>} `valor`: filas escritas
 */
export async function agregarDias(ruta, filas) {
  const previa = await leerHistoria(ruta);
  if (!previa.ok) return previa;
  const nuevas = [];
  const vistas = new Set();
  for (const f of filas) {
    if (filaValida(f) && !previa.valor.dias.has(f.fecha) && !vistas.has(f.fecha)) { vistas.add(f.fecha); nuevas.push(f); }
  }
  if (nuevas.length === 0) return ok(0);
  let manejador;
  try {
    manejador = await fs.open(ruta, constants.O_RDWR | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW, MODO);
    const st = await manejador.stat();
    if (!st.isFile() || (st.mode & SIN_OTROS) !== 0) return falla('MODO');
    const texto = await saltoPendiente(manejador, st.size) + nuevas.map((f) => `${JSON.stringify(f)}\n`).join('');
    // Un archivo que pasaria el tope de lectura quedaria ILEGIBLE para siempre (solo crece): se rechaza ANTES de escribir.
    if (st.size + Buffer.byteLength(texto) > TOPE_LECTURA_BYTES) return falla('TOPE');
    await manejador.write(texto);
    return ok(nuevas.length);
  } catch {
    return falla('ESCRITURA');
  } finally {
    await manejador?.close().catch(() => {});
  }
}
