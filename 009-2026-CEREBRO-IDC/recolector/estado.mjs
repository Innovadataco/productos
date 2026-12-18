/**
 * Estado entre corridas (Fábrica Cerebro, GATE 1 de F4): corte anterior, estado
 * de caida de cada producto y eventos de las ultimas 24 h. Vive en `--estado
 * <dir>`, fuera del repo y de la entrega, modo 700. Corrupto = falla cerrada
 * (`FUENTE`). Se escribe solo despues de una entrega buena.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { PRODUCTOS, PRODUCTOS_VIGIA, REPOS, VENTANA_EVENTOS_MS } from './constantes.mjs';
import { congelar, ok, falla } from './resultado.mjs';
import { escribirAtomico } from './atomico.mjs';
import { abrirRegular } from './lectura.mjs';
import { TOPE_TITULO, TOPE_TEXTO } from './texto.mjs';

const ARCHIVO = 'estado.json';
const MAXIMO_BYTES = 1024 * 1024;
const MAXIMO_EVENTOS = 500;
const DESARROLLOS = ['desarrollo_pi', 'desarrollo_inv', 'desarrollo_cerebro'];
const CLAVES_ESTADO = ['caido', 'corteMs', 'eventos', 'puntas'];
const RE_SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const CLAVES_EVENTO = ['cantidad', 'de', 'ms', 'para', 'producto', 'repo', 'tipo'];
const CLAVES_EVENTO_CON_TEXTO = [...CLAVES_EVENTO, 'detalle', 'texto'].sort();

export const ESTADO_INICIAL = congelar({
  corteMs: null,
  puntas: Object.fromEntries(REPOS.map((r) => [r, null])),
  caido: Object.fromEntries(PRODUCTOS_VIGIA.map((p) => [p, false])),
  eventos: [],
});

/** @param {unknown} v */
const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/** @param {unknown} v */
const esEntero = (v) => Number.isSafeInteger(v) && v >= 0;
/** @param {object} o @param {string[]} claves */
const clavesIguales = (o, claves) => JSON.stringify(Object.keys(o).sort()) === JSON.stringify(claves);

/**
 * `texto` y `detalle` son opcionales (un estado de antes de cerebro-2 no los trae): texto o null, con tope.
 * @param {object} e
 * @returns {boolean}
 */
function textosValidos(e) {
  const vale = (v, max) => v === undefined || v === null || (typeof v === 'string' && v.length <= max);
  return vale(e.texto, TOPE_TITULO) && vale(e.detalle, TOPE_TEXTO);
}

/**
 * Evento guardado: misma forma que el de la foto, mas `ms` en lugar de `hora`.
 * @param {unknown} e
 * @returns {boolean}
 */
export function eventoValido(e) {
  const claves = esObjeto(e) && (clavesIguales(e, CLAVES_EVENTO) || clavesIguales(e, CLAVES_EVENTO_CON_TEXTO));
  if (!claves || !Number.isSafeInteger(e.ms) || e.ms <= 0 || !textosValidos(e)) return false;
  if (e.tipo === 'CAIDA' || e.tipo === 'RECUPERA') {
    return e.de === null && e.para === 'produccion' && e.repo === null && e.cantidad === null && PRODUCTOS.includes(e.producto);
  }
  if (e.tipo !== 'COMMIT') return false;
  const deValido = e.de === null || DESARROLLOS.includes(e.de);
  const productoValido = e.producto === null || PRODUCTOS.includes(e.producto);
  const cantidadValida = Number.isSafeInteger(e.cantidad) && e.cantidad >= 1 && e.cantidad <= 99;
  return deValido && productoValido && cantidadValida && e.para === 'github' && REPOS.includes(e.repo);
}

/**
 * La punta de cada repo: un sha hex exacto o `null`. Es el unico campo del
 * estado que admite un sha, y no sale en la foto.
 * @param {unknown} p
 * @returns {boolean}
 */
function puntasValidas(p) {
  return esObjeto(p) && clavesIguales(p, [...REPOS].sort())
    && Object.values(p).every((v) => v === null || (typeof v === 'string' && RE_SHA.test(v)));
}

/**
 * @param {unknown} s
 * @returns {boolean}
 */
function estadoValido(s) {
  if (!esObjeto(s) || !clavesIguales(s, CLAVES_ESTADO)) return false;
  if (s.corteMs !== null && !esEntero(s.corteMs)) return false;
  if (!puntasValidas(s.puntas)) return false;
  const caidoValido = esObjeto(s.caido) && clavesIguales(s.caido, [...PRODUCTOS_VIGIA].sort())
    && Object.values(s.caido).every((v) => typeof v === 'boolean');
  return caidoValido && Array.isArray(s.eventos) && s.eventos.length <= MAXIMO_EVENTOS && s.eventos.every(eventoValido);
}

/**
 * La carpeta de estado: absoluta, real (no enlace), del usuario y sin acceso para otros.
 * @param {unknown} dir
 * @returns {Promise<boolean>}
 */
export async function carpetaValida(dir) {
  if (typeof dir !== 'string' || !path.isAbsolute(dir)) return false;
  const st = await fs.lstat(dir).catch(() => null);
  if (st === null || !st.isDirectory()) return false;
  return st.uid === process.getuid() && (st.mode & 0o077) === 0;
}

/**
 * @param {string} dir
 * @returns {Promise<string|null|undefined>} texto, `null` si no existe, `undefined` si es ilegible
 */
async function leerArchivo(dir) {
  const abierto = await abrirRegular(path.join(dir, ARCHIVO));
  if (!abierto.ok) return abierto.codigo === 'AUSENTE' ? null : undefined;
  const { manejador, st } = abierto.valor;
  try {
    return st.size > MAXIMO_BYTES ? undefined : await manejador.readFile({ encoding: 'utf8' });
  } catch {
    return undefined;
  } finally {
    await manejador.close().catch(() => {});
  }
}

/**
 * @param {{dir: string}} opciones
 */
export async function leerEstado({ dir } = {}) {
  if (!(await carpetaValida(dir))) return falla('FUENTE');
  const texto = await leerArchivo(dir);
  if (texto === undefined) return falla('FUENTE');
  if (texto === null) return ok(ESTADO_INICIAL);
  let estado;
  try {
    estado = JSON.parse(texto);
  } catch {
    return falla('FUENTE');
  }
  return estadoValido(estado) ? ok(estado) : falla('FUENTE');
}

/**
 * @param {{dir: string, estado: object, renombrar?: Function}} datos
 */
export async function guardarEstado({ dir, estado, renombrar }) {
  if (!(await carpetaValida(dir)) || !estadoValido(estado)) return falla('FUENTE');
  const r = await escribirAtomico({ dir, nombre: ARCHIVO, contenido: JSON.stringify(estado), modo: 0o600, renombrar });
  return r.ok ? ok(true) : falla('FUENTE');
}

/**
 * Estado para la proxima corrida: corte nuevo, caidas vigentes y eventos de las
 * ultimas 24 h, del mas nuevo al mas viejo (a lo sumo 500).
 * @param {{previo: object, ahoraMs: number, caido: Record<string, boolean>, eventosNuevos: object[], puntas?: Record<string, string|null>}} datos
 */
export function siguienteEstado({ previo, ahoraMs, caido, eventosNuevos, puntas = previo.puntas }) {
  const desde = ahoraMs - VENTANA_EVENTOS_MS;
  const eventos = [...eventosNuevos, ...previo.eventos]
    .filter((e) => e.ms >= desde)
    .sort((a, b) => b.ms - a.ms)
    .slice(0, MAXIMO_EVENTOS);
  return congelar({ corteMs: ahoraMs, puntas: { ...puntas }, caido: { ...caido }, eventos });
}
