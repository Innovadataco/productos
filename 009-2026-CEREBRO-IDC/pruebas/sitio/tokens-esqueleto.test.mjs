// @ts-check
/**
 * Síntoma 7 (último tramo) · en Control de operación el cuerpo del panel «Por rol» solo decía «Por rol: cargando» y, al llegar la lectura, aparecía
 * entero y EMPUJABA lo que hay debajo (layout shift), sobre todo en móvil. Candado: el cuerpo vive en UN contenedor (`#rr-cuerpo`) con alto mínimo
 * fijo en CSS (el del cuerpo ya pintado), igual cargando, calculando y con la lectura; solo «sin dato» lo suelta (`rr-vacio`), porque ahí no
 * va a llegar nada que ocupe ese lugar.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { iniciarTokens } from '../../sitio/app/tokens-app.mjs';
import { crearDocFalso } from './doc-falso.mjs';

const TEXTO = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const CSS = readFileSync(new URL('../../sitio/estilos/tokens.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const HTML = readFileSync(new URL('../../sitio/index.html', import.meta.url), 'utf8');
const CUERPO_ID = 'rr-cuerpo';
const EN_CUERPO = Object.freeze(['rr-rango', 'tk-ahora', 'rr-sindato', 'rr-tipos', 'rr-alerta', 'rr-aviso', 'rr-desglose', 'rr-grafica', 'rr-ejes', 'rr-roles', 'rr-clave', 'rr-ley-alerta', 'rr-otras']);
const FUERA_DEL_CUERPO = Object.freeze(['tk-titulo', 'tk-parcial', 'tk-fuente']);

/** @param {string} cuerpo */
const respuesta = (cuerpo) => async () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => cuerpo });
/** @param {(t: any) => any} cambio */
const conTokens = (cambio) => { const o = JSON.parse(TEXTO); o.tokens = cambio(o.tokens); return JSON.stringify(o); };

/** El bloque de declaraciones de la regla cuya lista de selectores incluye EXACTAMENTE `selector`. @param {string} selector */
function regla(selector) {
  for (const m of CSS.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    if (m[1].split(',').some((s) => s.trim() === selector)) return m[2];
  }
  return null;
}

/** El HTML del contenedor `#rr-cuerpo`, de su apertura al cierre que equilibra sus `div`. */
function contenedor() {
  const inicio = HTML.indexOf(`<div class="rr-cuerpo" id="${CUERPO_ID}">`);
  if (inicio < 0) return '';
  let nivel = 0;
  for (const m of HTML.slice(inicio).matchAll(/<(\/?)div\b/g)) {
    nivel += m[1] === '' ? 1 : -1;
    if (nivel === 0) return HTML.slice(inicio, inicio + (m.index ?? 0) + '</div>'.length);
  }
  return '';
}

/** @param {string} cuerpo @param {boolean} [esperar] */
async function montar(cuerpo, esperar = true) {
  const control = crearDocFalso();
  const tokens = iniciarTokens({ doc: control.doc, pedir: respuesta(cuerpo), unaVez: () => () => {} });
  const caja = /** @type {any} */ (control.elementos.get(CUERPO_ID));
  const antes = { existe: caja !== undefined, vacio: caja?.classList.contains('rr-vacio'), sindato: control.elementos.get('rr-sindato')?.textContent };
  if (esperar) await tokens.ciclo.espera();
  return { caja, antes, control };
}

test('el HTML tiene UN contenedor #rr-cuerpo con todo el cuerpo del panel «Por rol» y sin el título, la cifra parcial ni la fuente', () => {
  const html = contenedor();
  assert.notEqual(html, '', 'existe <div class="rr-cuerpo" id="rr-cuerpo"> y cierra');
  assert.equal(HTML.split(`id="${CUERPO_ID}"`).length, 2, 'un solo contenedor');
  for (const id of EN_CUERPO) assert.ok(html.includes(`id="${id}"`), `${id} está dentro del cuerpo`);
  for (const id of FUERA_DEL_CUERPO) assert.equal(html.includes(`id="${id}"`), false, `${id} queda fuera del cuerpo`);
});

test('el CSS fija el alto mínimo del cuerpo (en rem, no en proporción de nada) y «sin dato» lo suelta', () => {
  const cuerpo = regla('.rr-cuerpo');
  assert.ok(cuerpo !== null, 'existe la regla .rr-cuerpo');
  assert.match(cuerpo, /min-height:\s*\d+(\.\d+)?rem/, '.rr-cuerpo: alto mínimo fijo');
  assert.doesNotMatch(cuerpo, /(?:^|[;\s])height\s*:/, '.rr-cuerpo: solo alto MÍNIMO (si la lectura trae más filas, el cuerpo crece)');
  const vacio = regla('.rr-cuerpo.rr-vacio');
  assert.ok(vacio !== null, 'existe .rr-cuerpo.rr-vacio');
  assert.match(vacio, /min-height:\s*0\b/, 'sin dato no reserva sitio');
});

test('«cargando» ocupa el alto fijo: el contenedor existe, sin rr-vacio, con su texto «Por rol: cargando»', async () => {
  const { antes } = await montar(TEXTO, false);
  assert.equal(antes.existe, true, 'existe #rr-cuerpo en el documento');
  assert.equal(antes.sindato, 'Por rol: cargando');
  assert.equal(antes.vacio, false, 'cargando no suelta el alto');
});

test('al llegar la lectura el contenedor sigue siendo el mismo y conserva el alto fijo (sin rr-vacio)', async () => {
  const { caja, control } = await montar(TEXTO);
  assert.equal(caja.classList.contains('rr-vacio'), false);
  assert.ok(/** @type {any} */ (control.elementos.get('rr-grafica')).hijos.length > 0, 'la gráfica se pintó');
  assert.equal(control.elementos.get('rr-sindato')?.classList.contains('oculto'), true, 'el texto de cargando se esconde');
});

test('«calculando…» también reserva el alto (la lectura llega después); solo «sin dato» lo suelta', async () => {
  const calculando = await montar(conTokens(() => ({ fuente: 'claude-code-mac', calculando: true })));
  assert.equal(calculando.control.elementos.get('rr-sindato')?.textContent, 'Por rol: calculando…');
  assert.equal(calculando.caja.classList.contains('rr-vacio'), false);
  const nulo = await montar(conTokens(() => null));
  assert.equal(nulo.control.elementos.get('rr-sindato')?.textContent, 'Por rol: sin dato');
  assert.equal(nulo.caja.classList.contains('rr-vacio'), true);
});
