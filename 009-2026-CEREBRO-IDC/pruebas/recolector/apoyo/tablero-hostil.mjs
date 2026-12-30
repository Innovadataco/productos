// Apoyo de las pruebas del parser del TABLERO: TABLEROS inventados hostiles y de la FORMA real, de un tamano dado. Solo datos inventados.
import { performance } from 'node:perf_hooks';
import { parsearTablero } from '../../../recolector/fuente-tablero.mjs';

export const AHORA = Date.parse('2027-03-09T18:00:00Z');
export const CABECERA = '| Área | Iniciativa | Estado | Próximo hito | Fecha | Bloqueo | Ficha |\n| --- | --- | --- | --- | --- | --- | --- |\n';
export const KIB = 1024;

/** Repite `trozo` hasta llegar a unos `largo` caracteres (al menos una vez). */
export const repetir = (trozo, largo) => trozo.repeat(Math.max(1, Math.floor(largo / trozo.length)));

const COMBINANTES_INVERTIDOS = (largo) => `e${'\u0301'.repeat(Math.floor(largo / 2))}${'\u0316'.repeat(Math.floor(largo / 2))}`;

/** Una fila [009] (o la `iniciativa` dada) con `celda` en la columna pedida: `iniciativa`, `estado`, `hito`, `fecha` o `bloqueo`. */
export function filaConCelda(columna, celda, { iniciativa = '[009] Cerebro inventado', estado = 'En curso' } = {}) {
  const c = { iniciativa, estado, hito: '—', fecha: '—', bloqueo: '—' };
  c[columna] = celda;
  return `| IDC | ${c.iniciativa} | ${c.estado} | ${c.hito} | ${c.fecha} | ${c.bloqueo} | x |`;
}

/**
 * Las formas hostiles de UNA celda (cada una: el trozo que se repite, o la celda entera para las que no son repeticion).
 * @param {number} largo caracteres de la celda
 * @returns {Array<[string, string]>} [nombre, celda]
 */
export function celdasHostiles(largo) {
  return [
    ['x', 'x'.repeat(largo)], ['espacios', ' '.repeat(largo)], ['guiones', '-'.repeat(largo)], ['punto-medio', repetir(' · ', largo)], ['guion-largo', repetir(' — ', largo)],
    ['parentesis-abre', '('.repeat(largo)], ['parentesis-anidados', repetir('(a ', largo)], ['parentesis-cierra', ')'.repeat(largo)],
    ['corchetes-abre', '['.repeat(largo)], ['corchetes-cierra', ']'.repeat(largo)], ['enlace-sin-cierre', repetir('[a](', largo)], ['enlace-sin-parentesis', repetir('[a]', largo)],
    ['corchete-cierra-parentesis', repetir('](', largo)], ['enlaces-validos', repetir('[a](b)', largo)],
    ['br', repetir('<br>', largo)], ['br-sin-cierre', repetir('<br', largo)], ['asteriscos', '*'.repeat(largo)], ['backticks', '`'.repeat(largo)],
    ['combinantes-iguales', repetir('e\u0301', largo)], ['combinantes-invertidos', COMBINANTES_INVERTIDOS(largo)], ['combinantes-alternos', repetir('e\u0301\u0316', largo)],
    ['invisibles', '\u200b'.repeat(largo)], ['tabuladores', '\t'.repeat(largo)],
    ['monto-dolar', repetir('$1 ', largo)], ['monto-M', repetir('1M ', largo)], ['numeros-comas', repetir('1,', largo)], ['numero-anio', repetir('1-2025 ', largo)],
    ['fecha-suelta-casi', repetir('12-01 ', largo)], ['fecha-hora-casi', repetir('12-01 1:', largo)], ['fecha-hora', repetir('12-01 10:30 ', largo)],
    ['pr', repetir('PR 1 de la fase ', largo)], ['sustitutos-sueltos', '\ud800'.repeat(largo)], ['emoji', repetir('👾', largo)],
  ];
}

/** Estado de [008] con muchisima puntuacion ANTES de «en produccion <hex>» (la hora se ata hacia atras). */
export const filaProduccion008 = (antes) => `| IDC | [008] Inversiones inventado | ${antes} en producción abcdef0 | — | — | — | x |`;

/**
 * Los TABLEROS hostiles de ~`bytes`: una sola linea enorme por forma y columna, filas [008] con puntuacion, y las formas de tabla (separadores, barras, columnas).
 * @returns {Array<{nombre: string, texto: string}>}
 */
export function tablerosHostiles(bytes) {
  const lista = [];
  const agregar = (nombre, texto) => lista.push({ nombre, texto });
  for (const columna of ['iniciativa', 'estado', 'hito', 'fecha', 'bloqueo']) {
    for (const [forma, celda] of celdasHostiles(bytes)) agregar(`linea-${columna}-${forma}`, CABECERA + filaConCelda(columna, celda));
  }
  for (const [forma, trozo] of [['comas', ','], ['guion-espacio', '- '], ['puntos', '. '], ['dos-puntos', ':'], ['asterisco', '*'], ['punto-medio', ' · '], ['parentesis', '('], ['guion-unicode', '\u2013'], ['x', 'x']]) {
    agregar(`008-antes-${forma}`, CABECERA + filaProduccion008(`${repetir(trozo, bytes)}x`));
    agregar(`008-antes-${forma}-sin-letra`, CABECERA + filaProduccion008(repetir(trozo, bytes)));
  }
  agregar('008-despues-fecha-casi', CABECERA + filaProduccion008('').replace('abcdef0', `abcdef0${repetir(' 12-01 1:', bytes)}`));
  agregar('008-muchas-filas', CABECERA + repetir('| IDC | [008] Inv | 12-01 10:30 en producción abcdef0 · 11-01 09:00 · x | — | — | — | x |\n', bytes));
  agregar('barras-solo', `${CABECERA}${'|'.repeat(bytes)}`);
  agregar('barras-con-espacio', CABECERA + repetir('| ', bytes));
  agregar('celdas-cortas-en-una-linea', `${CABECERA}| IDC |${repetir(' [009] c |', bytes)}`);
  agregar('separador-hostil-x', `${CABECERA}|${repetir('---|', bytes)}x`);
  agregar('separador-hostil-espacios', `${CABECERA}|${repetir('--- |', bytes)} x`);
  agregar('separador-guiones', `${CABECERA}|${'-'.repeat(bytes)}x`);
  agregar('separadores-hostiles-muchos', CABECERA + repetir('|---|---|---x\n', bytes));
  agregar('cabecera-y-separador-alternos', repetir('|a|b|\n|---|---x\n', bytes));
  agregar('linea-sin-barra', 'x'.repeat(bytes));
  agregar('espacios-y-barra', `${' '.repeat(bytes)}|`);
  agregar('cabecera-de-muchas-columnas', `|${repetir(' c |', bytes)}\n|${repetir('---|', bytes / 4)}\n| IDC | [009] x |`);
  agregar('cabecera-de-iniciativas', `|${repetir(' Iniciativa |', bytes)}\n|${repetir('---|', bytes / 10)}\n${repetir('| IDC | [009] x |\n', bytes / 10)}`);
  agregar('filas-de-30-columnas', CABECERA + repetir(`| IDC | [009] C | En curso |${' c |'.repeat(27)}\n`, bytes));
  agregar('cincuenta-mil-filas-validas', CABECERA + repetir('| IDC | [009] C | En curso | — | — | — | x |\n', bytes));
  agregar('quinientas-mil-lineas-minimas', `${CABECERA}${'|\n'.repeat(Math.floor(bytes / 2))}`);
  agregar('saltos-sueltos', CABECERA + repetir('| IDC | [009] C\r| En curso | — | — | — | x |\r', bytes));
  agregar('filas-reales-de-celdas-largas', CABECERA + repetir(`${filaConCelda('estado', `Arranque · fase A en construcción (${'texto inventado '.repeat(12)}) · 07-03 09:40`, { iniciativa: '[009] Cerebro inventado — con detalle' })}\n`, bytes));
  return lista;
}

/** Milisegundos de `parsearTablero(texto)`: el mejor de `veces` corridas (el ruido de la maquina solo sube el tiempo). */
export function milisegundos(texto, veces = 3) {
  let mejor = Infinity;
  for (let i = 0; i < veces; i += 1) {
    const t0 = performance.now();
    parsearTablero(texto, { ahoraMs: AHORA });
    mejor = Math.min(mejor, performance.now() - t0);
  }
  return mejor;
}
