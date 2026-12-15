/**
 * Procesos de la medicion. Cada proceso medido se lanza bajo `/usr/bin/time` (que suma a sus hijos en el `rusage`) con la
 * bandera de su plataforma: `-l` en macOS/BSD y `-v` en GNU (Linux), que rechaza `-l` (`banderaDeTime`). Va por un `sh`
 * que escribe su PID en un archivo y hace `exec` del programa: el PID guardado es el del programa medido (no el del envoltorio). Se apaga SOLO por ese PID y solo si es hijo directo del `time` que lanzamos
 * (`ps -o ppid=`): nunca por nombre y nunca un PID ajeno. Nada de `pkill`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { leerTimeL } from './calculos.mjs';
import { SEGUNDO_MS } from '../../recolector/constantes.mjs';

const ejecutar = promisify(execFile);
const TIME = '/usr/bin/time';
const SH = '/bin/sh';
const PS = '/bin/ps';
const GUION = 'echo $$ > "$1"; shift; exec "$@"';
const ESPERA_PID_MS = 5 * SEGUNDO_MS;
const SONDEO_PID_MS = 20;
const APAGADO_MAXIMO_MS = 15 * SEGUNDO_MS;
const ESPERA_MUERTE_MS = 5 * SEGUNDO_MS;
const STDERR_MAXIMO_BYTES = 1024 * 1024;
const PREFIJO_AVISO = 'aviso:';
const BANDERA_BSD = '-l';
const BANDERA_GNU = '-v';
const ERRORES_DE_TIME_AUSENTE = new Set(['ENOENT', 'EACCES', 'ENOTDIR', 'ELOOP']);

/** Codigos cerrados de por que no hubo PID (nunca un valor ni una ruta). */
export const CODIGOS_PID = Object.freeze({ TIME_AUSENTE: 'TIME_AUSENTE', PID_AUSENTE: 'PID_AUSENTE' });

/** La bandera de `/usr/bin/time` que da el bloque de medidas: `-l` en macOS (`darwin`), `-v` (GNU) en el resto. */
export const banderaDeTime = (plataforma) => (plataforma === 'darwin' ? BANDERA_BSD : BANDERA_GNU);

const errorDePid = (codigo) => Object.assign(new Error(`pid: ${codigo}`), { codigo });

const pidValido = (pid) => Number.isInteger(pid) && pid > 1;
const dormir = (ms) => new Promise((resolver) => { setTimeout(resolver, ms); });

/** Texto de `ps -o <campo>= -p <pid>`, o `null` si el proceso no existe o `ps` falla. */
async function consultarPs(campo, pid) {
  if (!pidValido(pid)) return null;
  try {
    const { stdout } = await ejecutar(PS, ['-o', `${campo}=`, '-p', String(pid)], { encoding: 'utf8' });
    const texto = stdout.trim();
    return /^[0-9]+$/.test(texto) ? Number(texto) : null;
  } catch {
    return null;
  }
}

/** @returns {Promise<number|null>} el RSS en KB del proceso, o `null` */
export const rssKb = (pid) => consultarPs('rss', pid);

/**
 * Manda `senal` al proceso `pid` SOLO si es hijo directo de `padrePid`.
 * @returns {Promise<boolean>} `true` si la senal salio
 */
export async function apagarPorPid(pid, padrePid, senal = 'SIGTERM') {
  if (!pidValido(pid) || pid === process.pid || !pidValido(padrePid)) return false;
  if ((await consultarPs('ppid', pid)) !== padrePid) return false;
  try {
    process.kill(pid, senal);
    return true;
  } catch {
    return false;
  }
}

const existe = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

/** Espera (con tope) a que el PID medido ya no exista: `time` puede cerrar antes de que el kernel lo retire, o dejarlo huerfano. */
async function esperarMuerte(pid) {
  if (pid === null) return;
  const limite = Date.now() + ESPERA_MUERTE_MS;
  while (existe(pid) && Date.now() < limite) await dormir(SONDEO_PID_MS);
}

/** El PID que el envoltorio escribio en `archivo`, o `null` si aun no esta. */
function pidGuardado(archivo) {
  const texto = fs.existsSync(archivo) ? fs.readFileSync(archivo, 'utf8').trim() : '';
  return /^[0-9]+$/.test(texto) ? Number(texto) : null;
}

/** Espera el PID; si el lanzamiento ya fallo (`estado.fallo`: `time` ausente o salio sin guardarlo) rechaza enseguida. */
async function esperarArchivoPid(archivo, estado) {
  const limite = Date.now() + ESPERA_PID_MS;
  while (Date.now() < limite) {
    const guardado = pidGuardado(archivo);
    if (guardado !== null) return guardado;
    if (estado.fallo !== null) throw errorDePid(estado.fallo);
    await dormir(SONDEO_PID_MS);
  }
  throw errorDePid(CODIGOS_PID.PID_AUSENTE);
}

/**
 * Lanza `comando argumentos...` bajo `/usr/bin/time`, sin stdin ni stdout.
 * @param {{comando: string, argumentos?: string[], entorno: Record<string, string>, dir: string, nombre: string, time?: string, bandera?: string}} datos
 *   `dir` y `nombre` fijan el archivo del PID; `time` y `bandera` (por omision `/usr/bin/time` y la de la plataforma) son inyectables para probar
 * @returns {{
 *   pid: Promise<number>,
 *   termino: Promise<{codigo: number|null, senal: string|null, medidas: object|null, avisos: number, error: string|null}>,
 *   apagar: (opciones?: {esperaMs?: number}) => Promise<void>
 * }}
 */
export function lanzarMedido({ comando, argumentos = [], entorno, dir, nombre, time = TIME, bandera = banderaDeTime(process.platform) }) {
  const archivo = path.join(dir, `${nombre}.pid`);
  const estado = { fallo: null };
  const hijo = spawn(time, [bandera, SH, '-c', GUION, 'sh', archivo, comando, ...argumentos], { env: entorno, stdio: ['ignore', 'ignore', 'pipe'] });
  const texto = { stderr: '' };
  hijo.stderr.on('data', (t) => { texto.stderr = (texto.stderr + t).slice(-STDERR_MAXIMO_BYTES); });
  const pid = esperarArchivoPid(archivo, estado);
  pid.catch(() => {});
  const termino = new Promise((resolver) => {
    hijo.on('close', (codigo, senal) => {
      const medidas = leerTimeL(texto.stderr);
      const avisos = texto.stderr.split('\n').filter((l) => l.startsWith(PREFIJO_AVISO)).length;
      if (pidGuardado(archivo) === null) estado.fallo ??= CODIGOS_PID.PID_AUSENTE;
      resolver({ codigo, senal, medidas: medidas.ok ? medidas.valor : null, avisos, error: estado.fallo });
    });
    hijo.on('error', (e) => {
      estado.fallo = ERRORES_DE_TIME_AUSENTE.has(e?.code) ? CODIGOS_PID.TIME_AUSENTE : CODIGOS_PID.PID_AUSENTE;
      resolver({ codigo: null, senal: null, medidas: null, avisos: 0, error: estado.fallo });
    });
  });
  const apagar = async ({ esperaMs = APAGADO_MAXIMO_MS } = {}) => {
    if (hijo.exitCode !== null || hijo.signalCode !== null) return;
    const medido = await pid.catch(() => null);
    const senalado = medido === null ? false : await apagarPorPid(medido, hijo.pid, 'SIGTERM');
    if (!senalado) hijo.kill('SIGTERM');
    let reloj;
    const plazo = new Promise((resolver) => { reloj = setTimeout(() => resolver(false), esperaMs); });
    const salio = await Promise.race([termino.then(() => true), plazo]).finally(() => clearTimeout(reloj));
    if (!salio) {
      if (medido !== null) await apagarPorPid(medido, hijo.pid, 'SIGKILL');
      hijo.kill('SIGKILL');
      await termino;
    }
    await esperarMuerte(medido);
  };
  return Object.freeze({ pid, termino, apagar });
}
