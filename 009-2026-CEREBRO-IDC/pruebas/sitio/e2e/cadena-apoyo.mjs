// @ts-check
/**
 * Apoyo del e2e de la cadena completa (`cadena.e2e.mjs`): fuentes INVENTADAS en un temporal, el residente real y el
 * servidor real (CLI, `--login no`) como procesos hijos. Cada hijo se guarda por su manejador (su PID) y se apaga por
 * él; nunca por nombre. Nada de esto toca fuentes reales ni la red externa: todo va a 127.0.0.1.
 */
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { OPCIONES } from '../../../recolector/config.mjs';
import { SEGUNDO_MS } from '../../../recolector/constantes.mjs';
import { crearArchivoAcceso } from '../../servidor/ayuda.mjs';
import { conTemporal } from '../../recolector/apoyo/temporal.mjs';
import { montarEscenario } from '../../recolector/apoyo/escenario.mjs';
import { asistente, enviar } from '../../recolector/apoyo/transcripcion.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const SITIO = path.resolve(AQUI, '../../../sitio');
const RESIDENTE = path.resolve(AQUI, '../../../recolector/residente.mjs');
const SERVIDOR = path.resolve(AQUI, '../../../servidor/servidor.mjs');
const LOOPBACK = '127.0.0.1';
const ARRANQUE_MAX_MS = 15 * SEGUNDO_MS;
const SALIDA_MAX_MS = 10 * SEGUNDO_MS;
const PASO_MS = 25;
const SESION = 's-e2e-cadena';
const ESCUCHA = /escuchando en 127\.0\.0\.1:(\d+)/;
const NOMBRE_OPCION = Object.freeze({
  '--odin': 'odin', '--bandeja': 'bandeja', '--sesiones-log': 'sesionesLog', '--proyectos': 'proyectos', '--vigia': 'vigia',
  '--repo-codigo': 'repoCodigo', '--repo-gestion': 'repoGestion', '--estado': 'estado', '--entrega': 'entrega',
  '--ejecutables': 'ejecutables', '--plist-web': 'plistWeb',
});

export const dormir = (/** @type {number} */ ms) => new Promise((ok) => { setTimeout(ok, ms); });

/** Espera (tiempo real, con tope) a que `condicion()` sea cierta; si no, lanza con `nombre`. */
export async function hasta(/** @type {() => boolean} */ condicion, /** @type {string} */ nombre, /** @type {number} */ topeMs) {
  const fin = Date.now() + topeMs;
  while (!condicion()) {
    if (Date.now() > fin) throw new Error(`no ocurrió: ${nombre}`);
    await dormir(PASO_MS);
  }
}

/** @returns {Promise<number>} un puerto libre de loopback (se reutiliza al reiniciar el servidor) */
function puertoLibre() {
  return new Promise((ok, mal) => {
    const s = net.createServer();
    s.once('error', mal);
    s.listen(0, LOOPBACK, () => { const { port } = /** @type {net.AddressInfo} */ (s.address()); s.close(() => ok(port)); });
  });
}

/** @param {import('node:child_process').ChildProcess} h */
const vivo = (h) => h.exitCode === null && h.signalCode === null;

/** Apaga un hijo por su manejador: SIGTERM y espera; si no sale a tiempo, SIGKILL al mismo manejador. */
export async function terminar(/** @type {import('node:child_process').ChildProcess} */ h) {
  if (!vivo(h)) return;
  const cerro = new Promise((ok) => { h.once('close', (codigo, senal) => ok({ codigo, senal })); });
  h.kill('SIGTERM');
  const fin = await Promise.race([cerro, dormir(SALIDA_MAX_MS).then(() => null)]);
  if (fin === null && vivo(h)) { h.kill('SIGKILL'); await cerro; }
}

/** Lanza el residente real sobre el escenario. Devuelve su manejador y lo que va escribiendo en stderr. */
function lanzarResidente(/** @type {string} */ d, /** @type {Record<string, string>} */ config) {
  const argv = OPCIONES.flatMap((o) => [o, config[NOMBRE_OPCION[/** @type {keyof typeof NOMBRE_OPCION} */ (o)]]]);
  const hijo = spawn(process.execPath, [RESIDENTE, ...argv], { env: { PATH: process.env.PATH, HOME: d }, stdio: ['ignore', 'ignore', 'pipe'] });
  const log = { texto: '' };
  hijo.stderr.on('data', (t) => { log.texto += t; });
  return { hijo, stderr: () => log.texto };
}

/** Lanza el servidor real (CLI, `--login no`) en `puerto` y espera su línea «escuchando en». */
async function lanzarServidor(/** @type {string} */ d, /** @type {string} */ raiz, /** @type {string} */ acceso, /** @type {number} */ puerto) {
  const args = [SERVIDOR, '--raiz', raiz, '--puerto', String(puerto), '--acceso', acceso, '--login', 'no'];
  const hijo = spawn(process.execPath, args, { env: { PATH: process.env.PATH, HOME: d }, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = { texto: '' };
  hijo.stdout.on('data', (t) => { log.texto += t; });
  hijo.stderr.on('data', (t) => { log.texto += t; });
  try {
    await hasta(() => ESCUCHA.test(log.texto) || !vivo(hijo), 'el servidor escucha', ARRANQUE_MAX_MS);
    if (!ESCUCHA.test(log.texto)) throw new Error('el servidor no arrancó');
  } catch (error) {
    await terminar(hijo);
    throw error;
  }
  return hijo;
}

/**
 * Monta la cadena: fuentes inventadas → residente → carpeta pública temporal (copia de `sitio/` + `foto.json`) →
 * servidor. Corre `fn(c)` y apaga todo por PID propio (también si `fn` falla); el temporal se borra siempre.
 * @template T
 * @param {(c: any) => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function conCadena(fn) {
  return conTemporal(async (d) => {
    const esc = await montarEscenario(d, {
      ahoraMs: Date.now(),
      sesionesLog: [`${new Date().toISOString().slice(0, 19).replace('T', ' ')} ROL ${SESION} lider`], // con rol: sin rol no hay evento SESION
      transcripciones: [{ id: SESION, lineas: [asistente(SESION, Date.now(), [{ type: 'text', text: 'Arranque inventado' }])] }],
    });
    const raiz = esc.rutas.entrega;
    fs.cpSync(SITIO, raiz, { recursive: true });
    const acceso = await crearArchivoAcceso(d);
    const transcripcion = path.join(esc.rutas.proyectos, 'p1', `${SESION}.jsonl`);
    const puerto = await puertoLibre();
    const r = lanzarResidente(d, esc.config);
    /** @type {import('node:child_process').ChildProcess | null} */ let servidor = null;
    const c = {
      foto: path.join(raiz, 'foto.json'), puerto, residente: r.hijo, residenteLog: r.stderr,
      get servidor() { return servidor; },
      leerFoto: () => (fs.existsSync(path.join(raiz, 'foto.json')) ? fs.readFileSync(path.join(raiz, 'foto.json'), 'utf8') : ''),
      /**
       * Agrega a la transcripción ficticia un SendMessage (una fila nueva SESION_MSG: sin texto, es solo la flecha) y, tras él,
       * una frase del agente con `marca` (su ultima accion, el evento SESION, que sigue con su texto y es lo que el DOM muestra).
       */
      anadirMensaje: (/** @type {string} */ marca) => fs.appendFileSync(transcripcion, `${asistente(SESION, Date.now(), [enviar('Fábrica Cerebro', marca), { type: 'text', text: marca }])}\n`),
      arrancarServidor: async () => { servidor = await lanzarServidor(d, raiz, acceso, puerto); },
      matarServidor: async () => { if (servidor) await terminar(servidor); },
    };
    try {
      await hasta(() => fs.existsSync(c.foto), `la primera foto del residente (stderr: ${r.stderr()})`, ARRANQUE_MAX_MS);
      await c.arrancarServidor();
      return await fn(c);
    } finally {
      await terminar(r.hijo);
      await c.matarServidor();
    }
  });
}
