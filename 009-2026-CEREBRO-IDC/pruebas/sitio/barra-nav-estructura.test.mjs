// @ts-check
/** Candados estaticos de la barra de tableros: carga en las tres paginas, alturas CSS, CSP intacta, contraste, tamanos y limites de estilo. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { buscarSumideros } from './candado.mjs';
import { paginaActual } from '../../sitio/app/barra-nav-modelo.mjs';
import { CLASES_BN } from '../../sitio/app/barra-nav-vista.mjs';
import { crearDocBarra } from './barra-doc.mjs';

const SITIO = fileURLToPath(new URL('../../sitio/', import.meta.url));
const leer = (/** @type {string} */ ruta) => readFileSync(join(SITIO, ruta), 'utf8');
const BARRA_CSS = leer('estilos/barra-nav.css');
const PAGINA_CSS = leer('estilos/pagina.css');
const MONITOR_CSS = leer('estilos/monitor.css');
const CSS_BARRA = 'estilos/barra-nav.css';
const JS_BARRA = 'app/barra-nav.mjs';
const MODULOS = readdirSync(join(SITIO, 'app')).filter((f) => /^barra-nav.*\.mjs$|^ultimo-tablero\.mjs$/.test(f)).sort();
const CSP = "default-src 'self'; base-uri 'none'; form-action 'self'";
const LIMITE_FUNCION = 50;
const LIMITE_ARCHIVO = 800;
const PISO_PX = 8.5;
const PX_POR_REM = 16;
const CONTRASTE_MINIMO = 4.5;
const ZONA_TACTIL_PX = 44;

/** Paginas que cargan la barra: nombre, archivo y hoja propia que debe ir antes. El Home es del frente B y puede no estar aun. */
const PAGINAS = [
  { nombre: 'index.html', archivo: 'index.html', hojas: ['estilos/pagina.css', 'estilos/tokens.css'], script: 'app/principal.mjs', existe: true },
  { nombre: 'monitor.html', archivo: 'monitor.html', hojas: ['estilos/pagina.css', 'estilos/monitor.css'], script: 'app/monitor-principal.mjs', existe: true },
  { nombre: 'home.html', archivo: 'home.html', hojas: null, script: null, existe: existsSync(join(SITIO, 'home.html')) },
];

/** @param {string} html @param {'link' | 'script'} que @returns {string[]} */
const recursos = (html, que) => [...html.matchAll(que === 'link' ? /<link\b[^>]*href="([^"]+)"/g : /<script\b[^>]*src="([^"]+)"/g)].map((m) => m[1]);

/** Lo que cada pagina debe cumplir; falla si la barra falta, esta repetida o va fuera de orden. @param {string} html @param {typeof PAGINAS[number]} p */
function exigirCarga(html, p) {
  const hojas = recursos(html, 'link');
  const scripts = recursos(html, 'script');
  assert.equal(hojas.filter((h) => h === CSS_BARRA).length, 1, 'la hoja de la barra, una sola vez');
  assert.equal(hojas.at(-1), CSS_BARRA, 'la hoja de la barra va DESPUES de las demas');
  assert.equal(scripts.filter((s) => s === JS_BARRA).length, 1, 'el script de la barra, una sola vez');
  assert.equal(scripts.at(-1), JS_BARRA, 'el script de la barra va despues del propio de la pagina');
  assert.match(html, /<script type="module" src="app\/barra-nav\.mjs"><\/script>/);
  assert.match(html, /<link rel="stylesheet" href="estilos\/barra-nav\.css">/);
  if (p.hojas !== null) assert.deepEqual(hojas.slice(0, -1), p.hojas);
  if (p.script !== null) assert.deepEqual(scripts.slice(0, -1), [p.script]);
}

for (const p of PAGINAS) {
  test(`${p.nombre}: carga estilos/barra-nav.css y app/barra-nav.mjs exactamente una vez y en el orden correcto`, { skip: p.existe ? false : 'home.html es del frente B y aun no existe' }, () => {
    exigirCarga(leer(p.archivo), p);
  });

  test(`${p.nombre}: la CSP es la de siempre (sin cambios), sin scripts ni estilos en linea y sin ids de la barra en el HTML`, { skip: p.existe ? false : 'home.html es del frente B y aun no existe' }, () => {
    const html = leer(p.archivo);
    assert.equal(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(html)?.[1], CSP);
    assert.deepEqual(buscarSumideros(p.archivo, html), []);
    assert.equal(/\sstyle\s*=/.test(html), false);
    const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(ids.some((i) => /^bn(?:-|$)/.test(i)), false, 'la barra se arma por codigo: el HTML no trae sus ids');
    assert.equal(new Set(ids).size, ids.length);
  });
}

test('mutacion: sin el script, con la hoja repetida o antes de las demas, o con el script duplicado, la carga falla', () => {
  const p = PAGINAS[0];
  const html = leer(p.archivo);
  exigirCarga(html, p);
  const SCRIPT = '<script type="module" src="app/barra-nav.mjs"></script>\n';
  const HOJA = '<link rel="stylesheet" href="estilos/barra-nav.css">\n';
  assert.throws(() => exigirCarga(html.replace(SCRIPT, ''), p), assert.AssertionError);
  assert.throws(() => exigirCarga(html.replace(HOJA, ''), p), assert.AssertionError);
  assert.throws(() => exigirCarga(html.replace(HOJA, HOJA + HOJA), p), assert.AssertionError);
  assert.throws(() => exigirCarga(html.replace(SCRIPT, SCRIPT + SCRIPT), p), assert.AssertionError);
  assert.throws(() => exigirCarga(html.replace(HOJA, '').replace('<link rel="stylesheet" href="estilos/pagina.css">\n', `${HOJA}<link rel="stylesheet" href="estilos/pagina.css">\n`), p), assert.AssertionError);
  assert.throws(() => exigirCarga(html.replace(SCRIPT, '').replace('<script type="module" src="app/principal.mjs"></script>\n', `${SCRIPT}<script type="module" src="app/principal.mjs"></script>\n`), p), assert.AssertionError);
});

test('cada pagina se reconoce con los ids que de verdad tiene su HTML (index.html, monitor.html y, si existe, home.html)', () => {
  /** @param {string} archivo */
  const docDe = (archivo) => crearDocBarra({ ids: [...leer(archivo).matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]) }).doc;
  assert.equal(paginaActual(docDe('index.html')), 'operacion');
  assert.equal(paginaActual(docDe('monitor.html')), 'mapa');
  if (existsSync(join(SITIO, 'home.html'))) assert.equal(paginaActual(docDe('home.html')), 'inicio');
});

test('monitor.html: el enlace «Control de operación» del pie va a index.html (G1: ahora «/» es el Home)', () => {
  assert.match(leer('monitor.html'), /<a class="mv-volver" href="index\.html">Control de operación<\/a>/);
  assert.equal(/<a class="mv-volver" href="\.\/">/.test(leer('monitor.html')), false);
});

/** @param {string} css @param {string} selector @returns {string[]} cuerpos de las reglas con ese selector exacto (sin media queries anidadas aplanadas) */
const cuerpos = (css, selector) => [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => m[1].trim() === selector).map((m) => m[2].replace(/\s+/g, ' ').trim());

test('barra-nav.css: --barra-h en :root con un valor de una fila (desde 640 px) y otro mayor de dos filas (bajo 640 px)', () => {
  const base = Number(/^:root \{ --barra-h: (\d+)px; \}/m.exec(BARRA_CSS)?.[1]);
  const ancho = Number(/@media \(min-width: 640px\) \{ :root \{ --barra-h: (\d+)px; \} \}/.exec(BARRA_CSS)?.[1]);
  assert.ok(Number.isFinite(base) && Number.isFinite(ancho), 'ambos valores en px');
  assert.ok(ancho >= ZONA_TACTIL_PX, `una fila: ${ancho} px`);
  assert.ok(base >= 2 * ZONA_TACTIL_PX, `dos filas: ${base} px`);
  assert.ok(base > ancho);
  assert.equal((BARRA_CSS.match(/--barra-h:/g) ?? []).length, 2, 'solo esas dos declaraciones');
});

test('A2 · barra-nav.css: la barra va pegada arriba (sticky) y en el flujo, con altura MINIMA (no fija): el contenido nunca queda debajo de ella', () => {
  const barra = cuerpos(BARRA_CSS, '.bn')[0];
  assert.match(barra, /position: sticky; top: 0;/);
  assert.equal(/position: fixed/.test(barra), false, 'fixed reservaria un espacio que no sigue a la barra');
  assert.match(barra, /min-height: calc\(var\(--barra-h\) \+ env\(safe-area-inset-top, 0px\)\);/);
  assert.equal(/(?<![-\w])height:/.test(barra), false, 'sin height fijo');
  assert.match(barra, /grid-template-rows: auto auto;/, 'filas auto');
  assert.match(barra, /background: #0b1018; border-bottom: 1px solid #1c2533;/);
  assert.deepEqual(cuerpos(BARRA_CSS, 'body'), ['padding-top: 0;'], 'no se reserva relleno fijo: la barra ocupa su sitio');
  assert.deepEqual(cuerpos(BARRA_CSS, 'html'), ['scroll-padding-top: max(calc(var(--barra-h) + env(safe-area-inset-top, 0px)), 8rem);', 'scroll-padding-top: 0;'], 'la segunda es la de pantalla baja');
  assert.match(BARRA_CSS, /@media \(max-height: 480px\) \{[^@]*html \{ scroll-padding-top: 0; \}[^@]*\.bn \{ position: static; \}/, 'pantalla baja: la barra se desplaza con la pagina');
});

test('M1 · barra-nav.css: la pestaña activa lleva ademas un borde inferior de 3 px del acento (senal no cromatica, tambien en colores forzados); las inactivas, borde transparente', () => {
  assert.match(cuerpos(BARRA_CSS, '.bn-enlace')[0], /border-bottom: 3px solid transparent;/);
  assert.match(cuerpos(BARRA_CSS, '.bn-enlace[aria-current="page"]')[0], /border-bottom-color: #3fe0cf;/);
  assert.match(BARRA_CSS, /@media \(forced-colors: active\) \{\s*\.bn-enlace \{ border-bottom-color: Canvas; \}\s*\.bn-enlace\[aria-current="page"\] \{ border-bottom-color: Highlight; \}/);
});

test('barra-nav.css: pestaña activa #163a3a con texto #3fe0cf; tecla en pastilla mono; foco visible; zonas tactiles de 44 px', () => {
  assert.match(cuerpos(BARRA_CSS, '.bn-enlace[aria-current="page"]')[0], /background: #163a3a; color: #3fe0cf;/);
  assert.match(cuerpos(BARRA_CSS, '.bn-tecla')[0], /font: 700 \.6875rem var\(--fuente-mono/);
  assert.match(BARRA_CSS, /\.bn a:focus-visible \{ outline: 2px solid #22d3ee; outline-offset: -2px; \}/);
  assert.match(cuerpos(BARRA_CSS, '.bn-enlace')[0], /min-height: 44px;/);
  assert.match(cuerpos(BARRA_CSS, '.bn-logo')[0], /width: 44px; min-height: 44px;/);
  assert.match(cuerpos(BARRA_CSS, '.bn-vivo')[0], /min-height: 44px;/);
  assert.match(BARRA_CSS, /@media \(min-width: 640px\) \{\s*\.bn \{[^}]*grid-template-rows: auto;/, 'una fila desde 640 px');
});

test('barra-nav.css: reflujo a 320 px: ni la lista ni los enlaces ni el estado fuerzan ancho (min-width: 0 y el texto parte donde haga falta)', () => {
  for (const sel of ['.bn-lista', '.bn-enlace', '.bn-vivo', '.bn-vivo-texto', '.bn-texto']) assert.match(cuerpos(BARRA_CSS, sel)[0], /min-width: 0;/, sel);
  assert.equal(/overflow-wrap: anywhere/.test(BARRA_CSS), false, 'A2: nada parte las palabras a mitad (1.4.12)');
  assert.match(cuerpos(BARRA_CSS, '.bn-lista')[0], /flex-wrap: wrap;/, 'A2: si falta sitio las pestañas bajan de fila en vez de desbordar');
  assert.match(cuerpos(BARRA_CSS, '.bn-item')[0], /flex: 1 1 0;/, 'A2: base 0, sin min-width: 0 (el minimo es la palabra mas larga y asi la pestaña baja de fila solo si no cabe)');
  assert.equal(/min-width: 0/.test(cuerpos(BARRA_CSS, '.bn-item')[0]), false);
  assert.match(cuerpos(BARRA_CSS, '.bn-item:first-child')[0], /flex: none;/, '«Inicio» no se parte a 320 px');
  assert.match(cuerpos(BARRA_CSS, '.bn')[0], /grid-template-columns: auto minmax\(0, 1fr\);/);
  assert.equal(/[{;]\s*(?:min-)?width: *\d{3,}px/.test(BARRA_CSS), false, 'ningun ancho fijo de 3 cifras');
});

test('barra-nav.css: el movimiento reducido quita la animacion del punto, y SIN DATOS no late', () => {
  assert.match(BARRA_CSS, /@media \(prefers-reduced-motion: reduce\) \{\s*\.bn-punto \{ animation: none; \}\s*\}/);
  assert.match(cuerpos(BARRA_CSS, '.bn-sin-datos .bn-punto')[0], /animation: none;/);
  assert.match(cuerpos(BARRA_CSS, '.bn-punto')[0], /animation: bn-latido/);
});

test('barra-nav.css: solo clases con prefijo bn- (ni .barra, ni .punto, ni #barra-estado) y cada clase del codigo tiene su regla', () => {
  const sinComentarios = BARRA_CSS.replace(/\/\*[\s\S]*?\*\//g, '');
  const usadas = new Set([...sinComentarios.matchAll(/\.([a-z][\w-]*)/g)].map((m) => m[1]));
  for (const c of usadas) assert.match(c, /^bn(?:-|$)/, `clase fuera del prefijo: ${c}`);
  assert.equal(/#barra-estado|\.barra\b|\.punto\b/.test(sinComentarios), false);
  for (const c of CLASES_BN) assert.ok(usadas.has(c) || c === 'bn-item', `clase sin regla: ${c}`);
  assert.ok(usadas.has('bn-item'));
});

test('barra-nav.css: sin recursos externos (sin url(), @import, @font-face ni http) y ningun texto por debajo de 8,5 px', () => {
  assert.deepEqual(buscarSumideros(CSS_BARRA, BARRA_CSS), []);
  const tamanos = [...BARRA_CSS.matchAll(/font(?:-size)?:\s*(?:[0-9]{3}\s+)?([\d.]+)(rem|px)/g)].map((m) => Number(m[1]) * (m[2] === 'rem' ? PX_POR_REM : 1));
  assert.ok(tamanos.length >= 4);
  assert.ok(Math.min(...tamanos) >= PISO_PX, `piso ${Math.min(...tamanos)}`);
});

/** @param {string} hex @returns {number} */
function luminancia(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** @param {string} a @param {string} b */
const contraste = (a, b) => { const [x, y] = [luminancia(a), luminancia(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('contraste: cada color de texto de la barra contra su fondo es de 4,5:1 o mas', () => {
  const pares = [
    ['#3fe0cf', '#163a3a'], // pestaña activa
    ['#8b99ad', '#0b1018'], // pestañas y estado
    ['#d7e0ea', '#0b1018'], // pestaña con el puntero encima
    ['#3fe0cf', '#0b1018'], // logo
    ['#ef4444', '#0b1018'], // SIN DATOS
  ];
  for (const [texto, fondo] of pares) {
    assert.ok(contraste(texto, fondo) >= CONTRASTE_MINIMO, `${texto} sobre ${fondo}: ${contraste(texto, fondo).toFixed(2)}`);
    assert.ok(BARRA_CSS.toLowerCase().includes(texto) && BARRA_CSS.toLowerCase().includes(fondo), `${texto} y ${fondo} estan en la hoja`);
  }
});

test('las reglas horizontales de pagina.css y monitor.css restan la barra con var(--barra-h, 0px); ninguna altura de pantalla completa la ignora', () => {
  const horizontal = (/** @type {string} */ css) => /@media \(orientation: landscape\) and \(min-width: 1024px\) and \(min-height: 600px\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
  const pagina = /\.pagina \{([^}]*)\}/.exec(horizontal(PAGINA_CSS))?.[1] ?? '';
  assert.match(pagina, /height: calc\(100vh - var\(--barra-h, 0px\)\);/);
  assert.match(pagina, /height: calc\(100dvh - var\(--barra-h, 0px\)\);/);
  assert.match(pagina, /height: calc\(100dvh - var\(--barra-h, 0px\) - env\(safe-area-inset-top, 0px\) - env\(safe-area-inset-bottom, 0px\)\);/);
  const mapa = /\.mv-pagina \{([^}]*)\}/.exec(horizontal(MONITOR_CSS))?.[1] ?? '';
  assert.match(mapa, /height: calc\(100vh - var\(--barra-h, 0px\)\);/);
  assert.match(mapa, /height: calc\(100dvh - var\(--barra-h, 0px\) - env\(safe-area-inset-top, 0px\) - env\(safe-area-inset-bottom, 0px\)\);/);
  assert.match(MONITOR_CSS, /\.mv-pagina \{[^}]*min-height: calc\(100dvh - var\(--barra-h, 0px\)/);
  for (const [nombre, css] of [['pagina.css', PAGINA_CSS], ['monitor.css', MONITOR_CSS]]) {
    for (const m of css.matchAll(/[^;{}]*\b100d?vh\b[^;{}]*/g)) assert.match(m[0], /calc\(100d?vh - var\(--barra-h, 0px\)/, `${nombre}: ${m[0].trim()}`);
  }
});

test('mutacion: una altura de pantalla completa sin restar la barra, o sin el respaldo 0px, no pasa el candado', () => {
  const sinRestar = PAGINA_CSS.replace('height: calc(100vh - var(--barra-h, 0px));', 'height: 100vh;');
  assert.ok([...sinRestar.matchAll(/[^;{}]*\b100d?vh\b[^;{}]*/g)].some((m) => !/calc\(100d?vh - var\(--barra-h, 0px\)/.test(m[0])));
  const sinRespaldo = MONITOR_CSS.replaceAll('var(--barra-h, 0px)', 'var(--barra-h)');
  assert.equal(/var\(--barra-h, 0px\)/.test(sinRespaldo), false);
});

test('M2 · .saltar:focus aparece arriba (zona segura + 8 px) y POR ENCIMA de la barra (z-index mayor)', () => {
  assert.match(PAGINA_CSS, /\.saltar:focus \{ left: 12px; top: calc\(env\(safe-area-inset-top, 0px\) \+ 8px\); \}/);
  const zSaltar = Number(/\.saltar \{[^}]*z-index: (\d+);/.exec(PAGINA_CSS)?.[1]);
  const zBarra = Number(/\.bn \{[^}]*z-index: (\d+);/.exec(BARRA_CSS)?.[1]);
  assert.ok(zSaltar > zBarra, `${zSaltar} > ${zBarra}`);
});

test('el JS de la barra y del ultimo tablero: sin sumideros, sin literales de 4 o mas cifras, funciones de menos de 50 lineas y archivos de menos de 800', () => {
  assert.deepEqual(MODULOS, ['barra-nav-modelo.mjs', 'barra-nav-vista.mjs', 'barra-nav.mjs', 'ultimo-tablero.mjs']);
  /** @param {string} f */
  const sinTextos = (f) => f.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s;{}(,])\/\/.*$/gm, '$1').replace(/(['"`])(?:\\.|(?!\1).)*\1/g, "''");
  for (const m of MODULOS) {
    const fuente = leer(`app/${m}`);
    assert.deepEqual(buscarSumideros(`app/${m}`, fuente), [], m);
    assert.equal(/\b\d{4,}\b|\b\d{1,3}(?:_\d{3})+\b/.test(sinTextos(fuente)), false, `${m}: literal de 4+ cifras`);
    const lineas = fuente.split('\n');
    assert.ok(lineas.length < LIMITE_ARCHIVO, `${m}: ${lineas.length} lineas`);
    let inicio = -1;
    lineas.forEach((l, i) => {
      if (/^(?:export )?(?:async )?function\b/.test(l)) inicio = i;
      if (l === '}' && inicio >= 0) { assert.ok(i - inicio + 1 < LIMITE_FUNCION, `${m}: funcion de ${i - inicio + 1} lineas en la ${inicio + 1}`); inicio = -1; }
    });
  }
});

test('localStorage solo aparece en app/ultimo-tablero.mjs (y sessionStorage en ninguno); el candado lo permite solo ahi', () => {
  const todos = readdirSync(join(SITIO, 'app')).filter((f) => f.endsWith('.mjs'));
  const con = todos.filter((f) => /localStorage/.test(leer(`app/${f}`)));
  assert.deepEqual(con, ['ultimo-tablero.mjs']);
  assert.deepEqual(buscarSumideros('app/ultimo-tablero.mjs', leer('app/ultimo-tablero.mjs')), []);
  assert.deepEqual(buscarSumideros('app/ultimo-tablero.mjs', `${leer('app/ultimo-tablero.mjs')}\nsessionStorage.x;`), ['almacenamiento']);
  assert.deepEqual(buscarSumideros('app/barra-nav.mjs', `${leer('app/barra-nav.mjs')}\nlocalStorage.x;`), ['almacenamiento'], 'en cualquier otro archivo, prohibido');
});

/**
 * Auditoria del uso del almacenamiento en ultimo-tablero.mjs (M-2): la excepcion del candado es por archivo, y esto la acota por contenido.
 * @param {string} fuente @returns {string[]} lo que se sale de lo permitido
 */
function auditarAlmacen(fuente) {
  const codigo = fuente.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s;{}(,])\/\/.*$/gm, '$1');
  const problemas = /** @type {string[]} */ ([]);
  const cuenta = (/** @type {RegExp} */ r) => (codigo.match(r) ?? []).length;
  if (cuenta(/\.getItem\(/g) !== 1 || cuenta(/\.getItem\(CLAVE_ULTIMO\)/g) !== 1) problemas.push('getItem: exactamente una lectura y con CLAVE_ULTIMO');
  if (cuenta(/\.setItem\(/g) !== 1 || cuenta(/\.setItem\(CLAVE_ULTIMO,/g) !== 1) problemas.push('setItem: exactamente una escritura y con CLAVE_ULTIMO');
  for (const prohibido of ['.clear', '.removeItem', '.key(', '.length']) if (codigo.includes(prohibido)) problemas.push(`prohibido ${prohibido}`);
  const claves = [...codigo.matchAll(/(['"`])((?:\\.|(?!\1).)*)\1/g)].map((m) => m[2]);
  if (JSON.stringify(claves.filter((c) => c.includes('.'))) !== JSON.stringify(['cerebro.ultimo'])) problemas.push('otra clave literal con punto');
  if (cuenta(/\bCLAVE_ULTIMO\s*=/g) !== 1) problemas.push('CLAVE_ULTIMO se define una sola vez');
  return problemas;
}

test('M-2 · ultimo-tablero.mjs: exactamente un getItem(CLAVE_ULTIMO) y un setItem(CLAVE_ULTIMO, ...); ni clear, ni removeItem, ni key(, ni otra clave', () => {
  const fuente = leer('app/ultimo-tablero.mjs');
  assert.deepEqual(auditarAlmacen(fuente), []);
  assert.match(fuente, /export const CLAVE_ULTIMO = 'cerebro\.ultimo';/);
});

test('M-2 · mutacion: un clear, un removeItem, un key(, otra clave, una segunda lectura o escritura hacen saltar la auditoria', () => {
  const fuente = leer('app/ultimo-tablero.mjs');
  for (const extra of [
    "globalThis.localStorage.clear();", "globalThis.localStorage.removeItem(CLAVE_ULTIMO);", "globalThis.localStorage.key(0);",
    "globalThis.localStorage.setItem('otra', 'x');", "globalThis.localStorage.getItem('otra');", "globalThis.localStorage.getItem(CLAVE_ULTIMO);",
    "globalThis.localStorage.setItem(CLAVE_ULTIMO, 'x');",
  ]) assert.notDeepEqual(auditarAlmacen(`${fuente}\n${extra}\n`), [], extra);
  assert.notDeepEqual(auditarAlmacen(fuente.replace("'cerebro.ultimo'", "'cerebro.otra'") + "\nconst X = 'cerebro.ultimo';"), []);
  assert.notDeepEqual(auditarAlmacen(fuente.replace('.getItem(CLAVE_ULTIMO)', '.getItem(OTRA)')), []);
});

test('todo texto sale de textContent: ningun modulo de la barra escribe texto por otra via ni arma HTML', () => {
  for (const m of MODULOS) {
    const fuente = leer(`app/${m}`);
    assert.equal(/\.(?:innerText|nodeValue|data)\s*=[^=]/.test(fuente), false, m);
    assert.equal(/createTextNode|append\(\s*['"`]/.test(fuente), false, m);
  }
  assert.match(leer('app/barra-nav-vista.mjs'), /\.textContent = /);
});
