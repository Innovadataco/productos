// @ts-check
/**
 * Candados de CSS de los defectos del rediseño hallados en el e2e (D1, D2 y D3): la curva de «Ahora» no pierde su ancho y la cabecera
 * de la tarjeta de tokens de Inicio envuelve en vez de desbordar. El efecto real (px medidos) lo prueba `e2e/rediseno.e2e.mjs`
 * y `e2e/barra-nav.e2e.mjs`; esto fija la causa para que no vuelva sin que un e2e tenga que correr.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const hoja = (/** @type {string} */ n) => readFileSync(new URL(`../../sitio/estilos/${n}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const TOKENS = hoja('tokens.css');
const HOME = hoja('home.css');
/** Cuerpo de la regla cuyo selector es exactamente `selector`, o '' si no está. */
const regla = (/** @type {string} */ css, /** @type {string} */ selector) => {
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (m[1].trim() === selector) return m[2];
  return '';
};

test('D1 · .tk-ahora: sin columna «auto» (toma el ancho de la cifra y la unidad); las columnas se apilan cuando falta ancho', () => {
  const r = regla(TOKENS, '.tk-ahora');
  assert.notEqual(r, '', 'existe la regla .tk-ahora');
  const columnas = /grid-template-columns:\s*([^;]+);/.exec(r)?.[1] ?? '';
  assert.equal(/(^|\s)auto(\s|$)/.test(columnas), false, `no usa una columna auto: ${columnas}`);
  assert.match(columnas, /repeat\(auto-fit,\s*minmax\(min\(100%,\s*[\d.]+rem\),\s*1fr\)\)/, 'cada columna tiene un mínimo y, si no cabe, se apila');
});

test('D1 · la curva .tk-chispa ocupa todo el ancho de su pista y no se encoge', () => {
  const r = regla(TOKENS, '.tk-chispa');
  assert.match(r, /width:\s*100%/);
  assert.match(r, /min-width:\s*0/);
});

test('D2/D3 · la cabecera de tarjeta de Inicio envuelve (flex-wrap) y su etiqueta puede partirse sin desbordar', () => {
  assert.match(regla(HOME, '.hm-tarjeta-cab'), /flex-wrap:\s*wrap/);
  const etiqueta = regla(HOME, '.hm-etiqueta');
  assert.match(etiqueta, /min-width:\s*0/);
  assert.match(etiqueta, /overflow-wrap:\s*anywhere/);
});

test('D3 · en pantallas angostas la etiqueta de la tarjeta de tokens ocupa su línea y «Ver detalle →» baja a la suya', () => {
  const bloque = /@media \(max-width: 639px\) \{([\s\S]*?\})\s*\}/.exec(HOME)?.[1] ?? '';
  assert.match(bloque, /\.hm-tokens \.hm-etiqueta\s*\{[^}]*flex-basis:\s*100%/);
});
