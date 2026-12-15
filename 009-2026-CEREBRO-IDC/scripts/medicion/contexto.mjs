/**
 * Contexto de una medicion: la carpeta temporal (fuera del repo), los procesos que se lanzan y su limpieza. Todo proceso
 * propio (script de cambios, servidor, arnes) se guarda por su manejador y se apaga por el: SIGTERM, y SIGKILL si no sale.
 * `limpiar()` los apaga todos (en orden inverso al de arranque) y borra la carpeta temporal; es idempotente y es lo que
 * llaman el `finally` y las senales.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SEGUNDO_MS } from '../../recolector/constantes.mjs';
import { formatearAcceso } from '../../servidor/credenciales.mjs';
import { crearFuentes, escenario } from './fuentes-ficticias.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
export const RUTAS = Object.freeze({
  recolectarSh: path.resolve(AQUI, '../recolectar.sh'),
  principal: path.resolve(AQUI, '../../recolector/principal.mjs'),
  residente: path.resolve(AQUI, '../../recolector/residente.mjs'),
  servidor: path.resolve(AQUI, '../../servidor/servidor.mjs'),
  cambios: path.join(AQUI, 'fuentes-ficticias.mjs'),
  arnes: path.join(AQUI, 'arnes-contadores.mjs'),
});

const PREFIJO_TEMPORAL = 'cerebro-medicion-';
const APAGADO_MS = 5 * SEGUNDO_MS;
const ESPERA_SERVIDOR_MS = 10 * SEGUNDO_MS;
const ESPERA_FOTO_MS = 60 * SEGUNDO_MS;
const SONDEO_MS = 25;
const PARAMETROS_ACCESO = Object.freeze({ N: 2 ** 14, r: 8, p: 1 });
const BYTES_CLAVE = 18;
const RE_ESCUCHANDO = /escuchando en 127\.0\.0\.1:([0-9]{4,5})/;
const ARCHIVOS_DE_ESTADO = Object.freeze(['sesiones.json', 'estado.json']);

export const dormir = (ms) => new Promise((resolver) => { setTimeout(resolver, ms); });

/** Espera a que `condicion()` sea cierta (o `limiteMs`); devuelve su ultimo valor. */
export async function esperarHasta(condicion, limiteMs) {
  const fin = Date.now() + limiteMs;
  while (!condicion() && Date.now() < fin) await dormir(SONDEO_MS);
  return condicion();
}

/**
 * @param {object} parametros los de `parametros.mjs`
 * @param {{escribir?: (linea: string) => void}} [opciones]
 */
export function crearContexto(parametros, { escribir = (linea) => { process.stdout.write(`${linea}\n`); } } = {}) {
  const base = fs.realpathSync(parametros.tmp ?? os.tmpdir());
  const raiz = fs.mkdtempSync(path.join(base, PREFIJO_TEMPORAL));
  const limpiezas = [];
  const estado = { limpio: false, fuentes: null, estadoBase: null };
  const entorno = Object.freeze({ PATH: process.env.PATH ?? '', HOME: raiz, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' });
  const ctx = {
    parametros, raiz, entorno, escribir, pids: [],
    get fuentes() { return estado.fuentes; },
    get estadoBase() { return estado.estadoBase; },
    fijarFuentes(fuentes, estadoBase) { estado.fuentes = fuentes; estado.estadoBase = estadoBase; },
    alLimpiar(fn) { limpiezas.push(fn); },
    async limpiar() {
      if (estado.limpio) return;
      estado.limpio = true;
      for (const fn of limpiezas.reverse()) await Promise.resolve().then(fn).catch(() => {});
      if (path.basename(raiz).startsWith(PREFIJO_TEMPORAL) && raiz.startsWith(`${base}${path.sep}`)) fs.rmSync(raiz, { recursive: true, force: true });
    },
  };
  return ctx;
}

/** Lanza un proceso propio (sin shell) y lo deja registrado para apagarlo por su manejador. */
export function lanzarPropio(ctx, comando, argumentos, { stdout = 'ignore' } = {}) {
  const hijo = spawn(comando, argumentos, { env: ctx.entorno, stdio: ['ignore', stdout, 'ignore'] });
  ctx.pids.push(hijo.pid);
  const cerrado = new Promise((resolver) => { hijo.on('close', (codigo, senal) => resolver({ codigo, senal })); });
  const vivo = () => hijo.exitCode === null && hijo.signalCode === null;
  const detener = async () => {
    if (!vivo()) return cerrado;
    hijo.kill('SIGTERM');
    let reloj;
    const plazo = new Promise((resolver) => { reloj = setTimeout(() => resolver(null), APAGADO_MS); });
    const r = await Promise.race([cerrado, plazo]).finally(() => clearTimeout(reloj));
    if (r !== null) return r;
    hijo.kill('SIGKILL');
    return cerrado;
  };
  ctx.alLimpiar(detener);
  return Object.freeze({ hijo, cerrado, detener, vivo });
}

/** Copia a `destino` lo que dejo el calentamiento (el estado incremental de las sesiones), no mas. */
function copiarEstado(origen, destino) {
  for (const nombre of ARCHIVOS_DE_ESTADO) {
    if (fs.existsSync(path.join(origen, nombre))) fs.copyFileSync(path.join(origen, nombre), path.join(destino, nombre));
  }
}

/** Un escenario nuevo con el estado ya calentado: asi ninguna fase empieza leyendo todas las transcripciones desde cero. */
export function escenarioCaliente(ctx, nombre) {
  const esc = escenario(ctx.fuentes, nombre);
  copiarEstado(ctx.estadoBase, esc.estado);
  return esc;
}

function transcripcionesAlDia(fuentes, estadoDir) {
  let guardado;
  try {
    guardado = JSON.parse(fs.readFileSync(path.join(estadoDir, 'sesiones.json'), 'utf8')).archivos;
  } catch {
    return false;
  }
  return fuentes.transcripciones.every((t) => guardado[t]?.desplazamiento >= fs.statSync(t).size);
}

/**
 * Genera las fuentes y corre `principal.mjs` (el recolector de siempre) hasta que el estado incremental alcance el final
 * de todas las transcripciones: la medicion parte de un recolector «al dia», como en produccion.
 * @returns {Promise<{corridas: number}>}
 */
export async function prepararFuentes(ctx) {
  const p = ctx.parametros;
  const fuentes = crearFuentes({
    raiz: ctx.raiz, transcripciones: p.transcripciones, bytesPorTranscripcion: p.bytesPorTranscripcion, commits: p.commits,
    commitsBandeja: p.commitsBandeja, commitsRepos: p.commitsRepos,
  });
  const esc = escenario(fuentes, 'calentamiento');
  ctx.fijarFuentes(fuentes, esc.estado);
  const maximo = fuentes.transcripciones.length + 10;
  for (let corridas = 1; corridas <= maximo; corridas += 1) {
    const proceso = lanzarPropio(ctx, process.execPath, [RUTAS.principal, ...esc.argv]);
    const { codigo } = await proceso.cerrado;
    if (codigo !== 0) throw new Error(`calentamiento: principal.mjs salio con ${codigo}`);
    if (transcripcionesAlDia(fuentes, esc.estado)) return { corridas };
  }
  throw new Error('calentamiento: el estado no alcanzo el final de las transcripciones');
}

/** El script de cambios, con las tasas de los parametros (los mismos para recolectar.sh y para el residente). */
export function lanzarCambios(ctx) {
  const { tasas } = ctx.parametros;
  return lanzarPropio(ctx, process.execPath, [
    RUTAS.cambios, 'cambios', '--raiz', ctx.raiz, '--transcripcion-cada-s', String(tasas.transcripcionS),
    '--bandeja-cada-s', String(tasas.bandejaS), '--commit-cada-s', String(tasas.commitS),
  ]);
}

const puertoLibre = () => new Promise((resolver, rechazar) => {
  const s = net.createServer();
  s.once('error', rechazar);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolver(port)); });
});

/** Espera la primera `foto.json` del residente en `entrega`. */
export const esperarFoto = (entrega) => esperarHasta(() => fs.existsSync(path.join(entrega, 'foto.json')), ESPERA_FOTO_MS);

/**
 * El servidor REAL de 009 (`--login no`) sobre la carpeta de entrega del residente (la misma que sirve en produccion),
 * con un archivo de acceso de clave aleatoria que no se imprime. La foto debe existir ya.
 * @returns {Promise<{puerto: number, detener: () => Promise<unknown>}>}
 */
export async function lanzarServidor(ctx, entrega) {
  const acceso = path.join(ctx.raiz, 'acceso');
  const linea = await formatearAcceso('medicion', crypto.randomBytes(BYTES_CLAVE).toString('base64url'), PARAMETROS_ACCESO);
  fs.writeFileSync(acceso, `${linea}\n`, { mode: 0o600 });
  const puerto = await puertoLibre();
  const proceso = lanzarPropio(ctx, process.execPath, [RUTAS.servidor, '--raiz', entrega, '--puerto', String(puerto), '--acceso', acceso, '--login', 'no'], { stdout: 'pipe' });
  const salida = { texto: '' };
  proceso.hijo.stdout.on('data', (t) => { salida.texto += t; });
  const listo = await esperarHasta(() => RE_ESCUCHANDO.test(salida.texto) || !proceso.vivo(), ESPERA_SERVIDOR_MS);
  const escuchando = RE_ESCUCHANDO.exec(salida.texto);
  if (!listo || escuchando === null) throw new Error('el servidor no arranco');
  return { puerto: Number(escuchando[1]), detener: proceso.detener };
}
