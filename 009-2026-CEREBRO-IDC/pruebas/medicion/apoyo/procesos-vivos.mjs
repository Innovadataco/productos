// Apoyo de las pruebas de la medicion: esperar a que unos procesos terminen de morir y, si alguno sigue, diagnosticarlo SIN rutas.
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { setTimeout as dormir } from 'node:timers/promises';
import { SEGUNDO_MS } from '../../../recolector/constantes.mjs';

/**
 * Tope por omision de la espera: 2 s. Alcanza solo para que un proceso TERMINE DE MORIR (un hijo que ya recibio la senal y el kernel lo
 * retira, o un zombi que su padre esta por recoger). Un proceso que de verdad se cuelga tiene que seguir dando rojo: por eso no son 30 s.
 */
export const ESPERA_FIN_PROCESOS_MS = 2 * SEGUNDO_MS;
const SONDEO_MS = 20;
const PS = '/bin/ps';
const PID_MINIMO = 2; // 0, 1 y negativos nunca son un hijo propio (y `kill(0|-n, 0)` apunta a grupos de procesos).
const COLUMNAS_FECHA = 5; // lstart: «Sun Dec 27 10:00:00 2026»
const COLUMNAS_FIJAS = 3 + COLUMNAS_FECHA; // pid, ppid, stat y lstart; el resto es el comando

const pidValido = (p) => Number.isInteger(p) && p >= PID_MINIMO;
const pidsValidos = (pids) => [...new Set((Array.isArray(pids) ? pids : []).filter(pidValido))];

/** Vivo = `kill(pid, 0)` no falla. ESRCH = muerto. EPERM = proceso de otro usuario: no es nuestro, se trata como no vivo para no marcarlo. */
const vivo = (pid) => {
  try { process.kill(pid, 0); return true; } catch { return false; }
};

/**
 * Sondea hasta que ningun pid (solo p > 1) exista o venza el tope. Devuelve `vivos` (los que siguen al vencer el tope) y `tardanzas`
 * (`{pid, ms}` de los que estaban vivos al empezar y murieron antes del tope: ms desde el inicio de la espera hasta el primer sondeo que
 * los vio muertos). Un pid que ya estaba muerto o es invalido no aparece en ninguna.
 */
export async function esperarFinDeProcesosMedido(pids, { esperaMs = ESPERA_FIN_PROCESOS_MS, sondeoMs = SONDEO_MS } = {}) {
  const lista = pidsValidos(pids);
  const inicio = Date.now();
  const limite = inicio + esperaMs;
  let vivos = lista.filter(vivo);
  const tardanzas = [];
  while (vivos.length > 0 && Date.now() < limite) {
    await dormir(Math.min(sondeoMs, Math.max(1, limite - Date.now())));
    const ahora = Date.now() - inicio;
    const siguen = vivos.filter(vivo);
    for (const pid of vivos) if (!siguen.includes(pid)) tardanzas.push({ pid, ms: ahora });
    vivos = siguen;
  }
  return { vivos, tardanzas };
}

/** Sondea hasta que ningun pid (solo p > 1) exista o venza el tope; devuelve los pids que siguen vivos. */
export async function esperarFinDeProcesos(pids, opciones) {
  return (await esperarFinDeProcesosMedido(pids, opciones)).vivos;
}

/** Una linea fija por tardanza, sin rutas ni argumentos: «pid N: tardo X ms en morir». */
export function lineasDeTardanza(tardanzas) {
  return (Array.isArray(tardanzas) ? tardanzas : []).map(({ pid, ms }) => `pid ${pid}: tardo ${ms} ms en morir`);
}

const sinExiste = (pid) => `pid ${pid}: ya no existe`;

const ANIO_LSTART = /^\d{4}$/; // la ultima columna de lstart en el idioma C: «Sun Dec 27 10:20:30 2026»

/** Una fila de `ps` -> «pid ppid stat lstart programa», con el comando recortado al NOMBRE del programa (sin ruta ni argumentos). Si la fecha no tiene la forma esperada, no se imprime nada del comando. */
export function filaSinRutas(fila) {
  const campos = fila.trim().split(/\s+/);
  if (campos.length <= COLUMNAS_FIJAS) return null;
  if (!ANIO_LSTART.test(campos[COLUMNAS_FIJAS - 1])) return `${campos.slice(0, 3).join(' ')} (formato de fecha de ps no reconocido)`;
  const programa = path.basename(campos[COLUMNAS_FIJAS]);
  return [...campos.slice(0, COLUMNAS_FIJAS), programa].join(' ');
}

/** Diagnostico de unos pids por `ps`, sin shell y sin rutas: una linea por pid, o «pid N: ya no existe». Nunca lanza. */
export function diagnosticoDeProcesos(pids) {
  const lista = pidsValidos(pids);
  if (lista.length === 0) return [];
  let salida = '';
  try {
    salida = execFileSync(PS, ['-o', 'pid,ppid,stat,lstart,command', '-p', lista.join(',')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5 * SEGUNDO_MS, env: { LC_ALL: 'C' } });
  } catch (error) {
    salida = typeof error?.stdout === 'string' ? error.stdout : ''; // ps sale con 1 si ningun pid existe
  }
  const filas = new Map();
  for (const fila of salida.split('\n').slice(1)) {
    const linea = filaSinRutas(fila);
    const pid = Number(fila.trim().split(/\s+/)[0]);
    if (linea && pidValido(pid)) filas.set(pid, linea);
  }
  return lista.map((pid) => filas.get(pid) ?? sinExiste(pid));
}
