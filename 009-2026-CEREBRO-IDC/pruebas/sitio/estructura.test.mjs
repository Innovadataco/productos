// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { listarArchivos, fueraDeLista } from './candado.mjs';
import { LIENZO } from '../../sitio/app/grafo-tabla.mjs';

const SITIO = fileURLToPath(new URL('../../sitio/', import.meta.url));
const HTML = readFileSync(join(SITIO, 'index.html'), 'utf8');
const CSS = readFileSync(join(SITIO, 'estilos/pagina.css'), 'utf8');

/** Lo único que se publica de F3 en `sitio/` (más `esquema/`, que es de F2). */
const PERMITIDOS = [
  '_headers', 'index.html', 'monitor.html', 'home.html', 'estilos/pagina.css', 'estilos/monitor.css', 'estilos/barra-nav.css', 'estilos/home.css', 'estilos/tokens.css',
  'esquema/delta.mjs', 'esquema/esquema.mjs', 'esquema/fecha-bogota.mjs', 'esquema/herramientas.mjs', 'esquema/json-estricto.mjs', 'esquema/marcas.mjs', 'esquema/monitor-esquema.mjs', 'esquema/texto-seguro.mjs', 'esquema/validar-monitor-nucleo.mjs', 'esquema/validar-monitor.mjs', 'esquema/validar-por-rol.mjs', 'esquema/validar.mjs',
  'app/barra.mjs', 'app/ciclo.mjs', 'app/conexion.mjs', 'app/consola.mjs', 'app/sin-texto.mjs', 'app/dom.mjs', 'app/foto.mjs',
  'app/grafo-animar.mjs', 'app/grafo-bandeja.mjs', 'app/grafo-cajas.mjs', 'app/grafo-decide.mjs', 'app/grafo-dibujo.mjs', 'app/grafo-eventos.mjs', 'app/grafo-fecha.mjs',
  'app/grafo-modelo.mjs', 'app/grafo-panel.mjs', 'app/grafo-pintar.mjs', 'app/grafo-rutas.mjs', 'app/grafo-tabla.mjs', 'app/grafo-texto.mjs',
  'app/barra-nav.mjs', 'app/barra-nav-modelo.mjs', 'app/barra-nav-vista.mjs', 'app/home-app.mjs', 'app/home-modelo.mjs', 'app/home-pintar.mjs', 'app/home-principal.mjs',
  'app/hora.mjs', 'app/monitor-app.mjs', 'app/monitor-bandas.mjs', 'app/monitor-ciclo.mjs', 'app/monitor-dom.mjs', 'app/monitor-lateral.mjs', 'app/monitor-modelo.mjs', 'app/monitor-panel.mjs', 'app/monitor-pintar.mjs', 'app/monitor-principal.mjs', 'app/panel.mjs', 'app/pintar.mjs', 'app/principal.mjs', 'app/sse.mjs', 'app/tableros.mjs', 'app/textos.mjs', 'app/ultimo-tablero.mjs', 'app/util.mjs', 'app/vista.mjs',
  // rediseño 22-12: tokens, plegables y números que cuentan
  'app/numeros.mjs', 'app/plegable.mjs', 'app/tokens-ahora.mjs', 'app/tokens-app.mjs', 'app/tokens-clases.mjs', 'app/tokens-formato.mjs', 'app/tokens-inicio.mjs', 'app/tareas-monitor.mjs', 'app/tokens-lectura.mjs', 'app/tokens-modelo.mjs', 'app/tokens-pintar.mjs',
  // tokens por rol (monitor-4)
  'app/tokens-paso.mjs', 'app/tokens-roles.mjs', 'app/tokens-rol-alertas.mjs', 'app/tokens-rol-control.mjs', 'app/tokens-rol-grafica.mjs', 'app/tokens-rol-flujo.mjs', 'app/tokens-rol-lectura.mjs', 'app/tokens-rol-marca.mjs', 'app/tokens-rol-modelo.mjs', 'app/tokens-rol-otras.mjs', 'app/tokens-rol-pintar.mjs',
];

test('solo los archivos permitidos están en sitio/ (sin favicon, fuentes, imágenes ni foto.json)', () => {
  assert.deepEqual(fueraDeLista(listarArchivos(SITIO), PERMITIDOS), []);
});

test('en esquema/ solo se admiten los 12 archivos del esquema: cualquier otro falla', () => {
  const base = listarArchivos(SITIO);
  assert.deepEqual(fueraDeLista([...base, 'esquema/delta.mjs', 'esquema/esquema.mjs', 'esquema/fecha-bogota.mjs', 'esquema/herramientas.mjs', 'esquema/json-estricto.mjs', 'esquema/marcas.mjs', 'esquema/monitor-esquema.mjs', 'esquema/texto-seguro.mjs', 'esquema/validar-monitor-nucleo.mjs', 'esquema/validar-monitor.mjs', 'esquema/validar-por-rol.mjs', 'esquema/validar.mjs'], PERMITIDOS), []);
  for (const intruso of ['esquema/x.js', 'esquema/foto.json', 'esquema/sub/validar.mjs', 'esquema/validar.mjs.bak', 'esquema/', 'foto.json']) {
    assert.deepEqual(fueraDeLista([...base, intruso], PERMITIDOS), [intruso], intruso);
  }
});

test('index.html: doctype, lang es, charset, viewport, título exacto', () => {
  assert.match(HTML, /^<!doctype html>/i);
  assert.match(HTML, /<html lang="es">/);
  assert.match(HTML, /<meta charset="utf-8">/);
  assert.match(HTML, /<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">/);
  assert.match(HTML, /<title>Cerebro IDC · Control de operación<\/title>/);
});

test('index.html: sus dos scripts de módulo (la página y la barra), sus tres hojas (la de tokens antes de la barra), y nada más que cargue recursos', () => {
  assert.equal((HTML.match(/<script\b/g) ?? []).length, 2);
  assert.match(HTML, /<script type="module" src="app\/principal\.mjs"><\/script>\n<script type="module" src="app\/barra-nav\.mjs"><\/script>/);
  assert.equal((HTML.match(/<link\b/g) ?? []).length, 3);
  assert.match(HTML, /<link rel="stylesheet" href="estilos\/pagina\.css">\n<link rel="stylesheet" href="estilos\/tokens\.css">\n<link rel="stylesheet" href="estilos\/barra-nav\.css">/);
  assert.equal(/\s(?:src|href|data|action|poster)\s*=/.test(HTML.replace(/<script[^>]*>|<link[^>]*>|<form method="post" action="\/logout">|<a class="saltar" href="#principal">|<a class="saltar" href="#flujo-boton">|<a href="monitor\.html">/g, '')), false);
});

test('index.html: el grafo es un SVG vacío con el viewBox de la tabla, un nombre y el aviso de que la lista repite los mensajes', () => {
  const svg = /<svg class="grafo" id="grafo" viewBox="0 0 (\d+) (\d+)" role="group" aria-label="([^"]*)"><\/svg>/.exec(HTML);
  assert.ok(svg !== null);
  assert.deepEqual([Number(svg[1]), Number(svg[2])], [LIENZO.ancho, LIENZO.alto]);
  assert.match(svg[3], /19 cajas; los mismos mensajes están en la lista de abajo/);
  assert.equal(HTML.includes('class="nodo'), false, 'ya no hay nodos HTML');
});

test('index.html: región aria-live para mensajes nuevos y el panel único (región con título y botón Cerrar)', () => {
  assert.match(HTML, /<div class="sr" id="vivo" aria-live="polite"><\/div>/);
  assert.match(HTML, /<div class="hoja" id="hoja" role="region" aria-labelledby="hoja-titulo">/);
  assert.match(HTML, /<h3 id="hoja-titulo" tabindex="-1"><\/h3>/);
  assert.match(HTML, /<button type="button" class="panel-cerrar" id="hoja-cerrar" aria-label="Cerrar el panel">Cerrar<\/button>/);
  assert.equal((HTML.match(/id="hoja"/g) ?? []).length, 1, 'un solo panel');
});

test('index.html: textos fijos de cabecera, barra, avisos y pie de la FORMA', () => {
  const fijos = [
    'IDC · CEREBRO', 'CONTROL DE OPERACIÓN', 'BOGOTÁ', 'ESTADO', 'BANDEJA', 'ODIN',
    'Cargando la foto…', 'No se pudo leer la foto. Se reintenta cada minuto.',
    'Esta página necesita JavaScript para leer la foto.',
  ];
  for (const f of fijos) assert.ok(HTML.includes(f), f);
  assert.equal(HTML.includes('no muestra el texto'), false, 'FORMA v0.9: la línea 2 del pie ya no existe');
  assert.equal(HTML.includes('id="pie-2"'), false);
});

test('index.html: ids únicos, la lista de filas vacía, el botón «Ver más» oculto y las zonas de la foto vacías', () => {
  const ids = [...HTML.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  assert.match(HTML, /<ol class="filas" id="filas"><\/ol>/);
  assert.match(HTML, /<button type="button" class="ver-mas oculto" id="ver-mas" aria-expanded="false"><\/button>/);
  assert.match(HTML, /<ol class="items" id="lista-mensajes"><\/ol>/);
  assert.match(HTML, /<ol class="items" id="lista-bandeja"><\/ol>/);
  for (const id of ['reloj', 'cab-estado-texto', 'cab-bandeja', 'cab-odin', 'barra-estado', 'pie-1']) {
    assert.match(HTML, new RegExp(`id="${id}"[^>]*></(?:span|p)>`), id);
  }
  assert.match(HTML, /<body class="estado-cargando">/);
});

/** @param {string} regla @returns {string | undefined} */
const declaracion = (regla) => new RegExp(`(?:^|\\n)${regla.replace(/[.]/g, '\\.')}\\s*\\{([^}]*)\\}`).exec(CSS)?.[1];

test('CSS: el tamaño de letra de las cajas sale de UNA variable (--grafo-fuente en :root) y todo font-size del grafo la usa', () => {
  assert.match(CSS, /:root\s*\{[^}]*--grafo-fuente:\s*[\d.]+px;/);
  assert.equal((CSS.match(/--grafo-fuente:/g) ?? []).length, 1, 'se declara una sola vez');
  const reglasGrafo = [...CSS.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]*\.grafo[^{}]*)\{([^}]*)\}/g)];
  const conLetra = reglasGrafo.filter((m) => /font-size/.test(m[2]));
  assert.ok(conLetra.length >= 6, `${conLetra.length} reglas con font-size en el grafo`);
  for (const m of conLetra) assert.match(m[2], /font-size:\s*(?:var\(--grafo-fuente\)|calc\(var\(--grafo-fuente\) \* [\d.]+\))\s*;/, m[1].trim());
});

test('CSS: paleta del boceto (#4f666e en los bordes, #8498a0 en el texto de apoyo) y una columna de 520 px', () => {
  assert.match(CSS, /--linea:\s*#4f666e;/);
  assert.match(CSS, /--apoyo:\s*#8498a0;/);
  assert.match(CSS, /\.grafo \.borde\s*\{[^}]*stroke:\s*var\(--linea\)/);
  assert.match(CSS, /\.grafo \.accion\s*\{[^}]*fill:\s*var\(--apoyo\)/);
  assert.match(CSS, /\.pagina\s*\{[^}]*max-width:\s*520px/);
  assert.match(CSS, /\.pagina\s*\{[^}]*env\(safe-area-inset-left\)/);
});

test('CSS: colores y tipografía de FORMA §1 en una lista cerrada de clases', () => {
  const colores = [['c-verde', '#22c55e'], ['c-cian', '#22d3ee'], ['c-ambar', '#f59e0b'], ['c-rojo', '#ef4444'], ['c-gris', '#7a889d'], ['c-gris-claro', '#8b99ad'], ['c-violeta', '#a78bfa']];
  for (const [clase, hex] of colores) assert.equal((declaracion(`.${clase}`) ?? '').replace(/\s/g, ''), `color:${hex};`, clase);
  for (const hex of ['#05070b', '#0b1018', '#1c2533', '#d7e0ea', '#6b7a8f']) {
    assert.ok(CSS.toLowerCase().includes(hex), hex);
  }
  assert.ok(CSS.includes('--fuente-nombres: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'));
  assert.ok(CSS.includes('--fuente-mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace'));
});

test('CSS: estados de la página, celular de menos de 768 px y movimiento reducido', () => {
  for (const clase of ['estado-cargando', 'estado-error', 'estado-viva', 'estado-vieja']) assert.ok(CSS.includes(`.${clase}`) || clase === 'estado-viva', clase);
  assert.match(CSS, /@media \(min-width: 768px\)/);
  assert.match(CSS, /@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\.punto\.parpadea\s*\{[^}]*animation:\s*none/);
});

test('CSS: media query horizontal (orientation: landscape, 1024 × 600 o más) con la página a ventana completa y el desplazamiento por dentro', () => {
  const MEDIA = /@media \(orientation: landscape\) and \(min-width: 1024px\) and \(min-height: 600px\)\s*\{([\s\S]*?)\n\}/;
  const bloque = MEDIA.exec(CSS)?.[1] ?? '';
  assert.notEqual(bloque, '', 'falta la media query horizontal');
  assert.match(bloque, /\.pagina\s*\{[^}]*max-width:\s*none;[^}]*height:\s*calc\(100vh - var\(--barra-h, 0px\)\);\s*height:\s*calc\(100dvh - var\(--barra-h, 0px\)\);[^}]*grid-template-rows:\s*auto minmax\(0, 1fr\) auto/);
  assert.match(bloque, /\.pagina\s*\{[^}]*height:\s*calc\(100dvh - var\(--barra-h, 0px\) - env\(safe-area-inset-top, 0px\) - env\(safe-area-inset-bottom, 0px\)\)/);
  assert.match(bloque, /main\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:[^;}]*;[^}]*grid-template-rows:\s*auto minmax\(0, 1fr\) minmax\(0, 1fr\)/);
  for (const id of ['\\.mapa', '\\.tk-panel']) assert.match(bloque, new RegExp(`${id}\\s*\\{[^}]*min-height:\\s*0;[^}]*overflow-y:\\s*auto`), id);
  assert.match(bloque, /\.panel\.lista\s*\{[^}]*min-height:\s*0;[^}]*overflow-y:\s*auto/);
  assert.match(bloque, /\.items\s*\{[^}]*max-height:\s*none/);
  assert.match(bloque, /\.lateral\s*\{[^}]*grid-column:\s*3;[^}]*grid-row:\s*2 \/ 4;[^}]*min-height:\s*0;[^}]*overflow-y:\s*auto/, 'flujo, mensajes y BANDEJA: una sola columna que desplaza por dentro');
  assert.equal(/--grafo-fuente|font-size/.test(bloque), false, 'la letra no cambia en horizontal');
  // La columna de 520 px sigue fuera de la media query: vertical y apaisado bajo no cambian.
  assert.match(CSS.replace(MEDIA, ''), /\.pagina\s*\{[^}]*max-width:\s*520px/);
});

test('CSS: no usa fuentes ni recursos externos', () => {
  for (const prohibido of ['@font-face', 'url(', '@import', 'http']) assert.equal(CSS.includes(prohibido), false, prohibido);
  assert.equal(/\sstyle=/.test(HTML), false);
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
  assert.match(HTML, /<h1 class="valor" id="titulo-pagina" tabindex="-1">CONTROL DE OPERACIÓN<\/h1>/);
  const regiones = [...HTML.matchAll(/<div role="status"[^>]*>([\s\S]*?)<\/div>/g)];
  assert.equal(regiones.length, 1);
  for (const id of ['aviso-cargando', 'aviso-error']) assert.ok(regiones[0][1].includes(`id="${id}"`), id);
  assert.equal(regiones[0][1].includes('barra-estado'), false, 'la hora de la barra no es una región viva (A1)');
});

test('HTML (a11y): reloj con role="timer", mapa y consola con nombre, y ya no hay botones PAUSA ni REPETIR', () => {
  assert.match(HTML, /id="reloj" role="timer"/);
  assert.equal(/btn-pausa|btn-repetir|REPETIR 24 H/.test(HTML), false);
  assert.match(HTML, /<section[^>]*id="mapa"[^>]*aria-label="Mapa del flujo"|<section[^>]*aria-label="Mapa del flujo"[^>]*id="mapa"/);
  assert.match(HTML, /<section[^>]*id="consola"[^>]*aria-label="Consola de eventos"|<section[^>]*aria-label="Consola de eventos"[^>]*id="consola"/);
});

test('HTML (a11y): sin JavaScript se lee el aviso dentro de <noscript>', () => {
  assert.match(HTML, /<noscript>[^<]*(?:<[^>]+>[^<]*)*Esta página necesita JavaScript para leer la foto\.[^<]*(?:<[^>]+>[^<]*)*<\/noscript>/);
  assert.equal((HTML.match(/<noscript>/g) ?? []).length, 1);
});

test('HTML (a11y): un espacio entre los spans de las celdas', () => {
  assert.equal((HTML.match(/<span class="etiqueta">[^<]*<\/span> <(?:span|h1) class="valor"/g) ?? []).length, 5);
});

test('CSS FORMA v0.5: textos y etiquetas en #7a889d; pie #6b7a8f; borde del grafo #4f666e', () => {
  for (const sel of ['.etiqueta', '.hora', '.consola-vacia']) assert.ok(cuerpo(sel).includes('color:#7a889d;'), sel);
  assert.ok(cuerpo('.pie').includes('color:#6b7a8f;'));
  assert.match(cuerpo('.grafo .borde'), /stroke:var\(--linea\)/);
});

test('CSS FORMA v0.5: foto vieja atenúa solo los fondos y bordes de las cajas; ningún opacity sobre el grafo ni el texto', () => {
  const vieja = reglas(/\.estado-vieja/);
  assert.ok(vieja.length >= 1);
  assert.equal(vieja.some((r) => /(^|;)\s*opacity/.test(r)), false);
  assert.match(reglas(/^\.estado-vieja \.grafo \.borde$/).join(' '), /fill-opacity:\s*\.5;\s*stroke-opacity:\s*\.5/);
});

test('CSS: cada caja tiene una zona táctil transparente y su texto no se recorta con overflow de CSS', () => {
  const toque = reglas(/^\.grafo \.toque$/).join(' ');
  assert.match(toque, /fill:\s*transparent/);
  for (const sel of [/^\.grafo \.nombre$/, /^\.grafo \.estado$/]) assert.equal(reglas(sel).join(' ').includes('overflow'), false);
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

test('CSS FORMA v0.5: foco visible con contorno cian de 2 px', () => {
  assert.match(CSS, /:focus-visible\s*\{\s*outline:\s*2px solid #22d3ee;\s*outline-offset:\s*2px;?\s*\}/);
});

test('CSS: la hoja del panel es una capa fija inferior, oculta y sin transición con movimiento reducido', () => {
  assert.match(cuerpo('.hoja'), /position:fixed;/);
  assert.match(cuerpo('.hoja'), /visibility:hidden;/);
  assert.match(CSS, /@media \(prefers-reduced-motion: reduce\)\s*\{[^@]*\.hoja\s*\{\s*transition:\s*none/);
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
  const regla = /\.cab-fila button\s*\{([^}]*)\}/.exec(CSS)?.[1].replace(/\s+/g, '') ?? '';
  assert.ok(regla.includes('min-width:44px'), regla);
  assert.ok(regla.includes('min-height:44px'), regla);
  assert.match(CSS, /:focus-visible\s*\{\s*outline:\s*2px solid #22d3ee/);
});

test('CSS B1: una caja encendida con el foco se distingue: contorno blanco grueso y sin el brillo encima', () => {
  const regla = reglas(/^\.grafo \.caja\.activa:focus-visible \.borde$/).join(' ');
  assert.match(regla, /stroke:\s*#fff/);
  assert.match(regla, /stroke-width:\s*3/);
  assert.match(reglas(/^\.grafo \.caja:focus-visible \.brillo$/).join(' '), /opacity:\s*0/);
});

test('CSS B2: la hoja respeta las zonas seguras izquierda y derecha y usa 62dvh con 62vh de respaldo', () => {
  const hoja = cuerpo('.hoja');
  assert.match(hoja, /max-height:62vh;/);
  assert.match(hoja, /max-height:62dvh;/);
  assert.ok(hoja.indexOf('62vh') < hoja.indexOf('62dvh'), 'el respaldo va antes');
  assert.match(hoja, /env\(safe-area-inset-left\)/);
  assert.match(hoja, /env\(safe-area-inset-right\)/);
});

test('CSS A2: el enlace «Saltar al flujo de mensajes» está fuera de la vista y aparece con el foco', () => {
  assert.match(cuerpo('.saltar'), /position:absolute;/);
  assert.match(cuerpo('.saltar:focus'), /position:static;|clip:auto;|top:/);
});

test('CSS D1: la fila de la lista pone «De → Para» completo en la línea 1 (normal, 2 renglones) con la hora a la derecha, y etiqueta y texto en una sola línea', () => {
  const boton = cuerpo('.fila-boton');
  assert.match(boton, /display:grid;/);
  const frase = cuerpo('.frase');
  assert.match(frase, /white-space:normal;/);
  assert.match(frase, /-webkit-line-clamp:2;/);
  assert.match(frase, /grid-area:frase;/);
  assert.match(cuerpo('.hora'), /grid-area:hora;/);
  assert.match(cuerpo('.etiqueta-ev'), /grid-area:etiqueta;/);
  const texto = cuerpo('.texto-ev');
  assert.match(texto, /grid-area:texto;/);
  assert.match(texto, /white-space:nowrap;/);
  assert.ok(boton.includes('grid-template-areas:"frasefrasehora""etiquetatextotexto";'), boton);
  assert.ok(boton.includes('grid-template-columns:auto1frauto;'), boton);
});

test('CSS toque: la capa de foco de las líneas nunca recibe toques y la capa de toque los recibe solo con la línea encendida', () => {
  const foco = cuerpo('.grafo .zona') + cuerpo('.grafo .zona.viva');
  assert.equal(/pointer-events:stroke/.test(foco), false, 'la zona de foco no captura toques');
  assert.match(cuerpo('.grafo .zona'), /pointer-events:none;/);
  assert.match(cuerpo('.grafo .toque-linea'), /pointer-events:none;/);
  assert.match(cuerpo('.grafo .toque-linea.viva'), /pointer-events:stroke;/);
});

test('CSS N4: el aro de foco de una línea se distingue del estado encendido: trazo de 4 o más y halo oscuro', () => {
  const regla = reglas(/^\.grafo \.foco$/).join(' ');
  const ancho = Number(/stroke-width:\s*([\d.]+)/.exec(regla)?.[1]);
  assert.ok(ancho >= 4, `stroke-width ${ancho}`);
  assert.match(regla, /stroke:\s*#fff/);
  assert.match(regla, /filter:\s*drop-shadow\([^)]*(?:#000|#0[0-9a-f]{2}\b|rgba?\(\s*0)/i, 'halo oscuro detrás');
});

test('N6: #estado-vivo está junto a #vivo, fuera de #fondo (que es inert con la hoja abierta)', () => {
  assert.ok(HTML.indexOf('id="estado-vivo"') > HTML.indexOf('id="pie-1"'), 'va después del pie, o sea fuera de #fondo');
  assert.match(HTML, /<div class="sr" id="estado-vivo" aria-live="polite"><\/div>\n<div class="sr" id="vivo" aria-live="polite"><\/div>/);
});
