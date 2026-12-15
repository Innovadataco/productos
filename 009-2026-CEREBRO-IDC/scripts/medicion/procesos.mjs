/**
 * Procesos de la medicion. Cada proceso medido se lanza bajo `/usr/bin/time -l` (que suma a sus hijos en el
 * `rusage`), pero por un `sh` que escribe su PID en un archivo y hace `exec` del programa: el PID guardado es el del
 * programa medido (no el del envoltorio). Se apaga SOLO por ese PID y solo si es hijo directo del `time` que lanzamos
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
const STDERR_MAXIMO_BYTES = 1024 * 1024;
const PREFIJO_AVISO = 'aviso:';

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

async function esperarArchivoPid(archivo) {
  const limite = Date.now() + ESPERA_PID_MS;
  while (Date.now() < limite) {
    const texto = fs.existsSync(archivo) ? fs.readFileSync(archivo, 'utf8').trim() : '';
    if (/^[0-9]+$/.test(texto)) return Number(texto);
    await dormir(SONDEO_PID_MS);
  }
  throw new Error('pid: el proceso no guardo su PID');
}

/**
 * Lanza `comando argumentos...` bajo `/usr/bin/time -l`, sin stdin ni stdout.
 * @param {{comando: string, argumentos?: string[], entorno: Record<string, string>, dir: string, nombre: string}} datos `dir` y `nombre` fijan el archivo del PID
 * @returns {{
 *   pid: Promise<number>,
 *   termino: Promise<{codigo: number|null, senal: string|null, medidas: object|null, avisos: number}>,
 *   apagar: (opciones?: {esperaMs?: number}) => Promise<void>
 * }}
 */
export function lanzarMedido({ comando, argumentos = [], entorno, dir, nombre }) {
  const archivo = path.join(dir, `${nombre}.pid`);
  const hijo = spawn(TIME, ['-l', SH, '-c', GUION, 'sh', archivo, comando, ...argumentos], { env: entorno, stdio: ['ignore', 'ignore', 'pipe'] });
  const texto = { stderr: '' };
  hijo.stderr.on('data', (t) => { texto.stderr = (texto.stderr + t).slice(-STDERR_MAXIMO_BYTES); });
  const pid = esperarArchivoPid(archivo);
  pid.catch(() => {});
  const termino = new Promise((resolver) => {
    hijo.on('close', (codigo, senal) => {
      const medidas = leerTimeL(texto.stderr);
      const avisos = texto.stderr.split('\n').filter((l) => l.startsWith(PREFIJO_AVISO)).length;
      resolver({ codigo, senal, medidas: medidas.ok ? medidas.valor : null, avisos });
    });
    hijo.on('error', () => resolver({ codigo: null, senal: null, medidas: null, avisos: 0 }));
  });
  const apagar = async ({ esperaMs = APAGADO_MAXIMO_MS } = {}) => {
    if (hijo.exitCode !== null || hijo.signalCode !== null) return;
    const medido = await pid.catch(() => null);
    const senalado = medido === null ? false : await apagarPorPid(medido, hijo.pid, 'SIGTERM');
    if (!senalado) hijo.kill('SIGTERM');
    let reloj;
    const plazo = new Promise((resolver) => { reloj = setTimeout(() => resolver(false), esperaMs); });
    const salio = await Promise.race([termino.then(() => true), plazo]).finally(() => clearTimeout(reloj));
    if (salio) return;
    if (medido !== null) await apagarPorPid(medido, hijo.pid, 'SIGKILL');
    hijo.kill('SIGKILL');
    await termino;
  };
  return Object.freeze({ pid, termino, apagar });
}
