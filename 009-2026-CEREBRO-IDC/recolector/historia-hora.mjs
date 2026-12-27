/**
 * Historia de tokens por HORA (`cerebro-tokens-hora.jsonl`, contrato v0.6), la base de las alertas: una linea por hora cerrada,
 * `{"hora":"AAAA-MM-DDTHH","roles":{rol:total}}` (total = las 4 clases sumadas, cache leida incluida; horas de Bogota; un rol en 0 no va).
 * - Se agrega SOLO al final: `O_APPEND|O_CREAT|O_NOFOLLOW`, modo 0600; una hora que ya esta no se agrega; las lineas corruptas se saltan al leer;
 *   la carpeta no se crea si falta; un enlace simbolico se rechaza y un archivo con permisos para otros no se escribe.
 * - Una vez al dia se poda a los ultimos 15 dias POR REEMPLAZO ATOMICO (`atomico.mjs`: se escribe aparte, modo 600, en la misma carpeta y se
 *   renombra); nunca se edita en sitio. Sin nada que podar no se reescribe. Limite: un agregado entre la lectura y el renombre de la poda se
 *   pierde; el unico que agrega es el residente (que tambien poda, en el mismo hilo), y lo que falte lo vuelve a agregar el siguiente ciclo.
 * Solo lleva roles de la lista cerrada y cifras: ningun id, titulo ni ruta.
 */
import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { abrirRegular } from './lectura.mjs';
import { escribirAtomico } from './atomico.mjs';
import { saltoPendiente } from './salto-final.mjs';
import { ok, falla } from './resultado.mjs';
import { ROLES_TOKENS, MONITOR_TOKENS_MAX } from '../sitio/esquema/monitor-esquema.mjs';
import { FORMATOS_FECHA } from '../sitio/esquema/fecha-bogota.mjs';

const TOPE_LECTURA_BYTES = 16 * 1024 * 1024;
const SIN_OTROS = 0o077;
const MODO = 0o600;
const RE_HORA = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}$/;

const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** @returns {boolean} la fila tiene la forma de una linea de la historia por hora */
export function filaHoraValida(fila) {
  if (!esObjeto(fila) || Object.keys(fila).length !== 2) return false;
  if (typeof fila.hora !== 'string' || !RE_HORA.test(fila.hora) || !FORMATOS_FECHA.hora(fila.hora) || !esObjeto(fila.roles)) return false;
  const roles = Object.entries(fila.roles);
  return roles.length > 0 && roles.every(([rol, total]) => ROLES_TOKENS.includes(rol) && Number.isSafeInteger(total) && total >= 1 && total <= MONITOR_TOKENS_MAX);
}

/**
 * @param {unknown} ruta ruta absoluta
 * @returns {Promise<Readonly<{ok: true, valor: Map<string, object>}|{ok: false, codigo: string}>>} hora -> `{rol: total}`; sin archivo, vacio
 */
export async function leerHoras(ruta) {
  if (ruta === null || ruta === undefined) return ok(new Map());
  const abierto = await abrirRegular(ruta);
  if (!abierto.ok) return abierto.codigo === 'AUSENTE' ? ok(new Map()) : falla('ILEGIBLE');
  const { manejador, st } = abierto.valor;
  try {
    if (st.size > TOPE_LECTURA_BYTES) return falla('ILEGIBLE');
    const horas = new Map();
    for (const crudo of (await manejador.readFile()).toString('utf8').split('\n')) {
      let fila;
      try { fila = JSON.parse(crudo); } catch { continue; }
      if (filaHoraValida(fila) && !horas.has(fila.hora)) horas.set(fila.hora, fila.roles);
    }
    return ok(horas);
  } catch {
    return falla('ILEGIBLE');
  } finally {
    await manejador.close().catch(() => {});
  }
}

/**
 * Agrega al FINAL las horas que aun no estan.
 * @param {unknown} ruta
 * @param {Array<{hora: string, roles: object}>} filas
 * @returns {Promise<Readonly<{ok: true, valor: number}|{ok: false, codigo: string}>>} `valor`: filas escritas
 */
export async function agregarHoras(ruta, filas) {
  const previa = await leerHoras(ruta);
  if (!previa.ok) return previa;
  const nuevas = [];
  for (const f of filas) {
    if (filaHoraValida(f) && !previa.valor.has(f.hora) && !nuevas.some((n) => n.hora === f.hora)) nuevas.push(f);
  }
  if (nuevas.length === 0) return ok(0);
  let manejador;
  try {
    manejador = await fs.open(ruta, constants.O_RDWR | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW, MODO);
    const st = await manejador.stat();
    if (!st.isFile() || (st.mode & SIN_OTROS) !== 0) return falla('MODO');
    await manejador.write(await saltoPendiente(manejador, st.size) + nuevas.map((f) => `${JSON.stringify(f)}\n`).join(''));
    return ok(nuevas.length);
  } catch {
    return falla('ESCRITURA');
  } finally {
    await manejador?.close().catch(() => {});
  }
}

/**
 * Deja solo las horas desde `desdeHora` (`AAAA-MM-DDTHH`, inclusive) reescribiendo el archivo por reemplazo atomico. Sin nada que podar no escribe.
 * @returns {Promise<Readonly<{ok: true, valor: number}|{ok: false, codigo: string}>>} `valor`: horas quitadas
 */
export async function podarHoras(ruta, desdeHora) {
  const leidas = await leerHoras(ruta);
  if (!leidas.ok) return leidas;
  const quedan = [...leidas.valor].filter(([hora]) => hora >= desdeHora).sort(([a], [b]) => (a < b ? -1 : 1));
  const quitadas = leidas.valor.size - quedan.length;
  if (quitadas === 0) return ok(0);
  const contenido = quedan.map(([hora, roles]) => `${JSON.stringify({ hora, roles })}\n`).join('');
  const r = await escribirAtomico({ dir: path.dirname(ruta), nombre: path.basename(ruta), contenido, modo: MODO });
  return r.ok ? ok(quitadas) : falla('ESCRITURA');
}
