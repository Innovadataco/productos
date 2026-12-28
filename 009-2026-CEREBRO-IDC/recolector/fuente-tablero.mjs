/**
 * Fuente TABLERO (OPCIONAL) del Monitor de trabajo: las filas de iniciativa del TABLERO de ODIN, sin ningun otro
 * texto. Se lee solo con la opcion `--tablero`; sin ella, o con una falla, el monitor sigue con sus proyectos de
 * desarrollo y sin las demas filas.
 *
 * FORMATO (confirmado por Fabrica Cerebro): tabla markdown con cabecera `Area | Iniciativa | Estado | Proximo hito |
 * Fecha | Bloqueo | Ficha`. Area: IDC, CGR o INV (el titulo de una fila INV se reemplaza por su categoria, `etiqueta-inv.mjs`). Iniciativa: `[COD] Titulo`, con el codigo entre corchetes solo en las
 * de desarrollo; el titulo se corta antes de « — », « (» o « · », a 60 como mucho, y sin montos (`$...` y cifras con M).
 * Estado: texto libre; se normaliza por la PRIMERA palabra clave (pausa, cerrad, en curso / maxima prioridad / en
 * produccion; el resto, ESPERA) y su texto NO pasa. Fecha: solo `dd-mm` o `dd-mes` (el anio, el actual de Bogota);
 * lo demas, null. No pasan el proximo hito, el bloqueo ni la ficha. Una fila que no se entiende se omite.
 */
import { abrirRegular } from './lectura.mjs';
import { cortar, quitarNumeroAnio } from './texto.mjs';
import { TOPE_BANDEJA_BYTES } from './constantes.mjs';
import { ok, falla } from './resultado.mjs';
import { generada } from './tiempo.mjs';
import { etiquetasInv } from './etiqueta-inv.mjs';

/** Filas que salen del TABLERO como mucho. */
export const TOPE_TABLERO_FILAS = 99;
const TOPE_TITULO_FILA = 60;

const RE_SEPARADOR = /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?$/;
const RE_ENLACE = /\[([^\]]*)\]\([^)]*\)/g;
const RE_BR = /<br\s*\/?>/gi;
const RE_CODIGO = /^(\[[A-Za-z0-9]{1,8}\])\s*(.*)$/;
const RE_CORTE = / — | \(| · /;
const RE_MONTO = /\$\s*[0-9][0-9.,]*\s*[MmKk]?|(^|\s)[0-9][0-9.,]*\s*M(?![A-Za-z])/g;
const RE_FECHA = /^~?\s*([0-9]{1,2})-([a-z]{3}|[0-9]{1,2})(?![a-z0-9])/;
const RE_INVISIBLES = /[\p{Cc}\p{Cf}]/gu;
const RE_008 = /(?<![0-9])008(?![0-9])/;
const CAMPOS = ['area', 'titulo', 'estado', 'fecha'];
const NOMBRES = { area: ['area'], titulo: ['iniciativa'], estado: ['estado'], fecha: ['fecha'] };
const AREAS = ['IDC', 'CGR', 'INV'];
/** Un area que no es de la lista no hereda el titulo publico de IDC: va a CGR, que sale sin titulo (lista blanca de `monitor.mjs`). */
const AREA_DESCONOCIDA = 'CGR';
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const PALABRAS_ESTADO = [['pausa', 'EN_PAUSA'], ['cerrad', 'CERRADO'], ['en curso', 'EN_CURSO'], ['maxima prioridad', 'EN_CURSO'], ['en produccion', 'EN_CURSO']];
const DIAS_MAX = 31;

/** El texto de una celda, sin el formato de markdown. */
function limpiar(texto) {
  return texto.replaceAll('\t', ' ').replace(RE_INVISIBLES, '').replace(RE_ENLACE, '$1').replace(RE_BR, ' ').replaceAll('**', '').replaceAll('`', '').replace(/\s+/g, ' ').trim();
}

const sinTildes = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const esSeparador = (linea) => linea.trim().startsWith('|') && RE_SEPARADOR.test(linea.trim());
const esFila = (linea) => linea.trim().startsWith('|');

/** @returns {string[]} las celdas de una fila de tabla, ya limpias */
const celdasDe = (linea) => linea.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(limpiar);

/** @returns {Record<string, number>|null} columna de cada campo segun la cabecera; `null` si no hay columna de iniciativa */
function columnasDe(cabecera) {
  const nombres = cabecera.map(sinTildes);
  const hallado = {};
  for (const campo of CAMPOS) {
    const i = nombres.findIndex((n) => NOMBRES[campo].includes(n));
    if (i >= 0) hallado[campo] = i;
  }
  return Object.hasOwn(hallado, 'titulo') ? hallado : null;
}

/** @returns {'EN_CURSO'|'ESPERA'|'EN_PAUSA'|'CERRADO'} por la palabra clave que aparece primero */
function estadoDe(texto) {
  const t = sinTildes(texto);
  const hallados = PALABRAS_ESTADO.map(([palabra, estado]) => ({ i: t.indexOf(palabra), estado })).filter((h) => h.i >= 0);
  return hallados.length === 0 ? 'ESPERA' : hallados.reduce((a, h) => (h.i < a.i ? h : a)).estado;
}

/** @returns {string|null} `AAAA-MM-DD` si el texto empieza por `dd-mm` o `dd-mes`; si no, `null` */
function fechaDe(texto, anio) {
  const m = RE_FECHA.exec(sinTildes(texto));
  if (m === null) return null;
  const mes = /^[0-9]+$/.test(m[2]) ? Number(m[2]) : MESES.indexOf(m[2]) + 1;
  const dia = Number(m[1]);
  if (mes < 1 || mes > MESES.length || dia < 1 || dia > DIAS_MAX) return null;
  return `${anio}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

/** @returns {{codigo: string, titulo: string}|null} el codigo entre corchetes y el titulo corto y sin montos */
function iniciativaDe(celda) {
  const m = RE_CODIGO.exec(celda);
  const resto = quitarNumeroAnio(m === null ? celda : m[2]).split(RE_CORTE)[0].replace(RE_MONTO, ' ').replace(/\s+/g, ' ').trim();
  const titulo = cortar(resto, TOPE_TITULO_FILA).trim();
  return titulo === '' || RE_008.test(titulo) ? null : { codigo: m === null ? '' : m[1], titulo };
}

/** @returns {{codigo: string, titulo: string, area: string, estado: string, fecha: string|null}|null} la fila de datos; `null` si no se entiende */
function filaDe(celdas, col, anio) {
  const dato = (campo) => (Object.hasOwn(col, campo) ? (celdas[col[campo]] ?? '') : '');
  const iniciativa = iniciativaDe(dato('titulo'));
  if (iniciativa === null) return null;
  const area = dato('area').toUpperCase();
  return { ...iniciativa, area: AREAS.includes(area) ? area : AREA_DESCONOCIDA, estado: estadoDe(dato('estado')), fecha: fechaDe(dato('fecha'), anio) };
}

/**
 * @param {unknown} texto el TABLERO.md
 * @param {{ahoraMs?: number}} [opciones] `ahoraMs` da el anio de las fechas `dd-mes` (el de Bogota)
 * @returns {Array<{codigo: string, titulo: string, area: string, estado: string, fecha: string|null}>} hasta `TOPE_TABLERO_FILAS`, en el orden del archivo
 */
export function parsearTablero(texto, { ahoraMs = Date.now() } = {}) {
  if (typeof texto !== 'string') return [];
  const anio = generada(ahoraMs).slice(0, 4);
  const lineas = texto.split(/\r?\n/);
  const filas = [];
  let columnas = null;
  lineas.forEach((linea, i) => {
    if (!esFila(linea)) { columnas = null; return; }
    if (esSeparador(linea)) return;
    if (esSeparador(lineas[i + 1] ?? '')) { columnas = columnasDe(celdasDe(linea)); return; }
    const fila = columnas === null ? null : filaDe(celdasDe(linea), columnas, anio);
    if (fila !== null) filas.push(fila);
  });
  return conEtiquetasInv(filas.slice(0, TOPE_TABLERO_FILAS));
}

/** Las filas INV pierden su titulo real: quedan con su etiqueta de categoria (lista cerrada, numeral por posicion). */
function conEtiquetasInv(filas) {
  const etiquetas = etiquetasInv(filas.filter((f) => f.area === 'INV').map((f) => f.titulo));
  let i = 0;
  return filas.map((f) => (f.area === 'INV' ? { ...f, titulo: etiquetas[i++] } : f));
}

/**
 * @param {{archivo: string, ahoraMs?: number}} opciones ruta absoluta del TABLERO.md
 * @returns {Promise<Readonly<{ok: true, valor: Array<object>}|{ok: false, codigo: 'FUENTE'}>>}
 */
export async function leerTablero({ archivo, ahoraMs } = {}) {
  const abierto = await abrirRegular(archivo);
  if (!abierto.ok) return falla('FUENTE');
  const { manejador, st } = abierto.valor;
  try {
    if (st.size > TOPE_BANDEJA_BYTES) return falla('FUENTE');
    // Con tope real: se lee hasta el tope + 1 y, si hay mas, el archivo crecio despues del lstat y se rechaza.
    const buffer = Buffer.alloc(TOPE_BANDEJA_BYTES + 1);
    const { bytesRead } = await manejador.read(buffer, 0, buffer.length, 0);
    return bytesRead > TOPE_BANDEJA_BYTES ? falla('FUENTE') : ok(parsearTablero(buffer.subarray(0, bytesRead).toString('utf8'), { ahoraMs }));
  } catch {
    return falla('FUENTE');
  } finally {
    await manejador.close().catch(() => {});
  }
}
