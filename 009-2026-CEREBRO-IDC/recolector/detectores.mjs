/**
 * Paso 3 de la compuerta: los dos detectores de [008] sobre la foto serializada
 * (ESPECIFICACION §5). Pasa solo si cada uno imprime EXACTAMENTE una linea
 * `coincidencias: 0 (tokens: T, especies: E)` con T y E mayores que 0 y sale con
 * 0. El detector "vivo" sin carpeta privada sale con 0 e imprime T = 0 y E = 0:
 * no falla cerrado, y esta lectura estricta es su unica defensa.
 * El resultado es un booleano: nunca se guarda ni se reenvia lo que imprimio.
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { ok } from './resultado.mjs';

const RE_SALIDA = /^coincidencias: 0 \(tokens: [1-9][0-9]{0,8}, especies: [1-9][0-9]{0,8}\)\n?$/;
const TIEMPO_DETECTOR_MS = 30 * 1000;
const TOPE_SALIDA = 64 * 1024;

/**
 * @param {unknown} stdout
 * @param {unknown} status codigo de salida del proceso
 * @returns {boolean} `true` solo con la salida exacta y codigo 0
 */
export function leerSalida(stdout, status) {
  return status === 0 && typeof stdout === 'string' && RE_SALIDA.test(stdout);
}

/**
 * Corre un proceso con la entrada por stdin, sin shell, sin leer su stderr y con
 * tope de tiempo y de salida. Solo mata al proceso que lanzo, por su manejador.
 * @returns {Promise<{status: number, stdout: string}|null>} `null` ante cualquier falla
 */
function ejecutar({ python, args, entrada, timeoutMs, maxBuffer }) {
  return new Promise((resolver) => {
    let hijo;
    let terminado = false;
    const partes = [];
    let recibido = 0;
    const terminar = (resultado) => {
      if (terminado) return;
      terminado = true;
      clearTimeout(temporizador);
      if (hijo) hijo.kill('SIGKILL');
      resolver(resultado);
    };
    const temporizador = setTimeout(() => terminar(null), timeoutMs);
    try {
      hijo = spawn(python, args, {
        stdio: ['pipe', 'pipe', 'ignore'], shell: false,
        env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' },
      });
    } catch {
      terminar(null);
      return;
    }
    hijo.on('error', () => terminar(null));
    hijo.stdin.on('error', () => {});
    hijo.stdout.on('data', (trozo) => {
      recibido += trozo.length;
      if (recibido > maxBuffer) terminar(null);
      else partes.push(trozo);
    });
    hijo.on('close', (codigo, senal) => {
      terminar(senal === null && codigo !== null ? { status: codigo, stdout: Buffer.concat(partes).toString('utf8') } : null);
    });
    hijo.stdin.end(entrada);
  });
}

/**
 * @param {{python: string, script: string, bytes: Buffer, timeoutMs?: number, maxBuffer?: number}} datos
 * @returns {Promise<boolean>} `true` solo si el detector paso la lectura estricta
 */
export async function correrDetector({ python, script, bytes, timeoutMs = TIEMPO_DETECTOR_MS, maxBuffer = TOPE_SALIDA }) {
  const rutasValidas = [python, script].every((r) => typeof r === 'string' && path.isAbsolute(r));
  if (!rutasValidas || !Buffer.isBuffer(bytes)) return false;
  const r = await ejecutar({ python, args: ['-I', script, '-'], entrada: bytes, timeoutMs, maxBuffer });
  return r !== null && leerSalida(r.stdout, r.status);
}

/**
 * Los dos detectores, en orden; si el primero falla no corre el segundo.
 * @param {{bytes: Buffer, python: string, vivo: string, r2f: string, correr?: Function}} datos
 * @returns {Promise<Readonly<{ok: true, valor: true}|{ok: false, codigo: 'DETECTOR', cual: 'vivo'|'r2f'}>>}
 */
export async function verificarDetectores({ bytes, python, vivo, r2f, correr = correrDetector }) {
  for (const [cual, script] of [['vivo', vivo], ['r2f', r2f]]) {
    if ((await correr({ python, script, bytes })) !== true) return Object.freeze({ ok: false, codigo: 'DETECTOR', cual });
  }
  return ok(true);
}
