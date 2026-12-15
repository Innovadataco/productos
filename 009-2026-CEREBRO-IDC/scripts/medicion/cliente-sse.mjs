/**
 * Cliente SSE de la medicion, sin navegador (patron de `pruebas/sitio/e2e/tiempo-real.e2e.mjs` con `node:http`):
 * se conecta a `GET /eventos` del servidor de 009, cuenta los bytes del cuerpo que recibe (para bytes por hora por
 * cliente) y avisa la hora de llegada del evento que trae una marca inventada (para el punta a punta).
 * Solo habla con 127.0.0.1. Los mensajes de error son fijos: nunca llevan lo recibido.
 */
import http from 'node:http';
import { SEGUNDO_MS } from '../../recolector/constantes.mjs';

const PLAZO_CONEXION_MS = 5 * SEGUNDO_MS;
const EVENTOS_GUARDADOS_MAXIMOS = 10 ** 4;
const ESTADO_OK = 200;

/**
 * Separa el texto en eventos completos (terminados en una linea en blanco). Un evento sin `data` no cuenta.
 * @param {string} resto lo que quedo del trozo anterior
 * @param {string} trozo
 * @returns {{eventos: Array<{evento: string, id: string|null, data: string}>, resto: string}}
 */
export function analizarFlujo(resto, trozo) {
  const partes = `${resto}${trozo}`.split('\n\n');
  const nuevoResto = partes.pop() ?? '';
  const eventos = [];
  for (const bloque of partes) {
    const campos = { evento: 'message', id: null, data: [] };
    for (const linea of bloque.split('\n')) {
      if (linea.startsWith('event: ')) campos.evento = linea.slice('event: '.length);
      else if (linea.startsWith('id: ')) campos.id = linea.slice('id: '.length);
      else if (linea.startsWith('data: ')) campos.data.push(linea.slice('data: '.length));
    }
    if (campos.data.length > 0) eventos.push({ evento: campos.evento, id: campos.id, data: campos.data.join('\n') });
  }
  return { eventos, resto: nuevoResto };
}

/** Estado del cliente: bytes, eventos vistos y quienes esperan una marca. */
function crearEstado() {
  return { bytes: 0, resto: '', eventos: [], esperas: new Set(), cerrado: false };
}

function alLlegar(estado, trozo) {
  const llegada = Date.now();
  estado.bytes += trozo.length;
  const { eventos, resto } = analizarFlujo(estado.resto, trozo.toString('utf8'));
  estado.resto = resto;
  for (const e of eventos) {
    if (estado.eventos.length < EVENTOS_GUARDADOS_MAXIMOS) estado.eventos.push({ evento: e.evento, id: e.id });
    for (const espera of [...estado.esperas]) {
      if (e.data.includes(espera.marca)) { estado.esperas.delete(espera); espera.resolver(llegada); }
    }
  }
}

/**
 * @param {{puerto: number, host?: string, ruta?: string, plazoMs?: number}} datos
 * @returns {Promise<{bytes: () => number, eventos: () => Array<{evento: string, id: string|null}>, esperarMarca: (marca: string, topeMs: number) => Promise<number|null>, cerrar: () => void}>}
 */
export function conectarSse({ puerto, host = '127.0.0.1', ruta = '/eventos', plazoMs = PLAZO_CONEXION_MS }) {
  return new Promise((resolver, rechazar) => {
    const estado = crearEstado();
    const peticion = http.get({ host, port: puerto, path: ruta, headers: { Accept: 'text/event-stream' }, timeout: plazoMs });
    const cerrar = () => {
      if (estado.cerrado) return;
      estado.cerrado = true;
      for (const espera of estado.esperas) espera.resolver(null);
      estado.esperas.clear();
      peticion.destroy();
    };
    peticion.on('timeout', () => { peticion.destroy(); rechazar(new Error('no conecto')); });
    peticion.on('error', () => { if (!estado.cerrado) rechazar(new Error('no conecto')); });
    peticion.on('response', (res) => {
      if (res.statusCode !== ESTADO_OK) { res.resume(); peticion.destroy(); rechazar(new Error(`estado ${res.statusCode}`)); return; }
      peticion.setTimeout(0);
      res.on('data', (trozo) => alLlegar(estado, trozo));
      res.on('error', () => {});
      resolver(Object.freeze({
        bytes: () => estado.bytes,
        eventos: () => [...estado.eventos],
        esperarMarca: (marca, topeMs) => new Promise((ok) => {
          const espera = { marca, resolver: (t) => { clearTimeout(reloj); ok(t); } };
          const reloj = setTimeout(() => { estado.esperas.delete(espera); ok(null); }, topeMs);
          if (estado.cerrado) { clearTimeout(reloj); ok(null); } else estado.esperas.add(espera);
        }),
        cerrar,
      }));
    });
  });
}
