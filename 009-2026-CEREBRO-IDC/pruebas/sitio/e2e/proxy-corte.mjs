// @ts-check
/**
 * Proxy local de PRUEBAS para el e2e de tiempo real: escucha en 127.0.0.1 (puerto 0), reenvía todo al servidor
 * real y permite, desde la prueba:
 *  - `cortar()`: destruye los `/eventos` abiertos y responde 503 a los nuevos;
 *  - `dejarPasar()`: vuelve a reenviar `/eventos`;
 *  - `inyectar(trozos)`: los `/eventos` nuevos NO van al servidor real: reciben esos trozos y quedan abiertos;
 *  - `cuenta(ruta)`, `eventos(tipo)`: peticiones por ruta y mensajes SSE vistos (`ping`, `foto`, `delta`).
 * Solo existe dentro del proceso de la prueba: se apaga con `cerrar()` (en un `finally`), nunca por nombre.
 */
import { createServer, request } from 'node:http';

const LOOPBACK = '127.0.0.1';
const RUTA_EVENTOS = '/eventos';
const SALTADOS = new Set(['connection', 'keep-alive', 'transfer-encoding', 'proxy-connection', 'upgrade']);
const MENSAJE_SSE = /^event: ([a-z]+)\n/gm;
const COLA_MAX = 64;

/** @param {Record<string, any>} encabezados @returns {Record<string, any>} sin los de salto a salto */
const sinSaltos = (encabezados) => Object.fromEntries(Object.entries(encabezados).filter(([n]) => !SALTADOS.has(n.toLowerCase())));

/**
 * Cuenta los `event: <tipo>` de un flujo que llega en trozos; conserva solo el final sin completar.
 * @param {Map<string, number>} cuentas
 * @returns {(trozo: Buffer | string) => void}
 */
function contadorDeEventos(cuentas) {
  let resto = '';
  return (trozo) => {
    const texto = resto + trozo.toString('utf8');
    const completo = texto.slice(0, texto.lastIndexOf('\n\n') + 2);
    resto = texto.slice(completo.length).slice(-COLA_MAX);
    for (const [, tipo] of completo.matchAll(MENSAJE_SSE)) cuentas.set(tipo, (cuentas.get(tipo) ?? 0) + 1);
  };
}

/**
 * @param {{puertoDestino: number}} opciones puerto del servidor real (127.0.0.1)
 * @returns {Promise<{
 *   url: string, puerto: number,
 *   cortar: () => void, dejarPasar: () => void, inyectar: (trozos: string[]) => void,
 *   cuenta: (ruta: string) => number, eventos: (tipo: string) => number, inyectadosCerrados: () => number,
 *   cerrar: () => Promise<void>,
 * }>}
 */
export async function crearProxy({ puertoDestino }) {
  /** @type {'paso' | 'cortado' | 'inyectado'} */ let modo = 'paso';
  /** @type {string[]} */ let trozosInyectados = [];
  let inyectadosCerrados = 0;
  const peticiones = new Map();
  const vistos = new Map();
  /** Flujos `/eventos` abiertos: la respuesta al navegador y la petición al servidor real (si la hay). */
  /** @type {Set<{res: import('node:http').ServerResponse, arriba: import('node:http').ClientRequest | null}>} */
  const flujos = new Set();
  const sockets = new Set();

  /** @param {import('node:http').ServerResponse} res @param {number} estado */
  const responderSimple = (res, estado) => {
    res.writeHead(estado, { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': '13' });
    res.end('No disponible');
  };

  /** @param {import('node:http').IncomingMessage} req @param {import('node:http').ServerResponse} res */
  function abrirInyectado(req, res) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store' });
    for (const trozo of trozosInyectados) res.write(trozo);
    const flujo = { res, arriba: null };
    flujos.add(flujo);
    res.on('close', () => { flujos.delete(flujo); inyectadosCerrados += 1; });
  }

  /** @param {import('node:http').IncomingMessage} req @param {import('node:http').ServerResponse} res @param {boolean} esFlujo */
  function reenviar(req, res, esFlujo) {
    const flujo = { res, arriba: /** @type {import('node:http').ClientRequest | null} */ (null) };
    const contar = contadorDeEventos(vistos);
    const arriba = request({
      host: LOOPBACK, port: puertoDestino, method: req.method, path: req.url, agent: false,
      headers: sinSaltos(req.headers), // el Host del navegador viaja igual: el Origin del formulario de login debe seguir cuadrando
    }, (respuesta) => {
      res.writeHead(respuesta.statusCode ?? 502, sinSaltos(respuesta.headers));
      if (esFlujo) { res.flushHeaders(); respuesta.on('data', contar); }
      respuesta.pipe(res);
    });
    flujo.arriba = arriba;
    if (esFlujo) flujos.add(flujo);
    res.on('close', () => { flujos.delete(flujo); arriba.destroy(); });
    arriba.on('error', () => { if (!res.headersSent) responderSimple(res, 502); else res.destroy(); });
    req.pipe(arriba);
  }

  const servidor = createServer((req, res) => {
    const ruta = (req.url ?? '').split(/[?#]/, 1)[0];
    peticiones.set(ruta, (peticiones.get(ruta) ?? 0) + 1);
    const esFlujo = ruta === RUTA_EVENTOS;
    if (esFlujo && modo === 'cortado') return responderSimple(res, 503);
    if (esFlujo && modo === 'inyectado') return abrirInyectado(req, res);
    return reenviar(req, res, esFlujo);
  });
  servidor.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  await new Promise((ok) => { servidor.listen(0, LOOPBACK, () => ok(undefined)); });
  const puerto = /** @type {import('node:net').AddressInfo} */ (servidor.address()).port;

  /** Destruye los `/eventos` abiertos (el socket del navegador y la petición al servidor real). */
  function destruirFlujos() {
    for (const { res, arriba } of [...flujos]) { arriba?.destroy(); res.socket?.destroy(); }
  }

  return {
    url: `http://${LOOPBACK}:${puerto}`,
    puerto,
    cortar() { modo = 'cortado'; destruirFlujos(); },
    dejarPasar() { modo = 'paso'; },
    inyectar(trozos) { trozosInyectados = [...trozos]; modo = 'inyectado'; },
    cuenta: (ruta) => peticiones.get(ruta) ?? 0,
    eventos: (tipo) => vistos.get(tipo) ?? 0,
    inyectadosCerrados: () => inyectadosCerrados,
    cerrar: () => new Promise((ok) => {
      destruirFlujos();
      servidor.close(() => ok(undefined));
      servidor.closeAllConnections();
      for (const s of sockets) s.destroy();
    }),
  };
}
