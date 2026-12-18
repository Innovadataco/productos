/**
 * Lectura de un plist como objeto JSON con `plutil -convert json -o -`, por `execFile` y sin shell.
 * Es la base comun de las fuentes que miran plists (despliegues y programadas de launchd): cada una
 * decide que claves mira; aqui solo se ejecuta `plutil` y se valida que salga un objeto. No importa
 * `child_process`: `execFile` llega siempre inyectado (el candado de red del residente solo deja lanzar
 * procesos a `git.mjs` y `despliegues.mjs`).
 */
import path from 'node:path';

const TIEMPO_PLUTIL_MS = 5 * 1000;
const TOPE_PLIST_BYTES = 256 * 1024;

const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** `plutil` con ruta absoluta: no se toma del PATH. */
export const RUTA_PLUTIL = '/usr/bin/plutil';

/** Ejecuta un proceso sin shell y devuelve su salida estandar. */
const correr = (execFile, cmd, args) => new Promise((resolver, rechazar) => {
  execFile(cmd, args, { shell: false, timeout: TIEMPO_PLUTIL_MS, maxBuffer: TOPE_PLIST_BYTES, windowsHide: true }, (error, stdout) => {
    if (error) rechazar(error);
    else resolver(String(stdout));
  });
});

/**
 * `rutaPlutil` es SOLO para pruebas: existe unicamente como argumento de la funcion (nunca por linea de
 * comandos, entorno, config ni plist) y debe ser una ruta absoluta; si no, `{ ok: false }` sin ejecutar nada.
 * @param {{ruta: string, execFile: Function, rutaPlutil?: string}} datos `execFile` es obligatorio; sin el, `{ ok: false }`
 * @returns {Promise<{ok: true, valor: object}|{ok: false}>} `valor` es el objeto completo del plist: quien llama elige que mirar
 */
export async function leerPlistJson({ ruta, execFile, rutaPlutil = RUTA_PLUTIL }) {
  if (typeof execFile !== 'function') return { ok: false };
  if (typeof ruta !== 'string' || !path.isAbsolute(ruta)) return { ok: false };
  if (typeof rutaPlutil !== 'string' || !path.isAbsolute(rutaPlutil)) return { ok: false };
  let plist;
  try {
    plist = JSON.parse(await correr(execFile, rutaPlutil, ['-convert', 'json', '-o', '-', ruta]));
  } catch {
    return { ok: false };
  }
  return esObjeto(plist) ? { ok: true, valor: plist } : { ok: false };
}
