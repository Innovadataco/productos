/**
 * Fuente TABLERO (OPCIONAL) del Monitor de trabajo: las filas de iniciativa del TABLERO de ODIN, sin ningun otro
 * texto. Se lee solo con la opcion `--tablero`; sin ella, o con una falla, el monitor sigue con sus proyectos de
 * desarrollo y sin las demas filas.
 *
 * FORMATO (confirmado por Fabrica Cerebro): tabla markdown con cabecera `Area | Iniciativa | Estado | Proximo hito |
 * Fecha | Bloqueo | Ficha`. Area: IDC, CGR o INV (el titulo de una fila INV se reemplaza por su categoria, `etiqueta-inv.mjs`). Iniciativa: `[COD] Titulo`, con el codigo entre corchetes solo en las
 * de desarrollo; el titulo se corta antes de « — », « (» o « · », a 60 como mucho, y sin montos (`$...` y cifras con M).
 * Estado: texto libre; se normaliza por la PRIMERA palabra clave (pausa, cerrad, en curso / maxima prioridad / en
 * produccion; el resto, ESPERA) y su texto NO pasa. Una celda que ABRE con la palabra «Arranque» (solo al comienzo) es EN_CURSO. Fecha (monitor-5): `fecha` es la de «actualizado», la `dd-mm` (o `dd-mes`) con
 * que ABRE la celda Estado, con el anio de Bogota (si asi quedaria en el futuro, el anterior; `31-02` no es fecha) y, si la celda
 * no abre con una fecha, la del hito; `hito` es la columna Fecha (`dd-mm`/`dd-mes`, anio de Bogota). Lo demas, null. No pasan el
 * proximo hito (su texto), el bloqueo ni la ficha. Una fila que no se entiende se omite.
 * Fecha (correccion): `fecha` es la PRIMERA fecha `dd-mm[ hh:mm]`/`dd-mes` de la celda Estado, abra o no la celda (una cifra como «3-4 veces» no cuenta).
 * La fila [008] puede llevar el campo INTERNO `produccion: {hex, desdeMs}` (`produccionDe`): solo confirma la hora del despliegue en la linea base de
 * `version-008.mjs`; no es un campo del monitor (`monitor.mjs` publica solo campos explicitos).
 * Fase y siguiente (monitor-6): `fase` sale del COMIENZO de la celda Estado y `siguiente` del COMIENZO de la celda «Proximo hito»; cada uno se REARMA con el codigo en una forma cerrada
 * («Arranque», «Fase X», «Fase X en construccion», «Arranque · fase X», «Arranque · fase X en construccion»; «PR n», «PR n de la fase X») o es null, y lo que siga en la celda no pasa.
 * Una fila INV lleva null en ambos. El separador entre «Arranque» y «fase» admite cualquier signo no alfanumerico y siempre sale como « · ».
 * La version de [008] NO se lee de aqui: el TABLERO escribe «en produccion» con 8 hex y el contrato pide 12 (la da la salud).
 * COSTO (orden 30-12-C): lineal en el tamano del texto, con topes de texto, celda, columnas y marcas combinantes seguidas (`tablero-topes.mjs`); lo que pase de un tope se ignora y se avisa UNA vez con una linea
 * fija sin textos. Un TABLERO normal no llega a ningun tope y su salida no cambia. El parser se detiene al reunir `TOPE_TABLERO_FILAS` filas (lo demas nunca salia).
 */
import { abrirRegular } from './lectura.mjs';
import { cortar, quitarNumeroAnio } from './texto.mjs';
import { TOPE_BANDEJA_BYTES } from './constantes.mjs';
import { ok, falla } from './resultado.mjs';
import { generada, instanteBogota } from './tiempo.mjs';
import { etiquetasInv } from './etiqueta-inv.mjs';
import { AVISO_TABLERO_TOPE, TOPE_CELDA_CHARS, TOPE_COLUMNAS, TOPE_TABLERO_CHARS, limitarMarcas, quitarEnlaces, quitarPuntuacionFinal, recortarA } from './tablero-topes.mjs';

export { AVISO_TABLERO_TOPE };

/** Filas que salen del TABLERO como mucho. */
export const TOPE_TABLERO_FILAS = 99;
const TOPE_TITULO_FILA = 60;

const RE_SEPARADOR = /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?$/;
const RE_BR = /<br\s*\/?>/gi;
const RE_CODIGO = /^(\[[A-Za-z0-9]{1,8}\])\s*(.*)$/;
const RE_CORTE = / — | \(| · /;
const RE_MONTO = /\$\s*[0-9][0-9.,]*\s*[MmKk]?|(^|\s)[0-9][0-9.,]*\s*M(?![A-Za-z])/g;
const RE_FECHA = /^~?\s*([0-9]{1,2})-([a-z]{3}|[0-9]{1,2})(?![a-z0-9])/;
/** Una fecha suelta en medio de la celda: SOLO `dd-mm hh:mm` (2 cifras, tras espacio, punto medio, parentesis o asterisco). Sin hora es texto libre («12-11 con abogado», «pasos 1-12») y no se publica. */
const RE_FECHA_SUELTA = /(?<=^|[\s·(*])([0-9]{2})-(0[1-9]|1[0-2])(?=\s+(?:[01]?[0-9]|2[0-3]):[0-5][0-9](?![0-9]))/;
/** «en produccion <hex>» (ya sin tildes ni comillas invertidas): el hex corto con que el TABLERO anuncia el despliegue. */
const RE_EN_PRODUCCION = /en produccion\s+([0-9a-f]{7,12})(?![0-9a-z])/;
/** `dd-mm hh:mm` (hora de Bogota). */
const RE_FECHA_HORA = /(?<![0-9a-z-])([0-9]{1,2})-(0[1-9]|1[0-2])\s+([01]?[0-9]|2[0-3]):([0-5][0-9])(?![0-9])/;
const RE_FECHA_HORA_G = new RegExp(RE_FECHA_HORA.source, 'g');
/** La `dd-mm hh:mm` que cierra el texto. */
const RE_FECHA_HORA_FINAL = new RegExp(`${RE_FECHA_HORA.source}$`);
const RE_INVISIBLES = /[\p{Cc}\p{Cf}]/gu;
const RE_008 = /(?<![0-9])008(?![0-9])/;
const CAMPOS = ['area', 'titulo', 'estado', 'fecha', 'siguiente'];
const NOMBRES = { area: ['area'], titulo: ['iniciativa'], estado: ['estado'], fecha: ['fecha'], siguiente: ['proximo hito'] };
const AREAS = ['IDC', 'CGR', 'INV'];
/** Un area que no es de la lista no hereda el titulo publico de IDC: va a CGR, que sale sin titulo (lista blanca de `monitor.mjs`). */
const AREA_DESCONOCIDA = 'CGR';
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const PALABRAS_ESTADO = [['pausa', 'EN_PAUSA'], ['cerrad', 'CERRADO'], ['en curso', 'EN_CURSO'], ['maxima prioridad', 'EN_CURSO'], ['en produccion', 'EN_CURSO']];

/**
 * Cuantas veces algun tope recorto lo que se esta parseando (ver `tablero-topes.mjs`). El parser es sincrono y de un solo hilo: `parsearTablero` lo pone en 0 al empezar y
 * avisa al terminar si quedo en mas de 0.
 */
let recortes = 0;
const recorto = () => { recortes += 1; };

/** El texto de una celda, sin el formato de markdown. */
function limpiar(texto) {
  return quitarEnlaces(texto.replaceAll('\t', ' ').replace(RE_INVISIBLES, '')).replace(RE_BR, ' ').replaceAll('**', '').replaceAll('`', '').replace(/\s+/g, ' ').trim();
}

const sinTildes = (t) => limitarMarcas(t, recorto).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** Una celda cruda, acotada a `TOPE_CELDA_CHARS` (4096 unidades UTF-16 de la celda cruda, relleno de espacios incluido; no bytes) ANTES de limpiarla. */
function acotarCelda(celda) {
  if (celda.length <= TOPE_CELDA_CHARS) return celda;
  recorto();
  return recortarA(celda, TOPE_CELDA_CHARS);
}

const esSeparador = (linea) => linea.trim().startsWith('|') && RE_SEPARADOR.test(linea.trim());
const esFila = (linea) => linea.trim().startsWith('|');

/** @returns {string[]} las celdas de una fila de tabla (hasta `TOPE_COLUMNAS`), ya acotadas y limpias */
function celdasDe(linea) {
  const celdas = linea.trim().replace(/^\|/, '').replace(/\|$/, '').split('|', TOPE_COLUMNAS + 1);
  if (celdas.length > TOPE_COLUMNAS) recorto();
  return celdas.slice(0, TOPE_COLUMNAS).map((c) => limpiar(acotarCelda(c)));
}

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

/** «Arranque» como PRIMERA palabra de la celda (sin tildes ni mayusculas); en cualquier otro lugar, o pegada a otras letras, no cuenta. */
const RE_ARRANQUE = /^arranque(?![a-z0-9])/;

/** @returns {'EN_CURSO'|'ESPERA'|'EN_PAUSA'|'CERRADO'} por la palabra clave que aparece primero; una celda que ABRE con «Arranque» es EN_CURSO */
function estadoDe(texto) {
  const t = sinTildes(texto);
  if (RE_ARRANQUE.test(t)) return 'EN_CURSO';
  const hallados = PALABRAS_ESTADO.map(([palabra, estado]) => ({ i: t.indexOf(palabra), estado })).filter((h) => h.i >= 0);
  return hallados.length === 0 ? 'ESPERA' : hallados.reduce((a, h) => (h.i < a.i ? h : a)).estado;
}

/** @returns {{mes: number, dia: number}|null} el dia y el mes con que empieza el texto (`dd-mm` o `dd-mes`); sin validar contra el calendario */
function diaMesDe(texto) {
  const m = RE_FECHA.exec(sinTildes(texto));
  if (m === null) return null;
  return { mes: /^[0-9]+$/.test(m[2]) ? Number(m[2]) : MESES.indexOf(m[2]) + 1, dia: Number(m[1]) };
}

/** @returns {{mes: number, dia: number}|null} la PRIMERA fecha de la celda: la que la abre (como siempre) o, si no, la primera suelta en cualquier lugar */
function diaMesEnCelda(texto) {
  const t = sinTildes(texto);
  const abre = diaMesDe(t);
  if (abre !== null) return { ...abre, suelta: false };
  const m = RE_FECHA_SUELTA.exec(t);
  return m === null ? null : { mes: Number(m[2]), dia: Number(m[1]), suelta: true };
}

/** `31-02` no existe: el dia debe ser de ese mes en ese anio. */
function existe(anio, { mes, dia }) {
  const d = new Date(Date.UTC(anio, mes - 1, dia));
  return d.getUTCFullYear() === anio && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia;
}

const aTexto = (anio, { mes, dia }) => `${String(anio).padStart(4, '0')}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;

/** @returns {string|null} `AAAA-MM-DD` (con el anio dado) si el texto empieza por una fecha `dd-mm` o `dd-mes` que existe; si no, `null` */
function fechaDe(texto, anio) {
  const dm = diaMesDe(texto);
  return dm !== null && existe(anio, dm) ? aTexto(anio, dm) : null;
}

/** @returns {string|null} como `fechaDe`, pero una fecha de «actualizado» no puede estar en el futuro: si lo estaria, es del anio anterior (si existe alli) */
function fechaPasada(texto, hoy) {
  const dm = diaMesEnCelda(texto);
  if (dm === null) return null;
  const anio = Number(hoy.slice(0, 4));
  // la que abre la celda puede ser del anio anterior; una suelta (con hora) solo del anio en curso: una fecha de plan futura no es «actualizado»
  const hallada = (dm.suelta ? [anio] : [anio, anio - 1]).find((a) => existe(a, dm) && aTexto(a, dm) <= hoy);
  return hallada === undefined ? null : aTexto(hallada, dm);
}

/** @returns {{codigo: string, titulo: string}|null} el codigo entre corchetes y el titulo corto y sin montos */
function iniciativaDe(celda) {
  const m = RE_CODIGO.exec(celda);
  const resto = quitarNumeroAnio(m === null ? celda : m[2]).split(RE_CORTE)[0].replace(RE_MONTO, ' ').replace(/\s+/g, ' ').trim();
  const titulo = cortar(resto, TOPE_TITULO_FILA).trim();
  return titulo === '' || RE_008.test(titulo) ? null : { codigo: m === null ? '' : m[1], titulo };
}

/**
 * DATO INTERNO (no sale al monitor: `monitor.mjs` publica solo campos explicitos): lo que la celda Estado de [008] dice de su despliegue.
 * @returns {{hex: string, desdeMs: number|null}|null} el hex de «en produccion <hex>» y la primera `dd-mm hh:mm` de la celda (anio y hora de Bogota,
 *   nunca posterior a `ahoraMs`; `null` si no hay hora, no existe o es futura); `null` si no hay «en produccion <hex>»
 */
function produccionDe(estado, ahoraMs) {
  const t = sinTildes(estado);
  const hex = RE_EN_PRODUCCION.exec(t);
  if (hex === null) return null;
  const f = fechaHoraDeProduccion(t.slice(0, hex.index), t.slice(hex.index + hex[0].length));
  const anio = Number(generada(ahoraMs).slice(0, 4));
  const dm = f === null ? null : { mes: Number(f[2]), dia: Number(f[1]) };
  const desdeMs = dm !== null && existe(anio, dm) ? instanteBogota({ anio, ...dm, hora: Number(f[3]), minuto: Number(f[4]) }) : null;
  return { hex: hex[1], desdeMs: desdeMs !== null && desdeMs <= ahoraMs ? desdeMs : null };
}

/**
 * La `dd-mm hh:mm` que fecha el despliegue, atada al hex: la pegada justo antes de «en produccion» (`28-12 07:44: en produccion <hex>`), si no la
 * primera que va DESPUES del hex y, si no, la ultima del mismo segmento (hasta « · ») antes de el.
 * @param {string} antes lo que precede a «en produccion» @param {string} despues lo que sigue al hex
 * @returns {RegExpExecArray|null}
 */
function fechaHoraDeProduccion(antes, despues) {
  const pegada = RE_FECHA_HORA_FINAL.exec(quitarPuntuacionFinal(antes));
  if (pegada !== null) return pegada;
  const siguiente = RE_FECHA_HORA.exec(despues);
  if (siguiente !== null) return siguiente;
  const segmento = antes.slice(antes.includes(' · ') ? antes.lastIndexOf(' · ') + 3 : 0);
  return [...segmento.matchAll(RE_FECHA_HORA_G)].at(-1) ?? null;
}

/** Cuanto del COMIENZO de una celda se mira para `fase` y `siguiente` (las formas cerradas miden menos de 40): el resto de la celda, por largo que sea, ni se normaliza. */
const COMIENZO_MAX = 120;
const SEPARADOR_FASE = '[^a-z0-9]+';
const CONSTRUCCION = '(\\s+en\\s+construccion)?';
/**
 * La `fase` desde el COMIENZO de la celda Estado (ya sin tildes ni mayusculas): «arranque», «fase X», «fase X en construccion», «arranque · fase X» y «arranque · fase X en
 * construccion», X de a a f, con limite de palabra al final («fase ab» y «arranque2» no son formas). Lo que siga en la celda se ignora.
 */
const RE_FASE_CELDA = new RegExp(`^(?:(arranque)(?:${SEPARADOR_FASE}fase\\s+([a-f])${CONSTRUCCION})?|fase\\s+([a-f])${CONSTRUCCION})(?![a-z0-9_])`);
/** El `siguiente` desde el COMIENZO de la celda «Proximo hito»: «pr n» o «pr n de la fase x» (n de 1 a 9999), con limite de palabra. */
const RE_SIGUIENTE_CELDA = /^pr\s+([1-9][0-9]{0,3})(?:\s+de\s+la\s+fase\s+([a-f]))?(?![a-z0-9_])/;

/**
 * @returns {string|null} la fase REARMADA con el codigo (nunca copiada de la celda): una de las cinco formas cerradas de `RE_FASE`, o `null` si la celda no abre con una
 */
function faseDe(celda) {
  const m = RE_FASE_CELDA.exec(sinTildes(celda.slice(0, COMIENZO_MAX)));
  if (m === null) return null;
  if (m[1] === undefined) return `Fase ${m[4].toUpperCase()}${m[5] === undefined ? '' : ' en construcción'}`;
  return m[2] === undefined ? 'Arranque' : `Arranque · fase ${m[2].toUpperCase()}${m[3] === undefined ? '' : ' en construcción'}`;
}

/** @returns {string|null} el siguiente REARMADO («PR n» o «PR n de la fase X»), o `null` si la celda no abre con una de esas formas */
function siguienteDe(celda) {
  const m = RE_SIGUIENTE_CELDA.exec(sinTildes(celda.slice(0, COMIENZO_MAX)));
  return m === null ? null : `PR ${m[1]}${m[2] === undefined ? '' : ` de la fase ${m[2].toUpperCase()}`}`;
}

/** @returns {{codigo: string, titulo: string, area: string, estado: string, fecha: string|null, hito: string|null, fase: string|null, siguiente: string|null}|null} la fila de datos; `null` si no se entiende */
function filaDe(celdas, col, hoy, ahoraMs) {
  const dato = (campo) => (Object.hasOwn(col, campo) ? (celdas[col[campo]] ?? '') : '');
  const iniciativa = iniciativaDe(dato('titulo'));
  if (iniciativa === null) return null;
  const area = dato('area').toUpperCase();
  const hito = fechaDe(dato('fecha'), Number(hoy.slice(0, 4)));
  const produccion = iniciativa.codigo === '[008]' && area === 'IDC' ? produccionDe(dato('estado'), ahoraMs) : null;
  return {
    ...iniciativa, area: AREAS.includes(area) ? area : AREA_DESCONOCIDA, estado: estadoDe(dato('estado')), fecha: fechaPasada(dato('estado'), hoy) ?? (hito !== null && hito > hoy ? null : hito), hito,
    // monitor-6: solo formas cerradas rearmadas; una fila INV no publica fase ni siguiente (planes privados)
    fase: area === 'INV' ? null : faseDe(dato('estado')),
    siguiente: area === 'INV' ? null : siguienteDe(dato('siguiente')),
    ...(produccion === null ? {} : { produccion }),
  };
}

/**
 * @param {unknown} texto el TABLERO.md
 * @param {{ahoraMs?: number, conLinea?: boolean, alRecortar?: () => void}} [opciones] `ahoraMs` da el anio de las fechas `dd-mes` (el de Bogota); con `conLinea` cada fila lleva ademas el campo INTERNO
 *   `linea` (el texto crudo de su linea del archivo, solo para emparejarla con la de main en `fecha-tablero.mjs`: nunca se publica ni sale de `leerTablero`); `alRecortar` se llama UNA vez, al final, si
 *   algun tope de `tablero-topes.mjs` recorto el texto (sin argumentos: nunca recibe texto)
 * @returns {Array<{codigo: string, titulo: string, area: string, estado: string, fecha: string|null, hito: string|null, fase: string|null, siguiente: string|null}>} hasta `TOPE_TABLERO_FILAS`, en el orden del archivo
 *   (`fase` y `siguiente`: la forma cerrada rearmada, o null; la fila [008] puede traer ademas el campo interno `produccion`, y con `conLinea` el interno `linea`)
 */
export function parsearTablero(texto, { ahoraMs = Date.now(), conLinea = false, alRecortar } = {}) {
  if (typeof texto !== 'string') return [];
  recortes = 0;
  const hoy = generada(ahoraMs).slice(0, 10);
  const acotado = texto.length > TOPE_TABLERO_CHARS ? (recorto(), recortarA(texto, TOPE_TABLERO_CHARS)) : texto;
  const lineas = acotado.split(/\r?\n/);
  const filas = [];
  let columnas = null;
  // se corta al llegar al tope de filas: el resto nunca saldria (la salida es la misma que si se recorriera todo)
  for (let i = 0; i < lineas.length && filas.length < TOPE_TABLERO_FILAS; i += 1) {
    const linea = lineas[i];
    if (!esFila(linea)) { columnas = null; continue; }
    if (esSeparador(linea)) continue;
    if (esSeparador(lineas[i + 1] ?? '')) { columnas = columnasDe(celdasDe(linea)); continue; }
    const fila = columnas === null ? null : filaDe(celdasDe(linea), columnas, hoy, ahoraMs);
    if (fila !== null) filas.push(conLinea ? { ...fila, linea } : fila);
  }
  if (recortes > 0 && typeof alRecortar === 'function') alRecortar();
  return conEtiquetasInv(filas);
}

/** Las filas INV pierden su titulo real: quedan con su etiqueta de categoria (lista cerrada, numeral por posicion). */
function conEtiquetasInv(filas) {
  const etiquetas = etiquetasInv(filas.filter((f) => f.area === 'INV').map((f) => f.titulo));
  let i = 0;
  return filas.map((f) => (f.area === 'INV' ? { ...f, titulo: etiquetas[i++] } : f));
}

/**
 * Las filas con la `fecha` que da `fechar` (el blame de `fecha-tablero.mjs`), y SIN el campo interno `linea`. Si `fechar` falla o da otra forma, las filas salen con la fecha de su celda.
 * @param {object[]} filas las del parser con `conLinea`
 * @param {Function|undefined} fechar `(filas, {mtimeMs}) => Promise<object[]>`
 */
async function conFechas(filas, fechar, mtimeMs) {
  const sinLinea = () => filas.map(({ linea: _linea, ...fila }) => fila);
  if (typeof fechar !== 'function') return sinLinea();
  try {
    const fechadas = await fechar(filas, { mtimeMs });
    return Array.isArray(fechadas) && fechadas.length === filas.length ? fechadas : sinLinea();
  } catch {
    return sinLinea();
  }
}

/**
 * @param {{archivo: string, ahoraMs?: number, fechar?: Function, registrar?: (linea: string) => void}} opciones ruta absoluta del TABLERO.md; `fechar(filas, {mtimeMs})` (opcional) pone la `fecha` por blame (ver `fecha-tablero.mjs`):
 *   recibe las filas con su `linea` cruda y la fecha de modificacion del archivo abierto; nunca corta la lectura. `registrar(linea)` (opcional) recibe `AVISO_TABLERO_TOPE` (fija, sin textos) si un tope recorto el TABLERO; un `registrar` que lanza no corta la lectura
 * @returns {Promise<Readonly<{ok: true, valor: Array<object>}|{ok: false, codigo: 'FUENTE'}>>}
 */
export async function leerTablero({ archivo, ahoraMs, fechar, registrar } = {}) {
  const abierto = await abrirRegular(archivo);
  if (!abierto.ok) return falla('FUENTE');
  const { manejador, st } = abierto.valor;
  try {
    if (st.size > TOPE_BANDEJA_BYTES) return falla('FUENTE');
    // Con tope real: se lee hasta el tope + 1 y, si hay mas, el archivo crecio despues del lstat y se rechaza.
    const buffer = Buffer.alloc(TOPE_BANDEJA_BYTES + 1);
    const { bytesRead } = await manejador.read(buffer, 0, buffer.length, 0);
    if (bytesRead > TOPE_BANDEJA_BYTES) return falla('FUENTE');
    const alRecortar = () => { try { registrar?.(AVISO_TABLERO_TOPE); } catch { /* el log no corta la lectura */ } };
    const filas = parsearTablero(buffer.subarray(0, bytesRead).toString('utf8'), { ahoraMs, conLinea: typeof fechar === 'function', alRecortar });
    return ok(await conFechas(filas, fechar, st.mtimeMs));
  } catch {
    return falla('FUENTE');
  } finally {
    await manejador.close().catch(() => {});
  }
}
