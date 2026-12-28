/**
 * Consulta de salud de 008 (monitor-5): UNICO modulo del recolector que sale a la red (excepcion acotada a «Sin red» del residente;
 * `residente-red.test.mjs` fija que solo este archivo importa `https`, `dns`, `net` y `tls`). Lee de la ruta de salud UNA cosa: la version
 * desplegada de 008 (los primeros 12 caracteres de un SHA de 40 hexadecimales). Todo lo demas de la respuesta se descarta.
 *
 * Seguridad (la URL es del operador, va en la linea de comandos del plist y NUNCA en el repo; este modulo no la imprime ni la repite):
 * - la URL: `https:`, puerto 443 o ausente, NOMBRE de host (nunca una IP), sin credenciales, sin query ni fragmento, solo ASCII y una ruta simple;
 * - `node:https` con un Agent PROPIO por consulta: sin `fetch`, sin proxy ni variables de entorno (las raices de confianza son las incluidas en Node,
 *   no las del entorno), TLS verificado (minimo 1.2) contra el nombre del host;
 * - `lookup` propio: resuelve el host UNA vez, rechaza si CUALQUIER direccion no es publica (privada, loopback, link-local, CGNAT, ULA, multicast,
 *   documentacion, IPv4 mapeada, NAT64, 6to4, Teredo, reservada) y conecta a la direccion ya revisada: no hay segunda resolucion que un DNS malicioso pueda cambiar;
 * - GET sin cookies, sin Authorization y sin cabeceras del usuario (solo `Accept` y `Accept-Encoding: identity`, fijas); toda respuesta 3xx es falla
 *   (no se sigue ninguna redireccion); solo 200 y 503 (la ruta da 503 cuando el estado no es ok) y de tipo JSON; sin compresion;
 * - tope de bytes contado AL RECIBIR (`SALUD_008_MAX_BYTES`), tope de las cabeceras de la respuesta (`SALUD_008_MAX_CABECERAS`) y tope de tiempo TOTAL (`SALUD_008_TOPE_MS`: resolver, conectar, TLS y cuerpo);
 * - parseo estricto: un objeto JSON cuya `version` sea un string de 40 hexadecimales en minuscula; cualquier otra forma (incluida `local`) es sin dato;
 * - un fallo cualquiera es `{ok: false}`, nunca una excepcion; la unica huella es el aviso fijo `AVISO_SALUD_008` (sin URL, host, direccion ni valor).
 * Con todo inyectado (`pedir`, `resolver`, `request`) las pruebas no tocan la red.
 */
import https from 'node:https';
import net from 'node:net';
import dns from 'node:dns';
import { rootCertificates } from 'node:tls';
import { SEGUNDO_MS, LATIDO_FOTO_MS, TOLERANCIA_LATIDO_MS } from './constantes.mjs';
import { congelar } from './resultado.mjs';

/** Tope de tiempo TOTAL de una consulta (resolver, conectar, TLS y cuerpo). */
export const SALUD_008_TOPE_MS = 3 * SEGUNDO_MS;
/** Tope de bytes del cuerpo, contado al recibir. */
export const SALUD_008_MAX_BYTES = 4 * 1024;
/** Tope de las cabeceras de la respuesta (`maxHeaderSize`): el tope de bytes cuenta solo el cuerpo; Node, por omision, deja pasar 16 KiB de cabeceras. */
export const SALUD_008_MAX_CABECERAS = 4 * 1024;
/** Una consulta sirve para todo un latido (las fallas tambien: no se golpea la ruta). */
export const SALUD_008_CACHE_MS = LATIDO_FOTO_MS;
/** La unica huella de una consulta fallida: ni URL, ni host, ni direccion, ni valor. */
export const AVISO_SALUD_008 = 'aviso: salud 008 no disponible';

const PUERTO = 443;
const URL_MAX = 512;
const DIRECCIONES_MAX = 16;
const LARGO_VERSION_CORTA = 12;
const RE_URL = /^https:\/\/([A-Za-z0-9.-]+)(?::443)?(\/[A-Za-z0-9._~/-]*)?$/;
const RE_ETIQUETA = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const RE_SHA = /^[0-9a-f]{40}$/;
const RE_TIPO_JSON = /^application\/json(?:\s*;\s*charset=utf-8)?$/i;
const ESTADOS_ACEPTADOS = Object.freeze([200, 503]);
const FALLA = congelar({ ok: false });

const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const falloSalud = (codigo) => Object.assign(new Error(codigo), { code: `ERR_${codigo}` });

// ---------------------------------------------------------------- la URL

/**
 * @param {unknown} valor lo que se dio en `--salud-008`
 * @returns {Readonly<{host: string, ruta: string}>|null} `null` si no cumple TODAS las reglas de la URL
 */
export function analizarUrlSalud(valor) {
  if (typeof valor !== 'string' || valor.length > URL_MAX || !RE_URL.test(valor)) return null;
  let u;
  try {
    u = new URL(valor);
  } catch {
    return null;
  }
  const etiquetas = u.hostname.split('.');
  const nombre = u.protocol === 'https:' && u.port === '' && u.username === '' && u.password === '' && u.search === '' && u.hash === ''
    && net.isIP(u.hostname) === 0 && u.hostname.length <= 253 && etiquetas.length >= 2
    && etiquetas.every((e) => RE_ETIQUETA.test(e)) && !/^[0-9]+$/.test(etiquetas[etiquetas.length - 1]);
  return nombre ? Object.freeze({ host: u.hostname, ruta: u.pathname }) : null;
}

// ---------------------------------------------------------------- las direcciones

/** Bloques IPv4 que NO son publicos: [base, bits]. */
const BLOQUES_V4 = Object.freeze([
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
  ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]);
const RE_V4 = /^(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})$/;

/** @returns {number[]|null} los 4 octetos de una IPv4 en puntos, sin ceros de relleno */
function octetos(texto) {
  const m = RE_V4.exec(texto);
  const o = m === null ? null : m.slice(1).map(Number);
  return o !== null && o.every((n) => n <= 255) ? o : null;
}
const entero32 = ([a, b, c, d]) => ((a * 256 + b) * 256 + c) * 256 + d;
const BLOQUES_V4_NUM = BLOQUES_V4.map(([base, bits]) => [entero32(octetos(base)), 2 ** (32 - bits)]);

function v4Publica(texto) {
  const o = octetos(texto);
  if (o === null) return false;
  const n = entero32(o);
  return !BLOQUES_V4_NUM.some(([base, tam]) => Math.floor(n / tam) === Math.floor(base / tam));
}

/** @returns {number[]|null} los 8 grupos de 16 bits de una IPv6 sin zona; `null` si no se puede leer */
function grupos6(texto) {
  if (texto.includes('%')) return null;
  const cola = /^(.*:)([0-9]+\.[0-9.]+)$/.exec(texto);
  const o = cola === null ? null : octetos(cola[2]);
  if (cola !== null && o === null) return null;
  const s = o === null ? texto : `${cola[1]}${(o[0] * 256 + o[1]).toString(16)}:${(o[2] * 256 + o[3]).toString(16)}`;
  const partes = s.split('::');
  if (partes.length > 2) return null;
  const lado = (t) => (t === '' ? [] : t.split(':'));
  const izq = lado(partes[0]);
  const der = partes.length === 2 ? lado(partes[1]) : [];
  const faltan = 8 - izq.length - der.length;
  if (partes.length === 1 ? izq.length !== 8 : faltan < 1) return null;
  const todos = [...izq, ...Array.from({ length: partes.length === 2 ? faltan : 0 }, () => '0'), ...der];
  return todos.length === 8 && todos.every((g) => /^[0-9a-f]{1,4}$/i.test(g)) ? todos.map((g) => parseInt(g, 16)) : null;
}

/** Solo 2000::/3 (unicast global) y sin 2001::/23 (Teredo, ORCHID, protocolo), 2001:db8::/32, 2002::/16 (6to4) ni 3fff::/20 (documentacion). */
function v6Publica(texto) {
  const g = grupos6(texto);
  if (g === null || g[0] >>> 13 !== 1) return false;
  const reservado = (g[0] === 0x2001 && (g[1] < 0x200 || g[1] === 0xdb8)) || g[0] === 0x2002 || (g[0] === 0x3fff && g[1] <= 0xfff);
  return !reservado;
}

/**
 * @param {unknown} ip
 * @returns {boolean} una IPv4 o IPv6 bien formada que es publica (alcanzable en Internet); todo lo demas es `false`
 */
export function esDireccionPublica(ip) {
  if (typeof ip !== 'string') return false;
  const familia = net.isIP(ip);
  if (familia === 4) return v4Publica(ip);
  return familia === 6 ? v6Publica(ip) : false;
}

// ---------------------------------------------------------------- el lookup propio

/** @returns {Array<{address: string, family: 4|6}>|null} la lista ya revisada, o `null` si algo no cuadra o alguna no es publica */
function revisar(lista) {
  if (!Array.isArray(lista) || lista.length === 0 || lista.length > DIRECCIONES_MAX) return null;
  const ok = lista.every((d) => esObjeto(d) && typeof d.address === 'string' && net.isIP(d.address) === d.family && esDireccionPublica(d.address));
  return ok ? lista.map((d) => ({ address: d.address, family: d.family })) : null;
}

/**
 * El `lookup` de `net.connect`: resuelve con `resolver(host)` UNA vez y entrega lo revisado (la lista con `all`, la primera sin ella).
 * @param {(host: string) => Promise<Array<{address: string, family: number}>>} resolver
 * @returns {(host: string, opciones: object|Function, alTerminar?: Function) => void}
 */
export function crearLookup(resolver) {
  return (host, opciones, alTerminar) => {
    const devolver = typeof opciones === 'function' ? opciones : alTerminar;
    const todas = esObjeto(opciones) && opciones.all === true;
    Promise.resolve().then(() => resolver(host)).then((lista) => {
      const revisadas = revisar(lista);
      if (revisadas === null) throw falloSalud('SALUD_DIRECCION');
      if (todas) devolver(null, revisadas);
      else devolver(null, revisadas[0].address, revisadas[0].family);
    }).catch(() => devolver(falloSalud('SALUD_DIRECCION')));
  };
}

/** El resolutor real: todas las direcciones del nombre, tal como las da el sistema. */
const resolverReal = (host) => dns.promises.lookup(host, { all: true, verbatim: true });

// ---------------------------------------------------------------- la peticion

/** Atiende la respuesta: corta lo que no sea 200/503, valida cabeceras y cuenta los bytes al recibir. */
function recibir(res, { maxBytes, terminar }) {
  const { statusCode: status, headers } = res;
  if (!ESTADOS_ACEPTADOS.includes(status)) {
    res.destroy();
    terminar(null, { status, tipo: null, cuerpo: Buffer.alloc(0) });
    return;
  }
  const largo = headers['content-length'];
  const codificacion = headers['content-encoding'];
  if ((codificacion !== undefined && codificacion !== 'identity') || (largo !== undefined && !(Number(largo) <= maxBytes))) {
    res.destroy();
    terminar(falloSalud('SALUD_CABECERA'));
    return;
  }
  const partes = [];
  let total = 0;
  res.on('data', (trozo) => {
    total += trozo.length;
    if (total > maxBytes) {
      res.destroy();
      terminar(falloSalud('SALUD_TAMANO'));
      return;
    }
    partes.push(trozo);
  });
  res.on('end', () => terminar(null, { status, tipo: headers['content-type'] ?? null, cuerpo: Buffer.concat(partes) }));
  res.on('close', () => terminar(falloSalud('SALUD_CORTADA')));
  res.on('error', () => terminar(falloSalud('SALUD_RED')));
}

/**
 * Un GET por HTTPS con las salvaguardas del encabezado. Rechaza con un error de texto fijo (`SALUD_*`), nunca con el de la red.
 * @param {{host: string, ruta: string, maxBytes: number, signal: AbortSignal, resolver: Function, request?: Function}} datos `request`: solo las pruebas
 * @returns {Promise<{status: number, tipo: string|null, cuerpo: Buffer}>}
 */
export function pedirHttps({ host, ruta, maxBytes, signal, resolver, request = https.request }) {
  return new Promise((resolve, reject) => {
    const agente = new https.Agent({
      keepAlive: false, maxSockets: 1, lookup: crearLookup(resolver), rejectUnauthorized: true, minVersion: 'TLSv1.2', ca: rootCertificates,
    });
    let terminado = false;
    const terminar = (error, valor) => {
      if (terminado) return;
      terminado = true;
      agente.destroy();
      if (error) reject(falloSalud('SALUD_RED')); else resolve(valor);
    };
    const peticion = request({
      method: 'GET', host, port: PUERTO, path: ruta, agent: agente, servername: host, maxHeaderSize: SALUD_008_MAX_CABECERAS,
      headers: { accept: 'application/json', 'accept-encoding': 'identity' },
    }, (res) => recibir(res, { maxBytes, terminar }));
    const cortar = () => { peticion.destroy(); terminar(falloSalud('SALUD_TOPE')); };
    if (signal.aborted) cortar(); else signal.addEventListener('abort', cortar, { once: true });
    peticion.on('error', () => terminar(falloSalud('SALUD_RED')));
    peticion.end();
  });
}

// ---------------------------------------------------------------- la lectura

/** @returns {{ok: true, valor: {version: string}}|{ok: false}} */
function interpretar(r) {
  if (!esObjeto(r) || !ESTADOS_ACEPTADOS.includes(r.status) || typeof r.tipo !== 'string' || !RE_TIPO_JSON.test(r.tipo)) return FALLA;
  if (!Buffer.isBuffer(r.cuerpo) || r.cuerpo.length > SALUD_008_MAX_BYTES) return FALLA;
  let o;
  try {
    o = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(r.cuerpo));
  } catch {
    return FALLA;
  }
  const version = esObjeto(o) && Object.hasOwn(o, 'version') ? o.version : null;
  if (typeof version !== 'string' || !RE_SHA.test(version)) return FALLA;
  return congelar({ ok: true, valor: { version: version.slice(0, LARGO_VERSION_CORTA) } });
}

/**
 * Una consulta de salud, con todo inyectado. Nunca lanza.
 * @param {{url: unknown, pedir?: Function, resolver?: Function, topeMs?: number}} datos `topeMs`: solo las pruebas (el real es `SALUD_008_TOPE_MS`)
 * @returns {Promise<Readonly<{ok: true, valor: {version: string}}|{ok: false}>>} `version`: 12 caracteres hexadecimales
 */
export async function leerSalud008({ url, pedir = pedirHttps, resolver = resolverReal, topeMs = SALUD_008_TOPE_MS }) {
  const destino = analizarUrlSalud(url);
  if (destino === null) return FALLA;
  const control = new AbortController();
  let reloj;
  const vencido = new Promise((_, rechazar) => {
    reloj = setTimeout(() => { control.abort(); rechazar(falloSalud('SALUD_TOPE')); }, topeMs);
  });
  try {
    const r = await Promise.race([Promise.resolve().then(() => pedir({ host: destino.host, ruta: destino.ruta, maxBytes: SALUD_008_MAX_BYTES, signal: control.signal, resolver })), vencido]);
    return interpretar(r);
  } catch {
    return FALLA;
  } finally {
    clearTimeout(reloj);
  }
}

/**
 * La consulta con cache (un latido; las fallas tambien) y su aviso fijo.
 * @param {{url: unknown, pedir?: Function, resolver?: Function, registrar?: (linea: string) => void}} datos
 * @returns {Readonly<{leer: (ahoraMs: number) => Promise<Readonly<{ok: boolean, valor?: {version: string}}>>}>}
 */
export function crearSalud008({ url, pedir, resolver, registrar = () => {} }) {
  let cache = null;
  const consultar = async () => {
    const r = await leerSalud008({ url, pedir, resolver });
    if (!r.ok) {
      try { registrar(AVISO_SALUD_008); } catch { /* un aviso que falla no corta */ }
    }
    return r;
  };
  return Object.freeze({
    leer(ahoraMs) {
      const vigente = cache !== null && ahoraMs >= cache.desde && ahoraMs - cache.desde < SALUD_008_CACHE_MS - TOLERANCIA_LATIDO_MS;
      if (!vigente) cache = { desde: ahoraMs, promesa: consultar() };
      return cache.promesa;
    },
  });
}
