// @ts-check
/**
 * Estructura de Control de operación con el panel «Por rol»: el panel al centro, «Flujo · mensajes» plegado, el mapa EXACTO al de producción
 * (hashes del origen del 23-12), la CSP (nada de estilos en línea ni innerHTML en el código nuevo) y el movimiento reducido en el CSS.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { ROLES_TOKENS } from '../../sitio/esquema/monitor-esquema.mjs';
import { IDS_ROL, ROLES } from '../../sitio/app/tokens-roles.mjs';
import { CLASES_ROL, CLASES_PASO } from '../../sitio/app/tokens-clases.mjs';

const RUTA = (/** @type {string} */ r) => new URL(`../../sitio/${r}`, import.meta.url);
const HTML = readFileSync(RUTA('index.html'), 'utf8');
const PAGINA = readFileSync(RUTA('estilos/pagina.css'), 'utf8');
const TOKENS = readFileSync(RUTA('estilos/tokens.css'), 'utf8');
const md5 = (/** @type {string} */ t) => createHash('md5').update(t).digest('hex');
const SIN_COMENTARIOS = (/** @type {string} */ t) => t.replace(/\/\*[\s\S]*?\*\//g, '');

/**
 * md5 de cada `grafo-*.mjs` en origin/main tras #1175 (28-12): el mapa no cambia, SALVO `grafo-cajas.mjs` y `grafo-modelo.mjs` (monitor-5):
 * la caja de Auditoría y Parte diario sale de `programadas` de monitor.json (cajaTarea y el paso de `programadas` por armarGrafo).
 * grafo-cajas.mjs c70983493f69344a232792ece2a6fe4c -> b22371b7211f14c32e89211c5c35c730; grafo-modelo.mjs 8aafd40d263b507a202c292223a59393 -> 1a8b3e71648acca11bcdcadb7284a027.
 * Esos dos hashes cambian SIN el VB de Fábrica: requieren su visto bueno antes del merge (si no lo da, se revierte el cambio, no el candado).
 */
const MAPA_MJS = Object.freeze({
  'grafo-animar.mjs': '7ad39e7cc4d4e6cdd73d262143951ada', 'grafo-bandeja.mjs': '59545a905ad137af51278e23f4ba4257', 'grafo-cajas.mjs': 'b22371b7211f14c32e89211c5c35c730',
  'grafo-decide.mjs': '663cbb07e6b4d867945ef7661c4ab9ef', 'grafo-dibujo.mjs': '04032179ce186bb8287a063840b91ebe', 'grafo-eventos.mjs': '2008ad5dfd8ac97a850d4a2622dc8387',
  'grafo-fecha.mjs': '45bcc452daf7f8e8a9d9b5a855092771', 'grafo-modelo.mjs': '1a8b3e71648acca11bcdcadb7284a027', 'grafo-panel.mjs': '11f0080295d8afab7396c3a264c21e88',
  'grafo-pintar.mjs': '7850e4a05d2d8b042e675d95ca08ded1', 'grafo-rutas.mjs': '1885dbf4bdd567df71a40d4608ff08bd', 'grafo-tabla.mjs': 'b96aa3ee63e4c1a040c4e376e8bf7910',
  'grafo-texto.mjs': 'bb82d1b02571c1f22c13f6bd0f0e596e',
});
const MAPA_HTML = '30b7e101e8f0db8c2871f40b1aef3c2b';
const MAPA_CSS = '8688004bc9e72b5376dace391a83ea49';

test('el mapa queda EXACTO: los 13 archivos grafo-*.mjs, su bloque de HTML y sus reglas de CSS tienen el hash de producción', () => {
  const archivos = readdirSync(RUTA('app/')).filter((f) => /^grafo-.*\.mjs$/.test(f)).sort();
  assert.deepEqual(archivos, Object.keys(MAPA_MJS).sort(), 'ni un archivo del mapa de más o de menos');
  for (const [f, hash] of Object.entries(MAPA_MJS)) assert.equal(md5(readFileSync(RUTA(`app/${f}`), 'utf8')), hash, f);
  assert.equal(md5(/<section class="mapa"[\s\S]*?<\/section>/.exec(HTML)?.[0] ?? ''), MAPA_HTML, 'HTML del mapa');
  const reglas = PAGINA.split('\n').filter((l) => /^\s*\.grafo|^\.estado-vieja \.grafo|^@keyframes pulso|^\s*\.mapa/.test(l));
  assert.equal(md5(reglas.join('\n')), MAPA_CSS, 'CSS del mapa (.grafo*, @keyframes pulso, .mapa)');
});

test('orden de la página: mapa, panel de tokens al centro y la columna lateral con Flujo, Mensajes y Bandeja', () => {
  const pos = (/** @type {string} */ f) => HTML.indexOf(f);
  const orden = ['id="mapa"', 'id="tokens"', 'id="lateral"', 'id="flujo"', 'id="mensajes"', 'id="bandeja"'].map(pos);
  assert.equal(orden.every((p) => p > 0), true);
  assert.deepEqual(orden, [...orden].sort((a, b) => a - b));
  const lateral = /<div class="lateral" id="lateral"[\s\S]*?\n<\/div>\n<\/main>/.exec(HTML)?.[0] ?? '';
  assert.equal(lateral.includes('id="tokens"'), false, 'el panel de tokens ya no está en la columna lateral');
  assert.equal(HTML.includes('FLUJO · MENSAJES</h2>'), false, 'el título del flujo es el botón del plegable');
});

test('«Flujo · mensajes» abre PLEGADO, como los otros dos, con su botón, su cuerpo y su conteo; la consola sigue dentro', () => {
  const flujo = /<section class="panel lista plegable" id="flujo"[\s\S]*?<\/section>\n<\/div><\/div>\n<\/section>/.exec(HTML)?.[0] ?? '';
  assert.notEqual(flujo, '');
  assert.equal(/class="[^"]*\babierto\b/.test(flujo), false, 'sin la clase abierto');
  assert.match(flujo, /<button type="button" class="pl-boton" id="flujo-boton" aria-expanded="false" aria-controls="flujo-cuerpo">/);
  assert.match(flujo, /id="flujo-conteo"/);
  assert.match(flujo, /id="flujo-alerta"/);
  assert.match(flujo, /<div class="pl-cuerpo" id="flujo-cuerpo">/);
  for (const id of ['consola', 'filas', 'consola-vacia', 'ver-mas']) assert.ok(flujo.includes(`id="${id}"`), id);
  for (const s of ['mensajes', 'bandeja']) assert.match(HTML, new RegExp(`id="${s}-boton"[^>]*aria-expanded="false"`));
});

test('panel por rol: selector de rango y de modo son radiogroup con un solo botón elegido y enfocable; la gráfica es un grupo con foco y el desglose se anuncia', () => {
  const rango = /<div class="rr-rango"[\s\S]*?<\/div>/.exec(HTML)?.[0] ?? '';
  assert.match(rango, /role="radiogroup" aria-label="Rango"/);
  const radios = [...rango.matchAll(/<button type="button" role="radio" aria-checked="(true|false)" tabindex="(-?\d)" id="rr-r-(\w+)"/g)];
  assert.deepEqual(radios.map((r) => r[3]), ['hoy', 'd7', 'mes', 'm1', 'm2']);
  assert.deepEqual(radios.filter((r) => r[1] === 'true').map((r) => [r[3], r[2]]), [['d7', '0']]);
  assert.equal(radios.filter((r) => r[2] === '-1').length, 4);
  assert.match(HTML, /<span class="rr-modo" role="radiogroup" aria-label="Qué contar">/);
  assert.match(HTML, /id="rr-m-todo" data-rrm="todo">Todo<\/button><button[^>]*id="rr-m-sin"[^>]*>Sin lectura de caché<\/button>/);
  assert.match(HTML, /<div class="rr-grafica" id="rr-grafica" role="group" tabindex="0" aria-label="[^"]+">/);
  assert.match(HTML, /<div class="rr-desglose" id="rr-desglose" aria-live="polite">/);
  // La franja cambia de texto con el rango y el modo: sin rol «alert» (se reanunciaría en cada cambio). La alerta nueva la anuncia
  // la marca de la cabecera de Flujo (`role="status"`), que solo sale cuando llega una alerta que no se había visto.
  assert.match(HTML, /<p class="rr-franja oculto" id="rr-alerta">/);
  assert.doesNotMatch(HTML, /id="rr-alerta"[^>]*role=/);
  assert.match(HTML, /id="flujo-alerta" role="status"/);
  assert.match(HTML, /<ul class="rr-ahora" id="rr-ahora" aria-label="Ahora por rol">/);
  assert.match(HTML, /<ul class="rr-roles" id="rr-roles" aria-label="Tokens por rol">/);
});

test('leyenda: «No cuenta las sesiones en la nube ni claude.ai», y nada de dinero ni de límite del plan en el panel', () => {
  const panel = /<section class="panel tk-panel" id="tokens"[\s\S]*?<\/section>/.exec(HTML)?.[0] ?? '';
  assert.match(panel, /<b>No cuenta las sesiones en la nube ni claude\.ai\.<\/b>/);
  assert.match(panel, /no es el cupo del plan/);
  const texto = panel.replace(/<[^>]*>/g, ' ');
  assert.equal(/\$|USD|COP|precio|costo|tarifa|dólar|pesos|ventana de 5|semanal/i.test(texto), false, 'sin dinero ni límite del plan');
});

test('CSP: el HTML no lleva `style=` ni <style> ni manejadores en línea, y el código nuevo no usa estilos, innerHTML ni insertAdjacentHTML', () => {
  assert.equal(/\sstyle\s*=|<style|\son[a-z]+\s*=/i.test(HTML), false);
  const nuevos = readdirSync(RUTA('app/')).filter((f) => /^tokens-(rol|paso|roles)/.test(f));
  assert.ok(nuevos.length >= 8, 'los archivos nuevos del panel');
  for (const f of nuevos) {
    const codigo = SIN_COMENTARIOS(readFileSync(RUTA(`app/${f}`), 'utf8'));
    assert.equal(/\.style\b|setAttribute\(\s*['"]style|innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function|cssText|setProperty/.test(codigo), false, f);
  }
});

test('colores y tamaños: cada rol y cada paso `pc-N` tienen su clase en el CSS (nada se pinta por estilo en línea)', () => {
  const css = SIN_COMENTARIOS(TOKENS);
  for (const clase of CLASES_PASO) assert.match(css, new RegExp(`\\.${clase} \\{ --pc: ${clase.slice(3)}%; \\}`), clase);
  for (const r of ROLES) assert.match(css, new RegExp(`\\.${r.clase} \\{ --rol: #[0-9a-f]{6}; \\}`), r.id);
  for (let i = 0; i < 5; i += 1) assert.match(css, new RegExp(`\\.rr-pos-${i} \\{`));
  assert.equal(CLASES_ROL.includes('rol-otras'), true);
});

test('los roles de la tabla de la página son los de la lista cerrada del contrato, con nombre visible propio y sin la palabra «sesion»', () => {
  assert.deepEqual([...IDS_ROL].sort(), [...ROLES_TOKENS].sort());
  assert.deepEqual(ROLES.map((r) => r.nombre), ['Líder de Fábrica', 'CEO IDC', 'Fábrica PI', 'Fábrica Inv', 'Fábrica Cerebro', 'Desarrollo PI', 'Desarrollo Inv', 'Desarrollo Cerebro', 'Otras']);
  assert.equal(ROLES.some((r) => /sesion/i.test(r.nombre)), false);
});

test('movimiento reducido: todo el movimiento nuevo (pulsos, crecer, deslizar, transiciones) queda apagado por el bloque de tokens.css', () => {
  const css = SIN_COMENTARIOS(TOKENS);
  const reducido = /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n\}/.exec(css)?.[1].replace(/\s+/g, ' ') ?? '';
  assert.match(reducido, /\*, \*::before, \*::after \{ animation: none !important; transition: none !important; \}/);
  const antes = css.replace(/@media \(prefers-reduced-motion: reduce\)[\s\S]*$/, '');
  const claves = [...antes.matchAll(/@keyframes (rr-[\w-]+)/g)].map((m) => m[1]);
  assert.deepEqual(claves.sort(), ['rr-crecer', 'rr-parpadeo', 'rr-pulso']);
  for (const k of claves) assert.ok(new RegExp(`animation:[^;}]*${k}`).test(antes), `${k} se usa`);
  assert.equal(/animation:[^;}]*!important|transition:[^;}]*!important/.test(antes), false, 'ninguna regla del panel fuerza movimiento');
});

test('landscape: el panel de tokens ocupa la columna central de la rejilla y el mapa conserva la suya', () => {
  const bloque = /@media \(orientation: landscape\) and \(min-width: 1024px\) and \(min-height: 600px\)\s*\{([\s\S]*?)\n\}/.exec(PAGINA)?.[1] ?? '';
  assert.match(bloque, /\.tk-panel \{ grid-column: 2; grid-row: 2 \/ 4; min-height: 0; margin: 0; overflow-y: auto; \}/);
  assert.match(bloque, /\.mapa \{ grid-column: 1; grid-row: 2 \/ 4;/);
  assert.match(bloque, /\.lateral \{ grid-column: 3; grid-row: 2 \/ 4;/);
});
