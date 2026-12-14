// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { listarArchivos, fueraDeLista } from './candado.mjs';
import { LIENZO, NODO, NODOS } from '../../sitio/app/mapa.mjs';

const SITIO = fileURLToPath(new URL('../../sitio/', import.meta.url));
const HTML = readFileSync(join(SITIO, 'index.html'), 'utf8');
const CSS = readFileSync(join(SITIO, 'estilos/pagina.css'), 'utf8');

/** Lo único que se publica de F3 en `sitio/` (más `esquema/`, que es de F2). */
const PERMITIDOS = [
  '_headers', 'index.html', 'estilos/pagina.css',
  'esquema/delta.mjs', 'esquema/esquema.mjs', 'esquema/json-estricto.mjs', 'esquema/validar.mjs',
  'app/barra.mjs', 'app/ciclo.mjs', 'app/conexion.mjs', 'app/consola.mjs', 'app/foto.mjs', 'app/hora.mjs', 'app/mapa.mjs', 'app/pintar.mjs',
  'app/principal.mjs', 'app/sse.mjs', 'app/textos.mjs', 'app/util.mjs', 'app/vista.mjs',
];

/** Nodos en el orden de la cuadrícula con su nombre fijo (FORMA §4). */
const NODOS_HTML = [
  ['direccion', 'Dirección'], ['ceo_idc', 'CEO IDC'], ['bandeja', 'ODIN · BANDEJA'], ['lider', 'Líder de Fábrica'],
  ['fabrica_pi', 'Fábrica PI'], ['desarrollo_pi', 'Desarrollo PI'], ['github', 'GitHub'], ['fabrica_inv', 'Fábrica Inv'],
  ['desarrollo_inv', 'Desarrollo Inv'], ['produccion', 'Producción'], ['fabrica_cerebro', 'Fábrica Cerebro'], ['desarrollo_cerebro', 'Desarrollo Cerebro'],
];

test('solo los archivos permitidos están en sitio/ (sin favicon, fuentes, imágenes ni foto.json)', () => {
  assert.deepEqual(fueraDeLista(listarArchivos(SITIO), PERMITIDOS), []);
});

test('en esquema/ solo se admiten los 4 archivos del esquema: cualquier otro falla', () => {
  const base = listarArchivos(SITIO);
  assert.deepEqual(fueraDeLista([...base, 'esquema/delta.mjs', 'esquema/esquema.mjs', 'esquema/json-estricto.mjs', 'esquema/validar.mjs'], PERMITIDOS), []);
  for (const intruso of ['esquema/x.js', 'esquema/foto.json', 'esquema/sub/validar.mjs', 'esquema/validar.mjs.bak', 'esquema/', 'foto.json']) {
    assert.deepEqual(fueraDeLista([...base, intruso], PERMITIDOS), [intruso], intruso);
  }
});

test('index.html: doctype, lang es, charset, viewport, título exacto', () => {
  assert.match(HTML, /^<!doctype html>/i);
  assert.match(HTML, /<html lang="es">/);
  assert.match(HTML, /<meta charset="utf-8">/);
  assert.match(HTML, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
  assert.match(HTML, /<title>Cerebro IDC · Control de operación<\/title>/);
});

test('index.html: un solo script de módulo, una sola hoja, y nada más que cargue recursos', () => {
  assert.equal((HTML.match(/<script\b/g) ?? []).length, 1);
  assert.match(HTML, /<script type="module" src="app\/principal\.mjs"><\/script>/);
  assert.equal((HTML.match(/<link\b/g) ?? []).length, 1);
  assert.match(HTML, /<link rel="stylesheet" href="estilos\/pagina\.css">/);
  assert.equal(/\s(?:src|href|data|action|poster)\s*=/.test(HTML.replace(/<script[^>]*>|<link[^>]*>|<form method="post" action="\/logout">/g, '')), false);
});

test('index.html: los 12 nodos, en el orden de la cuadrícula, con su nombre fijo y su línea vacía', () => {
  const hallados = [...HTML.matchAll(/<li class="nodo [^"]*" id="nodo-([a-z_]+)"><span class="nombre" id="nodo-\1-nombre">([^<]*)<\/span><span class="linea-estado" id="nodo-\1-estado"><\/span>(?:<span class="panel-accion" id="nodo-\1-panel" role="tooltip" hidden><\/span>)?<\/li>/g)];
  assert.deepEqual(hallados.map((m) => [m[1], m[2]]), NODOS_HTML);
});

test('index.html: cada nodo lleva la columna y la fila de FORMA §4', () => {
  const celdas = { direccion: [1, 1], ceo_idc: [1, 2], bandeja: [2, 2], lider: [3, 2], fabrica_pi: [4, 2], desarrollo_pi: [5, 2], github: [2, 3], fabrica_inv: [4, 3], desarrollo_inv: [5, 3], produccion: [2, 4], fabrica_cerebro: [4, 4], desarrollo_cerebro: [5, 4] };
  for (const [id, [col, fila]] of Object.entries(celdas)) {
    assert.match(HTML, new RegExp(`<li class="nodo col-${col} fila-${fila}[ "][^>]*id="nodo-${id}"`), id);
  }
});

test('index.html: textos fijos de cabecera, barra, avisos y pie de la FORMA', () => {
  const fijos = [
    'IDC · CEREBRO', 'CONTROL DE OPERACIÓN', 'BOGOTÁ', 'ESTADO', 'BANDEJA', 'ODIN',
    'TRABAJANDO', 'ACTIVO', 'ESPERANDO', 'EN PAUSA', 'PAUSA', 'REPETIR 24 H',
    'Cargando la foto…', 'No se pudo leer la foto. Se reintenta cada minuto.',
    'Esta página necesita JavaScript para leer la foto.',
  ];
  for (const f of fijos) assert.ok(HTML.includes(f), f);
  assert.equal(HTML.includes('no muestra el texto'), false, 'FORMA v0.9: la línea 2 del pie ya no existe');
  assert.equal(HTML.includes('id="pie-2"'), false);
});

test('index.html: ids únicos, la lista de filas de la consola vacía y las zonas de la foto vacías', () => {
  const ids = [...HTML.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  assert.match(HTML, /<ol class="filas" id="filas"><\/ol>/);
  assert.match(HTML, /<ol class="items" id="lista-mensajes"><\/ol>/);
  assert.match(HTML, /<ol class="items" id="lista-bandeja"><\/ol>/);
  for (const rol of ['ceo_idc', 'lider', 'fabrica_pi', 'desarrollo_pi', 'fabrica_inv', 'desarrollo_inv', 'fabrica_cerebro', 'desarrollo_cerebro']) {
    assert.match(HTML, new RegExp(`id="nodo-${rol}-panel" role="tooltip" hidden></span>`), rol);
  }
  for (const id of ['reloj', 'cab-estado-texto', 'cab-bandeja', 'cab-odin', 'barra-estado', 'pie-1']) {
    assert.match(HTML, new RegExp(`id="${id}"[^>]*></(?:span|p)>`), id);
  }
  assert.match(HTML, /<body class="estado-cargando">/);
});

/** @param {string} regla @returns {string | undefined} */
const declaracion = (regla) => new RegExp(`(?:^|\\n)${regla.replace(/[.]/g, '\\.')}\\s*\\{([^}]*)\\}`).exec(CSS)?.[1];

test('CSS = mapa.mjs: columnas, filas, lienzo, nodo y cuadrícula', () => {
  const columnas = [26, 246, 466, 686, 906].map((x, i) => [`.col-${i + 1}`, `left:${x}px`]);
  const filas = [28, 168, 308, 448].map((y, i) => [`.fila-${i + 1}`, `top:${y}px`]);
  for (const [regla, esperado] of [...columnas, ...filas]) {
    assert.equal(declaracion(regla)?.replace(/\s/g, ''), `${esperado};`.replace(/;;$/, ';'), regla);
  }
  const lienzo = (declaracion('.lienzo') ?? '').replace(/\s/g, '');
  assert.ok(lienzo.includes(`width:${LIENZO.ancho}px`));
  assert.ok(lienzo.includes(`height:${LIENZO.alto}px`));
  assert.ok(lienzo.includes(`background-size:${LIENZO.cuadricula}px${LIENZO.cuadricula}px`));
  const nodo = (declaracion('.nodo') ?? '').replace(/\s/g, '');
  assert.ok(nodo.includes(`width:${NODO.ancho}px`));
  assert.ok(nodo.includes(`min-height:${NODO.alto}px`));
  // Las posiciones de mapa.mjs salen de las mismas columnas y filas que el CSS.
  for (const n of NODOS.values()) {
    const css = CSS.replace(/\s/g, "");
    assert.ok(css.includes(`left:${n.x}px`) && css.includes(`top:${n.y}px`), n.id);
  }
});

test('CSS: colores y tipografía de FORMA §1 en una lista cerrada de clases', () => {
  const colores = [['c-verde', '#22c55e'], ['c-cian', '#22d3ee'], ['c-ambar', '#f59e0b'], ['c-rojo', '#ef4444'], ['c-gris', '#7a889d'], ['c-gris-claro', '#8b99ad'], ['c-violeta', '#a78bfa']];
  for (const [clase, hex] of colores) assert.equal((declaracion(`.${clase}`) ?? '').replace(/\s/g, ''), `color:${hex};`, clase);
  for (const hex of ['#05070b', '#0b1018', '#1c2533', '#0f1520', '#160f2a', '#0c1b24', '#243044', '#d7e0ea', '#6b7a8f', '#0e1520']) {
    assert.ok(CSS.toLowerCase().includes(hex), hex);
  }
  assert.ok(CSS.includes('--fuente-nombres: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'));
  assert.ok(CSS.includes('--fuente-mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace'));
  assert.ok(CSS.includes('max-width: 1180px') || CSS.includes('max-width:1180px'));
});

test('CSS: estados de la página, celular de menos de 768 px y movimiento reducido', () => {
  for (const clase of ['estado-cargando', 'estado-error', 'estado-viva', 'estado-vieja']) assert.ok(CSS.includes(`.${clase}`) || clase === 'estado-viva', clase);
  assert.match(CSS, /@media \(max-width: 767px\)/);
  assert.match(CSS, /@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\.punto\.parpadea\s*\{[^}]*animation:\s*none/);
  assert.match(CSS, /nth-child\(n \+ 6\)/);
});

test('CSS: no usa fuentes ni recursos externos', () => {
  for (const prohibido of ['@font-face', 'url(', '@import', 'http']) assert.equal(CSS.includes(prohibido), false, prohibido);
});

/** Regla CSS completa (selector y cuerpo) de las que cumplan el patrón. @param {RegExp} selector @returns {string[]} */
const reglas = (selector) => [...CSS.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)].filter((m) => selector.test(m[1].trim())).map((m) => m[2].replace(/\s+/g, ' ').trim());
/** Cuerpo sin espacios de la primera regla con ese selector exacto. @param {string} selector */
const cuerpo = (selector) => (reglas(new RegExp(`^${selector.replace(/[.:()+]/g, '\\$&')}$`))[0] ?? '').replace(/\s/g, '');

test('HTML (a11y): header y footer fuera de main, un h1 con el título y la región role="status"', () => {
  assert.ok(HTML.indexOf('</header>') < HTML.indexOf('<main'));
  assert.ok(HTML.indexOf('</main>') < HTML.indexOf('<footer'));
  assert.equal((HTML.match(/<main\b/g) ?? []).length, 1);
  assert.equal((HTML.match(/<h1\b/g) ?? []).length, 1);
  assert.match(HTML, /<h1 class="valor">CONTROL DE OPERACIÓN<\/h1>/);
  const regiones = [...HTML.matchAll(/<div role="status"[^>]*>([\s\S]*?)<\/div>/g)];
  assert.equal(regiones.length, 1);
  for (const id of ['barra-estado', 'aviso-cargando', 'aviso-error']) assert.ok(regiones[0][1].includes(`id="${id}"`), id);
});

test('HTML (a11y): reloj con role="timer", botones deshabilitados y nombres para el lector de pantalla', () => {
  assert.match(HTML, /id="reloj" role="timer"/);
  assert.match(HTML, /<button type="button" id="btn-pausa" disabled>PAUSA<\/button>/);
  assert.match(HTML, /<button type="button" id="btn-repetir" disabled>REPETIR 24 H<\/button>/);
  assert.match(HTML, /<section[^>]*id="mapa"[^>]*aria-label="Mapa del flujo"|<section[^>]*aria-label="Mapa del flujo"[^>]*id="mapa"/);
  assert.match(HTML, /<section[^>]*id="consola"[^>]*aria-label="Consola de eventos"|<section[^>]*aria-label="Consola de eventos"[^>]*id="consola"/);
  assert.match(HTML, /<svg[^>]*id="lineas"[^>]*aria-hidden="true"/);
});

test('HTML (a11y): sin JavaScript se lee el aviso dentro de <noscript>', () => {
  assert.match(HTML, /<noscript>[^<]*(?:<[^>]+>[^<]*)*Esta página necesita JavaScript para leer la foto\.[^<]*(?:<[^>]+>[^<]*)*<\/noscript>/);
  assert.equal((HTML.match(/<noscript>/g) ?? []).length, 1);
});

test('HTML (a11y): un espacio entre los spans de las celdas', () => {
  assert.equal((HTML.match(/<span class="etiqueta">[^<]*<\/span> <(?:span|h1) class="valor"/g) ?? []).length, 5);
});

test('CSS FORMA v0.5: textos y etiquetas en #7a889d; punto gris #5b6576; pie #6b7a8f; líneas del mapa #5b6576', () => {
  for (const sel of ['.etiqueta', '.hora', '.leyenda', '.consola-vacia']) assert.ok(cuerpo(sel).includes('color:#7a889d;'), sel);
  assert.ok(cuerpo('.punto-leyenda.c-gris').includes('background:#5b6576'));
  assert.ok(cuerpo('.pie').includes('color:#6b7a8f;'));
  assert.ok(cuerpo('.linea').includes('stroke:#5b6576;'));
  assert.equal(CSS.includes('#6b7a8f'), true);
});

test('CSS FORMA v0.5: foto vieja atenúa solo fondos y bordes de los nodos; ningún opacity sobre el lienzo ni el texto', () => {
  const vieja = reglas(/\.estado-vieja/);
  assert.ok(vieja.length >= 1);
  assert.equal(vieja.some((r) => /(^|;)\s*opacity/.test(r)), false);
  const cuerpoNodo = reglas(/^\.estado-vieja \.nodo$/).join(' ');
  assert.match(cuerpoNodo, /background-color:\s*rgba\(15, 21, 32, \.5\)/);
  assert.match(cuerpoNodo, /border-color:\s*rgba\(36, 48, 68, \.5\)/);
  assert.equal(/(^|[^-])color:/.test(cuerpoNodo.replace(/background-color:[^;]*;|border-color:[^;]*;/g, '')), false);
  assert.match(reglas(/^\.estado-vieja \.nodo-direccion$/).join(' '), /rgba\(22, 15, 42, \.5\)/);
  assert.match(reglas(/^\.estado-vieja \.nodo-bandeja$/).join(' '), /rgba\(12, 27, 36, \.5\)/);
});

test('CSS FORMA v0.5: el nodo tiene alto mínimo y el nombre puede partirse (sin nowrap, ellipsis ni overflow hidden)', () => {
  const nodo = cuerpo('.nodo');
  assert.ok(nodo.includes(`min-height:${NODO.alto}px;`));
  assert.equal(/(^|;)height:/.test(nodo), false);
  for (const sel of ['.nodo', '.nombre', '.linea-estado']) {
    const c = cuerpo(sel);
    for (const prohibido of ['nowrap', 'ellipsis', 'overflow:hidden']) assert.equal(c.includes(prohibido), false, `${sel} ${prohibido}`);
  }
  assert.equal(/@media[^{]*\{[\s\S]*\.nodo\s*\{[^}]*(^|[^-])height:/.test(CSS.replace(/min-height/g, 'm-h')), false);
});

test('CSS FORMA v0.5: el punto de ESTADO parpadea solo con la clase parpadea y nunca con movimiento reducido', () => {
  assert.equal(cuerpo('.punto').includes('animation'), false);
  assert.ok(cuerpo('.punto.parpadea').includes('animation:parpadeo'));
  assert.match(CSS, /@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\.punto\.parpadea\s*\{[^}]*animation:\s*none/);
});

test('CSS FORMA v0.5: la consola no atenúa (ninguna fila lleva opacity)', () => {
  assert.equal(reglas(/fila-consola/).some((r) => r.includes('opacity')), false);
  assert.equal(/nth-child\(\d\)\s*\{\s*opacity/.test(CSS), false);
});

test('CSS FORMA v0.5: el «●» de las líneas de estado es CSS (::before), oculto si la línea está vacía, y no se lee', () => {
  assert.match(CSS, /\.linea-estado::before\s*\{[^}]*content:\s*"● ";\s*content:\s*"● " \/ ""/);
  assert.match(CSS, /\.linea-estado::before\s*\{[^}]*content:\s*"● " \/ ""/);
  assert.match(CSS, /\.linea-estado:empty::before\s*\{[^}]*content:\s*none/);
  assert.match(CSS, /\.linea-estado\.c-gris::before\s*\{[^}]*color:\s*#5b6576/);
});

test('CSS FORMA v0.5: foco visible con contorno cian de 2 px', () => {
  assert.match(CSS, /:focus-visible\s*\{\s*outline:\s*2px solid #22d3ee;\s*outline-offset:\s*2px;?\s*\}/);
});

test('CSS: el lienzo se centra en el panel del mapa (margin 0 auto) sin cambiar su medida', () => {
  const lienzo = cuerpo('.lienzo');
  assert.ok(lienzo.includes('margin:0auto;'));
  assert.ok(lienzo.includes(`width:${LIENZO.ancho}px;`));
  assert.ok(lienzo.includes(`height:${LIENZO.alto}px;`));
});

test('index.html: lo primero del <head> son las dos metas de robots y CSP (texto exacto), antes de cualquier recurso', () => {
  const META_ROBOTS = '<meta name="robots" content="noindex">';
  const META_CSP = '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; base-uri \'none\'; form-action \'self\'">';
  const cabeza = /<head>\n([\s\S]*?)<\/head>/.exec(HTML)?.[1].split('\n').filter((l) => l !== '') ?? [];
  assert.deepEqual(cabeza.slice(0, 2), [META_ROBOTS, META_CSP]);
  const primerRecurso = cabeza.findIndex((l) => /<(link|script|img|style)\b/.test(l));
  assert.ok(primerRecurso > 2, `primer recurso en ${primerRecurso}`);
  assert.equal((HTML.match(/Content-Security-Policy/g) ?? []).length, 1);
  assert.equal(HTML.includes('frame-ancestors'), false);
});

test('index.html: la meta CSP es exacta y permite enviar formularios solo al mismo origen (decisión: form-action \'self\')', () => {
  const meta = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(HTML)?.[1];
  assert.equal(meta, "default-src 'self'; base-uri 'none'; form-action 'self'");
  assert.ok(!HTML.includes("form-action 'none'"));
});

test('index.html: botón «Cerrar sesión» en la cabecera, formulario POST a /logout, sin JavaScript', () => {
  const cabecera = /<header class="cabecera">([\s\S]*?)<\/header>/.exec(HTML)?.[1] ?? '';
  const forma = '<form method="post" action="/logout"><button type="submit">Cerrar sesión</button></form>';
  assert.ok(cabecera.includes(forma), 'el formulario exacto está en la cabecera');
  assert.equal((HTML.match(/action="\/logout"/g) ?? []).length, 1);
  assert.ok(!/<form[^>]*\son[a-z]+=/i.test(HTML));
});

test('CSS: el botón de cerrar sesión mide 44×44 px como mínimo y tiene foco visible', () => {
  const regla = /\.cerrar-sesion button\s*\{([^}]*)\}/.exec(CSS)?.[1].replace(/\s+/g, '') ?? '';
  assert.ok(regla.includes('min-width:44px'), regla);
  assert.ok(regla.includes('min-height:44px'), regla);
  const foco = /\.cerrar-sesion button:focus-visible\s*\{([^}]*)\}/.exec(CSS)?.[1].replace(/\s+/g, '') ?? '';
  assert.match(foco, /outline:[^;]*[1-9]/);
  assert.ok(!foco.includes('outline:none') && !foco.includes('outline:0'));
});
