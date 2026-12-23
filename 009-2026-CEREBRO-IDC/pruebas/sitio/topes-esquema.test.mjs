// @ts-check
/**
 * Candado: sitio/app no define números propios que dupliquen un tope del esquema (misma fuente: esquema.mjs).
 * Solo se permiten las constantes numéricas de presentación, tiempo y dibujo de la lista cerrada de abajo.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { RANGOS, TOPES, EVENTOS_MAX, TAMANO_MAX_BYTES } from '../../sitio/esquema/esquema.mjs';
import { armarConsola, armarBandeja } from '../../sitio/app/consola.mjs';
import { armarVista } from '../../sitio/app/vista.mjs';
import { TOPE_BYTES } from '../../sitio/app/foto.mjs';
import { fotoGrafo, evento, AHORA_MS } from './foto-grafo.mjs';

/** TOPES_APP_DIR solo lo usa la comprobación de mutación (copia temporal de sitio/app); sin ella, la carpeta real. */
const APP = process.env.TOPES_APP_DIR ? new URL(`file://${process.env.TOPES_APP_DIR.replace(/\/?$/, '/')}`) : new URL('../../sitio/app/', import.meta.url);
const leer = (/** @type {string} */ f) => readFileSync(new URL(f, APP), 'utf8');

/** Lista cerrada, nombre por nombre: presentación, tiempo y dibujo. MAX_EVENTOS, MAX_ITEMS y TOPE_BYTES no están. */
const PERMITIDAS = new Set([
  'LATIDO_VIVO_MS', 'SIN_DATOS_MS', 'MS_SEGUNDO', 'PARPADEO_MS', 'DURACION_MIN_MS', 'MS_POR_UNIDAD', 'ESCALON_MS', 'RADIO_PUNTO',
  'NO_AUTORIZADO', 'LINEA_SIGUIENTE', 'DESFASE_BOGOTA_H', 'MS_HORA', 'VENTANA_MS', 'MAX_LOTE', 'MS_MINUTO', 'MIN_DIA',
  'DESFASE_BOGOTA_MIN', 'NIVEL_1_MS', 'NIVEL_2_MS', 'MAX_MENSAJES', 'TOQUE_MIN_PX', 'TOQUE_LINEA_MAX', 'MAX_ANUNCIADOS',
  'PESO_NORMAL', 'PESO_FABRICA_ODIN', 'MS_DIA', 'ANIO_MINIMO', 'EDAD_MAXIMA_MS', 'ADELANTO_MAXIMO_MS', 'HORAS_DIA', 'MIN_HORA',
  'SEG_MINUTO', 'FILAS_VISIBLES', 'ESPERA_INICIAL_MS', 'ESPERA_MAXIMA_MS', 'SILENCIO_MAXIMO_MS', 'VARIACION', 'LARGO_LINEA',
  // Mapa vivo (monitor-3): dibujo y presentación; TOPE_MONITOR_BYTES es el tope propio del contrato de monitor.json (256 KiB), no un tope de foto.json.
  'MAX_FILAS', 'COLUMNAS', 'ALTURAS', 'PUNTOS', 'TOPE_FILAS', 'TOPE_MONITOR_BYTES', 'HORAS_TIRA', 'LARGO_TEXTO', 'TOPE_ORBITAS', 'ALTURA_MAX_PULSO', 'PULSO_LARGO', 'MAX_AVISOS', 'DESTELLO_MS',
  // rediseño 22-12 (tokens): formato, curva en memoria, pasos de 1 % y cuenta de los números; ninguna duplica un tope del esquema.
  'MIL', 'MILLON', 'DECIMA_MILLON', 'MILLONES_PARA_ENTERO', 'DECIMAS', 'MENOR_VISIBLE', 'DECIMALES_MENUDOS', 'TOPE_SERIE', 'ANCHO_CHISPA', 'ALTO_CHISPA', 'PASOS', 'PISO_COLUMNA',
  'MARCA_HORA_VACIA', 'MARGEN_CHISPA', 'DESPLAZA_PUNTA', 'DECIMAL_TRAZO', 'DURACION_CONTEO_MS',
]);

/** Excepciones legítimas de los barridos de comparación con número, «archivo:texto». Hoy no hay ninguna. */
const EXCEPCIONES_COMPARACION = new Set([]);
const ARCHIVOS = () => readdirSync(APP).filter((f) => f.endsWith('.mjs'));

test('topes del esquema: en sitio/app solo hay constantes numéricas de la lista cerrada (const, let, var, con sangría o entre paréntesis)', () => {
  const propias = [];
  for (const archivo of ARCHIVOS()) {
    for (const m of leer(archivo).matchAll(/^\s*(?:export\s+)?(?:const|let|var)\s+([A-Z_0-9]+)\s*=\s*\(?\s*-?\d/gm)) {
      if (!PERMITIDAS.has(m[1])) propias.push(`${archivo}:${m[1]}`);
    }
  }
  assert.deepEqual(propias, []);
});

test('topes del esquema: ninguna comparación de largo con un número de dos o más cifras en sitio/app, ni comparación con número en consola.mjs y vista.mjs', () => {
  const sueltas = [];
  const barrer = (/** @type {string} */ archivo, /** @type {RegExp} */ patron) => {
    for (const m of leer(archivo).matchAll(patron)) {
      if (!EXCEPCIONES_COMPARACION.has(`${archivo}:${m[0]}`)) sueltas.push(`${archivo}:${m[0]}`);
    }
  };
  for (const archivo of ARCHIVOS()) barrer(archivo, /\.length\s*[<>]=?\s*\d{2,}/g);
  for (const archivo of ['consola.mjs', 'vista.mjs']) barrer(archivo, /[<>]=?\s*\d{2,}/g);
  assert.deepEqual(sueltas, []);
});

/**
 * Argumentos de cada llamada `esEntero(`, contando paréntesis, corchetes y llaves (no un `[^)]*`).
 * @param {string} fuente
 * @returns {string[][]}
 */
function llamadasEsEntero(fuente) {
  const llamadas = [];
  for (const m of fuente.matchAll(/\besEntero\(/g)) {
    let nivel = 1;
    let actual = '';
    const args = [];
    for (let i = m.index + m[0].length; i < fuente.length && nivel > 0; i += 1) {
      const c = fuente[i];
      if ('([{'.includes(c)) nivel += 1;
      else if (')]}'.includes(c)) nivel -= 1;
      if (nivel === 0) break;
      if (c === ',' && nivel === 1) { args.push(actual.trim()); actual = ''; } else actual += c;
    }
    args.push(actual.trim());
    llamadas.push(args);
  }
  return llamadas;
}

test('topes del esquema: cada esEntero de consola.mjs y vista.mjs toma sus límites de RANGOS o TOPES, sin dígitos sueltos', () => {
  const malas = [];
  let vistas = 0;
  for (const archivo of ['consola.mjs', 'vista.mjs']) {
    for (const args of llamadasEsEntero(leer(archivo))) {
      vistas += 1;
      const limites = args.slice(1).join(',').replace(/\[\d+\]/g, '');
      if (args.length < 2 || /(?<![\w.])\d/.test(limites) || !/\b(?:RANGOS|TOPES)\./.test(limites)) malas.push(`${archivo}:esEntero(${args.join(', ')})`);
    }
  }
  assert.ok(vistas > 0, 'no se encontró ninguna llamada: el extractor no ve nada');
  assert.deepEqual(malas, []);
});

test('topes del esquema: foto.mjs no define el tope de bytes con un literal y lo toma del esquema', () => {
  const fuente = leer('foto.mjs');
  assert.doesNotMatch(fuente, /1024\s*\*\s*1024/);
  assert.match(fuente, /import\s*\{[^}]*\bTAMANO_MAX_BYTES\b[^}]*\}\s*from\s*'\.\.\/esquema\/esquema\.mjs'/);
  assert.equal(TOPE_BYTES, TAMANO_MAX_BYTES);
});

test('topes del esquema: consola.mjs y vista.mjs importan TOPES y RANGOS del esquema', () => {
  assert.match(leer('consola.mjs'), /import\s*\{[^}]*\bTOPES\b[^}]*\bRANGOS\b[^}]*\}\s*from\s*'\.\.\/esquema\/esquema\.mjs'|import\s*\{[^}]*\bRANGOS\b[^}]*\bTOPES\b[^}]*\}\s*from\s*'\.\.\/esquema\/esquema\.mjs'/);
  assert.match(leer('vista.mjs'), /import\s*\{[^}]*\bRANGOS\b[^}]*\}\s*from\s*'\.\.\/esquema\/esquema\.mjs'/);
});

const commit = (/** @type {number} */ cantidad) => evento({ tipo: 'COMMIT', de: 'desarrollo_cerebro', para: 'github', repo: 'codigo', producto: 'cerebro', cantidad, texto: 'feat: ejemplo' });
const item = (/** @type {number} */ i) => ({ de: 'lider', para: 'ceo_idc', fecha: '17-12 09:00', titulo: `Ítem inventado ${i}`, cuerpo: '' });

test('bordes: cantidad de commits, máximo del esquema pasa y +1 da null', () => {
  assert.notEqual(armarConsola([commit(RANGOS.cantidad[1])]), null);
  assert.equal(armarConsola([commit(RANGOS.cantidad[1] + 1)]), null);
  assert.equal(armarConsola([commit(RANGOS.cantidad[0] - 1)]), null);
});

test('bordes: ítems de la bandeja, TOPES.bandeja pasa y +1 da null', () => {
  assert.notEqual(armarBandeja(Array.from({ length: TOPES.bandeja }, (_, i) => item(i))), null);
  assert.equal(armarBandeja(Array.from({ length: TOPES.bandeja + 1 }, (_, i) => item(i))), null);
});

/** @param {(f: Record<string, any>) => void} cambio */
const vista = (cambio) => armarVista(fotoGrafo(cambio), AHORA_MS);

test('bordes: bandeja_abiertos de la cabecera, máximo del esquema pasa y +1 da rechazo', () => {
  assert.equal(vista((f) => { f.cabecera.bandeja_abiertos = RANGOS.bandeja_abiertos[1]; }).ok, true);
  assert.equal(vista((f) => { f.cabecera.bandeja_abiertos = RANGOS.bandeja_abiertos[1] + 1; }).ok, false);
});

test('bordes: commits_hoy de GitHub, máximo del esquema pasa y +1 da rechazo', () => {
  assert.equal(vista((f) => { f.nodos.github.commits_hoy = RANGOS.commits_hoy[1]; }).ok, true);
  assert.equal(vista((f) => { f.nodos.github.commits_hoy = RANGOS.commits_hoy[1] + 1; }).ok, false);
});

test('bordes: producción arriba y total, máximos del esquema pasan y +1 da rechazo', () => {
  const [, maxTotal] = RANGOS.total;
  assert.equal(vista((f) => { f.nodos.produccion.total = maxTotal; f.nodos.produccion.arriba = RANGOS.arriba[1]; }).ok, true);
  assert.equal(vista((f) => { f.nodos.produccion.total = maxTotal + 1; }).ok, false);
  assert.equal(vista((f) => { f.nodos.produccion.arriba = RANGOS.arriba[1] + 1; }).ok, false);
});

test('bordes: EVENTOS_MAX sigue siendo el tope de la consola', () => {
  assert.equal(armarConsola(Array.from({ length: EVENTOS_MAX + 1 }, () => commit(1))), null);
});
