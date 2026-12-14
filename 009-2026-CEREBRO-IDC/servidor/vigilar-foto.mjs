// Vigilante de la foto: avisa cuando `foto.json` cambió. La verdad es la tupla (ino, size, mtimeMs) de un
// `lstat` cada REVISION_FOTO_MS; `fs.watch` de la CARPETA (la entrega es un rename atómico: cambia el inodo)
// solo adelanta la revisión, con antirrebote. Nunca lee el contenido: eso lo hace el canal con `leerFoto`.
import { watch } from 'node:fs';
import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { leerArchivo } from './archivo.mjs';
import { ANTIRREBOTE_FOTO_MS, FOTO, REVISION_FOTO_MS, TOPE_FOTO } from './constantes.mjs';

const AUSENTE = new Set(['ENOENT', 'ENOTDIR']);
const SIN_FOTO = 'ausente';
/** Reloj por omisión: resuelve los globales al llamar, para que `mock.timers` los alcance. */
const RELOJ = Object.freeze({
  setTimeout: (...a) => setTimeout(...a),
  clearTimeout: (...a) => clearTimeout(...a),
  setInterval: (...a) => setInterval(...a),
  clearInterval: (...a) => clearInterval(...a),
});

/** Bytes de `foto.json` con las defensas de `leerArchivo` (sin enlaces, un solo enlace duro, dentro del tope); null si no sirve. */
export const leerFoto = (raizReal) => leerArchivo(raizReal, [FOTO], TOPE_FOTO);

/** La tupla de la foto como texto; `ausente` si no existe; null si no se pudo saber (se reintenta). */
async function tuplaDe(ruta) {
  try {
    const { ino, size, mtimeMs } = await lstat(ruta);
    return `${ino}:${size}:${mtimeMs}`;
  } catch (error) {
    return AUSENTE.has(error?.code) ? SIN_FOTO : null;
  }
}

/**
 * @param {{raizReal: string, alCambiar: () => Promise<void>, vigilar?: typeof watch, reloj?: object, revisionMs?: number, antirreboteMs?: number}} opciones
 * @returns {{revisar: () => Promise<boolean>, detener: () => void}} `revisar` resuelve true si llamó a `alCambiar` sin fallar
 */
export function crearVigilante({
  raizReal, alCambiar, vigilar = watch, reloj = RELOJ, revisionMs = REVISION_FOTO_MS, antirreboteMs = ANTIRREBOTE_FOTO_MS,
}) {
  const ruta = join(raizReal, FOTO);
  let vista = null;
  let detenido = false;
  let cola = Promise.resolve();
  let pendiente = null;

  async function uno() {
    if (detenido) return false;
    const actual = await tuplaDe(ruta);
    if (actual === null || actual === vista) return false;
    vista = actual;
    try {
      await alCambiar();
      return true;
    } catch {
      vista = null;
      return false;
    }
  }

  /** Idempotente: una tupla ya vista no llama a nadie. Las revisiones se encolan: nunca corren dos a la vez. */
  function revisar() {
    cola = cola.then(uno);
    return cola;
  }

  function alEvento(_tipo, nombre) {
    if (detenido || (nombre !== null && nombre !== undefined && String(nombre) !== FOTO)) return;
    reloj.clearTimeout(pendiente);
    pendiente = reloj.setTimeout(() => { pendiente = null; revisar(); }, antirreboteMs);
  }

  let vigia = null;
  try {
    vigia = vigilar(raizReal, { persistent: false }, alEvento);
    vigia.on('error', () => {});
  } catch {
    vigia = null;
  }
  const intervalo = reloj.setInterval(() => { revisar(); }, revisionMs);

  function detener() {
    if (detenido) return;
    detenido = true;
    reloj.clearInterval(intervalo);
    reloj.clearTimeout(pendiente);
    pendiente = null;
    try { vigia?.close(); } catch { /* ya cerrado */ }
  }

  return Object.freeze({ revisar, detener });
}
