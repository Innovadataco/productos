// @ts-check
/**
 * (b) Movimiento reducido: con `prefers-reduced-motion: reduce` el CSS apaga todo movimiento y el JS pinta el valor final al instante.
 * Se prueba el texto de las hojas (no hay navegador aquí) y los números que cuentan con un entorno inyectado.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { contar, fijarTexto } from '../../sitio/app/numeros.mjs';
import { pintarCifras } from '../../sitio/app/home-pintar.mjs';
import { crearDocHome } from './home-doc.mjs';

const ESTILOS = fileURLToPath(new URL('../../sitio/estilos/', import.meta.url));
const HOJAS = readdirSync(ESTILOS).filter((f) => f.endsWith('.css')).sort();
const TOKENS_CSS = readFileSync(join(ESTILOS, 'tokens.css'), 'utf8');
const SIN_COMENTARIOS = (/** @type {string} */ t) => t.replace(/\/\*[\s\S]*?\*\//g, '');
/** Cuerpo del bloque `@media (prefers-reduced-motion: reduce)` (hasta la llave que lo cierra en columna 0). */
const bloqueReducido = (/** @type {string} */ css) => /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n\}/.exec(SIN_COMENTARIOS(css))?.[1] ?? '';

test('CSS (tokens.css): con movimiento reducido todo queda sin animación ni transición y las tarjetas se ven', () => {
  const bloque = bloqueReducido(TOKENS_CSS).replace(/\s+/g, ' ');
  assert.notEqual(bloque, '', 'falta @media (prefers-reduced-motion: reduce)');
  assert.match(bloque, /\*, \*::before, \*::after \{ animation: none !important; transition: none !important; \}/);
  assert.match(bloque, /\.hm-tarjeta, \.tk-panel \{ opacity: 1; transform: none; \}/);
});

test('CSS: toda hoja que anima o hace transiciones trae su bloque de movimiento reducido', () => {
  assert.ok(HOJAS.includes('tokens.css'));
  for (const hoja of HOJAS) {
    const css = SIN_COMENTARIOS(readFileSync(join(ESTILOS, hoja), 'utf8'));
    const mueve = /(?:^|[;{\s])(?:animation|transition)\s*:\s*(?!none)[^;}]+/m.test(css) || /@keyframes/.test(css);
    if (mueve) assert.match(bloqueReducido(css), /animation:\s*none|transition:\s*none/, hoja);
  }
});

/** Un entorno de prueba: `cuadros` guarda lo pendiente y `correr(ms)` avanza el reloj. */
function entornoFalso(/** @type {boolean} */ reducido) {
  let reloj = 0;
  /** @type {Array<(t: number) => void>} */ let pendientes = [];
  return {
    reducido: () => reducido,
    cuadro: (/** @type {(t: number) => void} */ fn) => { pendientes.push(fn); },
    ahora: () => reloj,
    pedidos: () => pendientes.length,
    correr(/** @type {number} */ ms) { reloj += ms; const lista = pendientes; pendientes = []; for (const fn of lista) fn(reloj); },
  };
}
const elemento = () => ({ textContent: '' });

test('contar con movimiento reducido: escribe el valor final al instante y no pide ni un cuadro de animación', () => {
  const e = entornoFalso(true);
  const el = elemento();
  const FIN = 413 * 1000 + 265;
  contar(el, FIN, (n) => `<${n}>`, e);
  assert.equal(el.textContent, `<${FIN}>`);
  assert.equal(e.pedidos(), 0);
});

test('contar sin movimiento reducido: sube hacia el valor por cuadros, termina exacto y no reinicia si el destino es el mismo', () => {
  const e = entornoFalso(false);
  const el = elemento();
  contar(el, 100, String, e);
  assert.equal(e.pedidos(), 1);
  e.correr(0);
  e.correr(300);
  const medio = Number(el.textContent);
  assert.ok(medio > 0 && medio < 100, `a mitad de camino: ${medio}`);
  contar(el, 100, String, e);
  assert.equal(e.pedidos(), 1, 'mismo destino: no se pide otra animación');
  e.correr(1000);
  assert.equal(el.textContent, '100');
  assert.equal(e.pedidos(), 0);
});

test('contar: un destino nuevo parte de lo que ya se ve y cancela el anterior; un texto fijo lo detiene y el número vuelve a contar desde 0', () => {
  const e = entornoFalso(false);
  const el = elemento();
  contar(el, 100, String, e); e.correr(0); e.correr(1000);
  contar(el, 200, String, e); e.correr(0); e.correr(300);
  const camino = Number(el.textContent);
  assert.ok(camino > 100 && camino < 200, `parte de 100: ${camino}`);
  fijarTexto(el, 'sin dato');
  e.correr(1000);
  assert.equal(el.textContent, 'sin dato', 'la animación cancelada no pisa el texto');
  contar(el, 50, String, e); e.correr(0); e.correr(300);
  assert.ok(Number(el.textContent) < 50);
  e.correr(1000);
  assert.equal(el.textContent, '50');
});

/** Pone `matchMedia` y `requestAnimationFrame` de mentira en globalThis mientras corre `fn`. @param {boolean} reducido @param {(cuadros: Function[]) => void} fn */
function conNavegador(reducido, fn) {
  const g = /** @type {any} */ (globalThis);
  const previos = { m: g.matchMedia, r: g.requestAnimationFrame };
  /** @type {Function[]} */ const cuadros = [];
  g.matchMedia = (/** @type {string} */ q) => ({ matches: reducido && q === '(prefers-reduced-motion: reduce)' });
  g.requestAnimationFrame = (/** @type {Function} */ f) => { cuadros.push(f); return cuadros.length; };
  try { fn(cuadros); } finally { g.matchMedia = previos.m; g.requestAnimationFrame = previos.r; }
}

test('Inicio con prefers-reduced-motion: las cifras salen con su valor final en el mismo cuadro, sin animar', () => {
  conNavegador(true, (cuadros) => {
    const { doc, el } = crearDocHome();
    pintarCifras(doc, { decide: 3, trabajando: 5 });
    assert.equal(el('home-c-decide').textContent, '3');
    assert.equal(el('home-c-trabajando').textContent, '5');
    assert.equal(cuadros.length, 0, 'sin cuadros de animación');
  });
});

test('Inicio sin movimiento reducido: la misma cifra cuenta por cuadros (la animación existe) y llega al valor final', () => {
  conNavegador(false, (cuadros) => {
    const { doc, el } = crearDocHome();
    pintarCifras(doc, { decide: 3, trabajando: 5 });
    assert.ok(cuadros.length > 0, 'pidió cuadros');
    assert.notEqual(el('home-c-trabajando').textContent, '5', 'aún no llega');
    for (let i = 0; i < 200 && cuadros.length > 0; i += 1) { const f = /** @type {Function} */ (cuadros.shift()); f(Date.now() + 10 ** 5); }
    assert.equal(el('home-c-trabajando').textContent, '5');
    assert.equal(el('home-c-decide').textContent, '3');
  });
});
