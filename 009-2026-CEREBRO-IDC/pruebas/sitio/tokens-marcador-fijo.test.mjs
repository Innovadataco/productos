// @ts-check
/**
 * Síntoma 7 · en Control de operación la cifra «Ahora» dice «cargando» (o «calculando…», «sin dato») en el mismo tipo grande que el número:
 * la palabra es más ancha que la columna, se parte en dos líneas y, al llegar la cifra, la página salta (layout shift).
 * Candado: el texto sin cifra lleva la clase `tk-sd` (tipo chico, una sola línea) y la caja de la cifra tiene una altura mínima de una línea de la
 * cifra final, así que cargando, sin dato y con dato ocupan el MISMO alto; y la clase se quita cuando llega el número.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { iniciarTokens } from '../../sitio/app/tokens-app.mjs';
import { crearDocFalso } from './doc-falso.mjs';

const TEXTO = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const CSS = readFileSync(new URL('../../sitio/estilos/tokens.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const HTML = readFileSync(new URL('../../sitio/index.html', import.meta.url), 'utf8');

/** @param {string} cuerpo */
const respuesta = (cuerpo) => async () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => cuerpo });
const sinReloj = () => () => {};
/** @param {(t: any) => any} cambio */
const conTokens = (cambio) => { const o = JSON.parse(TEXTO); o.tokens = cambio(o.tokens); return JSON.stringify(o); };

/** El bloque de declaraciones de la regla de `tokens.css` cuya lista de selectores incluye EXACTAMENTE `selector`. @param {string} selector */
function regla(selector) {
  for (const m of CSS.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    if (m[1].split(',').some((s) => s.trim() === selector)) return m[2];
  }
  return null;
}

/** @param {string} cuerpo @param {boolean} [esperar] */
async function montar(cuerpo, esperar = true) {
  const control = crearDocFalso();
  const tokens = iniciarTokens({ doc: control.doc, pedir: respuesta(cuerpo), unaVez: sinReloj() });
  const ahora = /** @type {any} */ (control.elementos.get('tk-ahora'));
  const antes = { texto: ahora.textContent, sd: ahora.classList.contains('tk-sd') };
  if (esperar) await tokens.ciclo.espera();
  return { ahora, antes };
}

test('«cargando» (antes de la primera lectura) es un marcador de tipo chico: lleva tk-sd', async () => {
  const { antes } = await montar(TEXTO, false);
  assert.equal(antes.texto, 'cargando');
  assert.equal(antes.sd, true);
});

test('con la cifra llegada, tk-sd se quita y el número queda en el tipo grande', async () => {
  const { ahora } = await montar(TEXTO);
  assert.equal(ahora.textContent, '284.000');
  assert.equal(ahora.classList.contains('tk-sd'), false);
});

test('«calculando…» y «sin dato» también son marcadores (tk-sd), nunca la cifra grande', async () => {
  const calculando = await montar(conTokens(() => ({ fuente: 'claude-code-mac', calculando: true })));
  assert.equal(calculando.ahora.textContent, 'calculando…');
  assert.equal(calculando.ahora.classList.contains('tk-sd'), true);
  const nulo = await montar(conTokens(() => null));
  assert.equal(nulo.ahora.textContent, 'sin dato');
  assert.equal(nulo.ahora.classList.contains('tk-sd'), true);
});

test('la caja de la cifra tiene un alto mínimo de UNA línea de la cifra, igual para el marcador y para el número', () => {
  const grande = regla('.tk-grande');
  const n = regla('.rr-n');
  assert.ok(grande !== null && n !== null, 'existen las reglas de la cifra');
  assert.match(grande, /min-height:\s*2\.1rem/, '.tk-grande: una línea de 2.1rem (font 2.1rem / 1)');
  assert.match(n, /min-height:\s*1\.595rem/, '.rr-n: una línea de 1.45rem × 1.1');
  for (const selector of ['.tk-grande.tk-sd']) {
    const r = regla(selector);
    assert.ok(r !== null, `existe ${selector}`);
    assert.match(r, /white-space:\s*nowrap/, `${selector}: una sola línea`);
    assert.doesNotMatch(r, /(?:^|[;\s])(?:height|line-height)\s*:/, `${selector}: no cambia el alto de la caja`);
    assert.match(r, /font:\s*400\s+\.8rem/, `${selector}: tipo chico`);
  }
});

test('la cifra «Ahora» del HTML nace con la caja fija: el elemento es .tk-grande y vive en un contenedor de ancho completo', () => {
  assert.match(HTML, /<p class="tk-grande" id="tk-ahora"><\/p>/);
  assert.match(regla('.rr-grande') ?? CSS, /grid-column:\s*1\s*\/\s*-1/);
});
