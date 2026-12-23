// @ts-check
/** Candados del Mapa vivo: HTML y CSP, accesibilidad estática, todo texto por textContent, tamaños, contraste y movimiento reducido. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { buscarSumideros } from './candado.mjs';
import { CLASES_MV } from '../../sitio/app/monitor-dom.mjs';

const SITIO = fileURLToPath(new URL('../../sitio/', import.meta.url));
const HTML = readFileSync(join(SITIO, 'monitor.html'), 'utf8');
const INDEX = readFileSync(join(SITIO, 'index.html'), 'utf8');
const CSS = readFileSync(join(SITIO, 'estilos/monitor.css'), 'utf8');
const PAGINA_CSS = readFileSync(join(SITIO, 'estilos/pagina.css'), 'utf8');
const MODULOS = readdirSync(join(SITIO, 'app')).filter((f) => f.startsWith('monitor-')).sort();
const PISO_PX = 8.5;
const PX_POR_REM = 16;
const CONTRASTE_MINIMO = 4.5;
const LIMITE_FUNCION = 50;
const LIMITE_ARCHIVO = 800;

test('monitor.html: CSP exacta de la página actual, sus dos scripts de módulo (la página y la barra), tres hojas (la última, la de la barra) y nada que cargue algo ajeno', () => {
  const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(HTML)?.[1];
  assert.equal(csp, /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(INDEX)?.[1]);
  assert.equal((HTML.match(/<script\b/g) ?? []).length, 2);
  assert.match(HTML, /<script type="module" src="app\/monitor-principal\.mjs"><\/script>\n<script type="module" src="app\/barra-nav\.mjs"><\/script>/);
  assert.deepEqual([...HTML.matchAll(/<link\b[^>]*href="([^"]+)"/g)].map((m) => m[1]), ['estilos/pagina.css', 'estilos/monitor.css', 'estilos/barra-nav.css']);
  assert.deepEqual(buscarSumideros('monitor.html', HTML), []);
  assert.match(HTML, /<html lang="es">/);
  assert.match(HTML, /<title>Cerebro IDC · Mapa vivo<\/title>/);
  assert.match(HTML, /<meta name="robots" content="noindex">/);
});

test('monitor.html: ids únicos, un solo h1, header/main/footer, ☰ es un botón real con nombre y estado, panel con nombre y botón Cerrar', () => {
  const ids = [...HTML.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal((HTML.match(/<h1\b/g) ?? []).length, 1);
  assert.ok(HTML.indexOf('</header>') < HTML.indexOf('<main'));
  assert.ok(HTML.indexOf('</main>') < HTML.indexOf('<footer'));
  assert.match(HTML, /<button type="button" class="mv-menu" id="mv-menu" aria-controls="mv-lateral" aria-expanded="false" aria-label="Abrir el panel lateral">☰<\/button>/);
  assert.match(HTML, /<aside class="mv-lateral" id="mv-lateral" aria-labelledby="mv-lateral-t">/);
  assert.match(HTML, /<h2 id="mv-lateral-t" tabindex="-1">/);
  assert.match(HTML, /<button type="button" class="mv-cerrar" id="mv-cerrar" aria-label="Cerrar el panel">Cerrar<\/button>/);
  assert.match(HTML, /<button type="button" class="mv-pausa" id="mv-pausa">Pausar<\/button>/);
  assert.match(HTML, /<label for="mv-filtro">/);
});

test('monitor.html: contadores y franja del CEO como listas de descripción (dl con dt/dd), región de estado y UNA región viva moderada', () => {
  const estaticos = [...HTML.matchAll(/<dl\b[^>]*>([\s\S]*?)<\/dl>/g)].filter((dl) => dl[1] !== '');
  assert.equal(estaticos.length, 2, 'contadores y franja del CEO; el detalle del panel lo arma el código con dt/dd');
  assert.match(HTML, /<dl class="mv-detalle" id="mv-detalle"><\/dl>/);
  for (const dl of estaticos) {
    assert.ok(/<dt>/.test(dl[1]) && /<dd/.test(dl[1]), dl[0].slice(0, 60));
    assert.equal((dl[1].match(/<dt>/g) ?? []).length, (dl[1].match(/<dd\b/g) ?? []).length);
  }
  assert.equal((HTML.match(/aria-live="/g) ?? []).length, 1);
  assert.match(HTML, /<div class="sr" id="mv-vivo" aria-live="polite"><\/div>/);
  assert.equal((HTML.match(/role="status"/g) ?? []).length, 1);
  assert.match(HTML, /<noscript>[^<]*<p class="aviso-js">Esta página necesita JavaScript para leer el monitor\.<\/p><\/noscript>/);
  assert.ok(HTML.indexOf('id="mv-vivo"') > HTML.indexOf('</div>\n<div class="sr"') - 1, 'la región viva queda fuera de #mv-fondo (que es inert con el panel abierto)');
  assert.ok(HTML.indexOf('id="mv-vivo"') > HTML.indexOf('id="mv-pie"'));
});

test('index.html: un enlace discreto «Mapa vivo» en el pie lleva a monitor.html; el resto de la pantalla actual no cambia', () => {
  assert.match(INDEX, /<footer class="pie">\n<p id="pie-1"><\/p>\n<p><a href="monitor\.html">Mapa vivo<\/a><\/p>\n<\/footer>/);
  assert.match(HTML, /<a class="mv-volver" href="index\.html">Control de operación<\/a>/);
  assert.match(INDEX, /<h1 class="valor" id="titulo-pagina" tabindex="-1">CONTROL DE OPERACIÓN<\/h1>/);
  assert.match(PAGINA_CSS, /\.pie a \{ color: #8b99ad; \}/);
});

test('los módulos del Mapa vivo no tienen ningún sumidero (innerHTML, estilos desde código, eval, red ajena...) y la lista es la esperada', () => {
  assert.deepEqual(MODULOS, ['monitor-app.mjs', 'monitor-bandas.mjs', 'monitor-ciclo.mjs', 'monitor-dom.mjs', 'monitor-lateral.mjs', 'monitor-modelo.mjs', 'monitor-panel.mjs', 'monitor-pintar.mjs', 'monitor-principal.mjs']);
  for (const m of MODULOS) assert.deepEqual(buscarSumideros(`app/${m}`, readFileSync(join(SITIO, 'app', m), 'utf8')), [], m);
});

test('candado por mutación: un innerHTML, un .style o un insertAdjacentHTML agregado a un módulo del Mapa vivo salta', () => {
  const limpio = readFileSync(join(SITIO, 'app/monitor-pintar.mjs'), 'utf8');
  for (const sumidero of ['el.innerHTML = x;', 'el.style.left = x;', "el.insertAdjacentHTML('beforeend', x);", "el.setAttribute('style', x);", "fetch('https://ajeno.example/x');"]) {
    assert.notDeepEqual(buscarSumideros('app/monitor-pintar.mjs', `${limpio}\n${sumidero}\n`), [], sumidero);
  }
});

test('todo texto sale de textContent: los módulos solo escriben texto con textContent y crean elementos con createElement', () => {
  for (const m of MODULOS) {
    const fuente = readFileSync(join(SITIO, 'app', m), 'utf8');
    assert.equal(/\.(?:innerText|nodeValue|data)\s*=[^=]/.test(fuente), false, `${m}: asigna texto por otra vía`);
    assert.equal(/createTextNode|append\(\s*['"`]/.test(fuente), false, m);
  }
  assert.match(readFileSync(join(SITIO, 'app/monitor-dom.mjs'), 'utf8'), /el\.textContent = contenido/);
});

/** Quita comentarios y textos entre comillas para buscar números. @param {string} f */
const sinTextos = (f) => f.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s;{}(,])\/\/.*$/gm, '$1').replace(/(['"`])(?:\\.|(?!\1).)*\1/g, "''");

test('sin literales de 4 o más cifras en el JS del Mapa vivo (factores y constantes salen de nombres), funciones de menos de 50 líneas y archivos de menos de 800', () => {
  for (const m of MODULOS) {
    const fuente = readFileSync(join(SITIO, 'app', m), 'utf8');
    assert.equal(/\b\d{4,}\b|\b\d{1,3}(?:_\d{3})+\b/.test(sinTextos(fuente)), false, `${m}: literal de 4+ cifras`);
    const lineas = fuente.split('\n');
    assert.ok(lineas.length < LIMITE_ARCHIVO, `${m}: ${lineas.length} líneas`);
    let inicio = -1;
    lineas.forEach((l, i) => {
      if (/^(?:export )?(?:async )?function\b/.test(l)) inicio = i;
      if (l === '}' && inicio >= 0) { assert.ok(i - inicio + 1 < LIMITE_FUNCION, `${m}: función de ${i - inicio + 1} líneas en la ${inicio + 1}`); inicio = -1; }
    });
  }
});

test('CSS: ningún texto por debajo de 8,5 px (todo font-size en rem o px)', () => {
  const tamanos = [...CSS.matchAll(/font(?:-size)?:\s*(?:[0-9]{3}\s+|italic\s+)?([\d.]+)(rem|px)/g)].map((m) => Number(m[1]) * (m[2] === 'rem' ? PX_POR_REM : 1));
  assert.ok(tamanos.length > 20, `${tamanos.length} tamaños`);
  assert.ok(Math.min(...tamanos) >= PISO_PX, `piso ${Math.min(...tamanos)}`);
});

/** @param {string} hex @returns {number} luminancia relativa */
function luminancia(hex) {
  const largo = hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join('')}` : hex;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(largo.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** @param {string} a @param {string} b */
const contraste = (a, b) => { const [x, y] = [luminancia(a), luminancia(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('contraste: cada color de texto contra el fondo donde se usa es de 4,5:1 o más', () => {
  const pares = [
    ['#d7e0ea', '#0b1018'], ['#8b99ad', '#0b1018'], ['#7a889d', '#0b1018'], ['#7a889d', '#05070b'], ['#8b99ad', '#151b25'], ['#8b99ad', '#090d13'],
    ['#22d3ee', '#0b1018'], ['#f59e0b', '#0b1018'], ['#a78bfa', '#0b1018'], ['#22c55e', '#0b1018'], ['#fca5a5', '#05070b'], ['#6b7a8f', '#05070b'],
    ['#fff', '#0e2a30'], ['#e8eef0', '#0e1722'], ['#8b99ad', '#0e1722'], ['#c3d0d4', '#0b1018'], ['#d7e0ea', '#0f171b'], ['#22d3ee', '#0f171b'], ['#ef4444', '#0f171b'], ['#22c55e', '#0f171b'],
  ];
  for (const [t, f] of pares) assert.ok(contraste(t, f) >= CONTRASTE_MINIMO, `${t} sobre ${f}: ${contraste(t, f).toFixed(2)}`);
  for (const [t] of pares) assert.ok(CSS.toLowerCase().includes(t) || PAGINA_CSS.toLowerCase().includes(t), `${t} está en la hoja`);
});

test('CSS: movimiento reducido y pausa del navegador apagan transiciones y animaciones; el panel sale con transform; foco visible heredado', () => {
  assert.match(CSS, /@media \(prefers-reduced-motion: reduce\) \{\s*\.mv-pagina \*, \.mv-lateral \{ transition: none !important; animation: none !important; \}/);
  assert.match(CSS, /\.mv-pausada \.mv-pagina \*, \.mv-pausada \.mv-lateral \{ transition: none !important; animation: none !important; \}/);
  assert.match(CSS, /\.mv-lateral \{[^}]*visibility: hidden;/);
  assert.match(CSS, /\.mv-pil \{[^}]*transition: left \.6s ease;/);
  assert.match(CSS, /\.mv-pila \{[^}]*transition: left \.6s ease, top \.6s ease;/);
  assert.match(CSS, /\.mv-lienzo \{[^}]*transition: height \.5s ease;/);
  assert.match(PAGINA_CSS, /:focus-visible\s*\{\s*outline:\s*2px solid #22d3ee/);
  for (const prohibido of ['@font-face', 'url(', '@import', 'http']) assert.equal(CSS.includes(prohibido), false, prohibido);
});

test('CSS: cada clase que el código puede poner tiene regla en alguna de las hojas (ninguna clase huérfana ni con error de nombre)', () => {
  const todas = `${CSS}\n${PAGINA_CSS}`;
  const sinRegla = [...CLASES_MV].filter((c) => !new RegExp(`\\.${c}(?![\\w-])`).test(todas));
  assert.deepEqual(sinRegla, []);
});

test('CSS: horizontal (1024 × 600 o más) a página completa sin desplazamiento y vertical en columna; la pantalla actual no se toca', () => {
  assert.match(CSS, /@media \(orientation: landscape\) and \(min-width: 1024px\) and \(min-height: 600px\) \{[\s\S]*\.mv-pagina \{ max-width: none; height: calc\(100vh - var\(--barra-h, 0px\)\); height: calc\(100dvh - var\(--barra-h, 0px\) - env\(safe-area-inset-top, 0px\) - env\(safe-area-inset-bottom, 0px\)\); min-height: 0; overflow: hidden; \}/);
  assert.match(CSS, /\.mv-pagina \{ max-width: 760px;/);
  assert.equal(/(^|\n)(?:body|main|html)\b/.test(CSS), false, 'la hoja no redefine etiquetas globales');
});

test('botón de pausa con un solo patrón (texto variable, sin aria-pressed) y el grupo de contadores con role="group"', () => {
  assert.equal(/aria-pressed/.test(HTML), false);
  assert.match(HTML, /<dl class="mv-contadores" role="group" aria-label="Contadores">/);
  for (const m of MODULOS) assert.equal(/aria-pressed/.test(readFileSync(join(SITIO, 'app', m), 'utf8')), false, m);
});

test('CSS: el destello no cambia el color del texto ni del fondo (solo un aro), y .mv-sd usa #8b99ad', () => {
  const flash = /@keyframes mv-flash \{([\s\S]*?)\n/.exec(CSS)?.[1] ?? '';
  assert.ok(flash.includes('box-shadow'));
  assert.equal(/color|background/.test(flash), false, flash);
  assert.match(CSS, /\.mv-sd \{[^}]*color: #8b99ad; background: #151b25;/);
});

test('un solo lugar para MAX_FILAS y CLASE_ESTADO (monitor-dom), y DESTELLO_MS legible (6 * 200)', () => {
  for (const nombre of ['MAX_FILAS', 'CLASE_ESTADO']) {
    const donde = MODULOS.filter((m) => new RegExp(`\\bconst ${nombre}\\b`).test(readFileSync(join(SITIO, 'app', m), 'utf8')));
    assert.deepEqual(donde, ['monitor-dom.mjs'], nombre);
  }
  assert.match(readFileSync(join(SITIO, 'app/monitor-pintar.mjs'), 'utf8'), /export const DESTELLO_MS = 6 \* 200;/);
  assert.match(CSS, /animation: mv-flash 1\.2s ease-out/);
});

test('el ciclo no deja pasar un fetch sin plazo ni lee el cuerpo sin mirar el tamaño; el movimiento reducido no pausa los datos', () => {
  const ciclo = readFileSync(join(SITIO, 'app/monitor-ciclo.mjs'), 'utf8');
  assert.match(ciclo, /AbortController/);
  assert.match(ciclo, /signal/);
  assert.match(ciclo, /content-length/);
  assert.equal(/reducido/.test(ciclo.replace(/\/\*[\s\S]*?\*\//g, '')), false);
  assert.equal(/matchMedia/.test(readFileSync(join(SITIO, 'app/monitor-principal.mjs'), 'utf8')), false);
});

test('rotulo del contador de decisiones: «DECIDE DIRECCIÓN», sin el nombre del dueño en ningun texto de monitor.html', () => {
  assert.match(HTML, /<dt>DECIDE DIRECCIÓN<\/dt><dd id="mv-c-decide">/);
  assert.equal(new RegExp(['Je', 'lk'].join(''), 'i').test(HTML), false);
});

test('M2 · monitor.html e index.html: «Saltar al contenido» es lo primero de body y apunta a <main id="principal" tabindex="-1"> (y el salto propio de index.html sigue)', () => {
  for (const html of [HTML, INDEX]) {
    assert.match(html, /<body[^>]*>\n<a class="saltar" href="#principal">Saltar al contenido<\/a>\n<noscript>/);
    assert.equal((html.match(/id="principal"/g) ?? []).length, 1);
    assert.equal((html.match(/<main\b/g) ?? []).length, 1);
  }
  assert.match(HTML, /<main class="mv-main" id="principal" tabindex="-1">/);
  assert.match(INDEX, /<main id="principal" tabindex="-1">/);
  assert.match(INDEX, /<a class="saltar" href="#flujo-boton">Saltar al flujo de mensajes<\/a>/);
});
