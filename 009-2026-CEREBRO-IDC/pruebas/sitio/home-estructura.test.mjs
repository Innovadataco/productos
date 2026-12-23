// @ts-check
/** Candados del Home: HTML y CSP, accesibilidad estática, lista positiva de textos, CSS (contraste, tamaños, movimiento), sumideros y tamaños. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { buscarSumideros } from './candado.mjs';
import { CLASES_HOME } from '../../sitio/app/home-pintar.mjs';

const SITIO = fileURLToPath(new URL('../../sitio/', import.meta.url));
const HTML = readFileSync(join(SITIO, 'home.html'), 'utf8');
const INDEX = readFileSync(join(SITIO, 'index.html'), 'utf8');
const CSS = readFileSync(join(SITIO, 'estilos/home.css'), 'utf8');
const PAGINA_CSS = readFileSync(join(SITIO, 'estilos/pagina.css'), 'utf8');
const MODULOS_ESPERADOS = ['home-app.mjs', 'home-modelo.mjs', 'home-pintar.mjs', 'home-principal.mjs'];
const MODULOS = readdirSync(join(SITIO, 'app')).filter((f) => /^home-.*\.mjs$/.test(f)).sort();
const FUENTES = new Map(MODULOS.map((m) => [m, readFileSync(join(SITIO, 'app', m), 'utf8')]));
const PISO_PX = 8.5;
const PX_POR_REM = 16;
const CONTRASTE_MINIMO = 4.5;
const LIMITE_FUNCION = 50;
const LIMITE_ARCHIVO = 800;
const NOMBRE_DUENO = ['Je', 'lk'].join('');
const PROHIBIDOS = new RegExp(`${NOMBRE_DUENO}|alertas|sin login`, 'i');

const IDS_CONTRATO = [
  'home-saludo', 'home-fecha', 'home-c-decide', 'home-c-trabajando', 'home-op-trabajando', 'home-op-decide',
  'home-proyectos', 'home-n-en-curso', 'home-n-espera', 'home-n-en-pausa', 'home-n-cerrado', 'home-continuar',
  'home-t-tokens', 'home-tk-ahora', 'home-tk-hoy', 'home-tk-mes', 'home-tk-mes-rotulo',
];

const TEXTOS_PERMITIDOS = new Set([
  'Cerebro IDC · Inicio', 'Cerebro IDC',
  'Esta página necesita JavaScript para leer los datos. Los tableros se abren desde las tarjetas.',
  'Saltar al contenido', '·',
  'TABLERO 1', 'TABLERO 2', 'Entrar →', 'Control de operación', 'Mapa vivo · Proyectos',
  'Quién trabaja, qué mensajes se cruzan y qué espera en la BANDEJA.',
  'Todos los proyectos, con su etapa y lo que corre hoy.',
  'CONSUMO DE TOKENS · CLAUDE CODE EN ESTE MAC', 'Ver detalle →', 'Ahora, hoy y este mes', 'AHORA', 'HOY', 'tokens por minuto · últimos 5 min',
  'Dirección', 'Líder', 'Fábricas',
  'TRABAJANDO', 'DECIDE DIRECCIÓN', 'EN CURSO', 'EN ESPERA', 'EN PAUSA', 'CERRADO',
  'Desde cualquier tablero: la barra de arriba. Con el foco en la barra, las teclas 0, 1 y 2 abren Inicio, Control de operación y Mapa vivo. El logo vuelve aquí. Se recuerda el último tablero abierto.',
]);

test('home.html: doctype, lang es, charset, viewport, robots, título exacto y CSP idéntica a la de index.html', () => {
  assert.match(HTML, /^<!doctype html>/i);
  assert.match(HTML, /<html lang="es">/);
  assert.match(HTML, /<meta charset="utf-8">/);
  assert.match(HTML, /<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">/);
  assert.match(HTML, /<title>Cerebro IDC · Inicio<\/title>/);
  const csp = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(HTML)?.[1];
  assert.equal(csp, /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(INDEX)?.[1]);
  assert.equal(csp, "default-src 'self'; base-uri 'none'; form-action 'self'");
  assert.equal((HTML.match(/Content-Security-Policy/g) ?? []).length, 1);
  const cabeza = /<head>\n([\s\S]*?)<\/head>/.exec(HTML)?.[1].split('\n').filter((l) => l !== '') ?? [];
  assert.deepEqual(cabeza.slice(0, 2), ['<meta name="robots" content="noindex">', `<meta http-equiv="Content-Security-Policy" content="${csp}">`]);
});

test('home.html: exactamente dos scripts de módulo y cuatro hojas (la de tokens antes de la barra), en ese orden, y nada más que cargue recursos', () => {
  assert.deepEqual([...HTML.matchAll(/<script\b([^>]*)>/g)].map((m) => m[1].trim()), ['type="module" src="app/home-principal.mjs"', 'type="module" src="app/barra-nav.mjs"']);
  assert.deepEqual([...HTML.matchAll(/<link\b[^>]*href="([^"]+)"/g)].map((m) => m[1]), ['estilos/pagina.css', 'estilos/home.css', 'estilos/tokens.css', 'estilos/barra-nav.css']);
  assert.equal((HTML.match(/<link\b/g) ?? []).length, 4);
  assert.equal((HTML.match(/<script\b/g) ?? []).length, 2);
  assert.equal(HTML.includes('xmlns'), false);
  assert.equal(/<img\b|<iframe\b|<object\b|<embed\b|<form\b|<style\b|<base\b/i.test(HTML), false);
});

test('home.html: sin sumideros (scripts en línea, style, on*, http...) ni atributo style', () => {
  assert.deepEqual(buscarSumideros('home.html', HTML), []);
  assert.equal(/\sstyle\s*=/i.test(HTML), false);
  assert.equal(/<script[^>]*>\s*[^\s<]/i.test(HTML), false);
});

test('home.html: ids únicos y todos los ids del contrato presentes', () => {
  const ids = [...HTML.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of IDS_CONTRATO) assert.ok(ids.includes(id), id);
});

test('home.html (a11y): un solo h1 #home-saludo con tabindex -1, un solo main, y las tarjetas con h2', () => {
  assert.equal((HTML.match(/<h1\b/g) ?? []).length, 1);
  assert.match(HTML, /<h1 class="hm-saludo" id="home-saludo" tabindex="-1">/);
  assert.equal((HTML.match(/<main\b/g) ?? []).length, 1);
  assert.equal((HTML.match(/<h2\b/g) ?? []).length, 3);
  assert.equal((HTML.match(/<header\b/g) ?? []).length, 0, 'la barra de tableros no es un segundo header: la pone barra-nav');
  assert.match(HTML, /<noscript>[^<]*<p class="aviso-js">Esta página necesita JavaScript para leer los datos\./);
});

test('home.html (a11y): enlace estirado: cada tarjeta es un <article> con h2 > a; ningún <a> envuelve una lista ni un bloque', () => {
  const tarjetas = [...HTML.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/g)];
  assert.equal(tarjetas.length, 3);
  const enlaces = [...HTML.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)];
  for (const [, , contenido] of enlaces) assert.equal(/<(?:ol|ul|dl|li|div|p|svg|article|section|h\d)\b/.test(contenido), false, contenido);
  assert.equal((tarjetas[0][1].match(/<a\b/g) ?? []).length, 1);
  assert.equal((tarjetas[1][1].match(/<a\b/g) ?? []).length, 1);
  assert.equal((tarjetas[2][1].match(/<a\b/g) ?? []).length, 1);
  assert.match(tarjetas[2][1], /<h2 class="hm-tarjeta-titulo" id="home-t-tokens"><a href="index\.html">Ahora, hoy y este mes<\/a><\/h2>/);
  assert.match(tarjetas[2][1], /<span class="hm-entrar">Ver detalle →<\/span>/);
  assert.match(tarjetas[0][1], /<h2 class="hm-tarjeta-titulo" id="home-t-operacion"><a href="index\.html">Control de operación<\/a><\/h2>/);
  assert.match(tarjetas[1][1], /<h2 class="hm-tarjeta-titulo" id="home-t-mapa"><a href="monitor\.html">Mapa vivo · Proyectos<\/a><\/h2>/);
  assert.match(tarjetas[0][1], /<span class="hm-etiqueta">TABLERO 1<\/span>/);
  assert.match(tarjetas[1][1], /<span class="hm-etiqueta">TABLERO 2<\/span>/);
  assert.equal((HTML.match(/Entrar →/g) ?? []).length, 2);
});

test('home.html (a11y N1): las tarjetas no sugieren un atajo global: ninguna etiqueta ni texto de tarjeta dice «TECLA»; las teclas se explican solo en el pie', () => {
  const tarjetas = [...HTML.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/g)];
  assert.equal(tarjetas.length, 3);
  for (const [, contenido] of tarjetas) assert.equal(/tecla/i.test(contenido), false, contenido);
  const etiquetas = [...HTML.matchAll(/<span class="hm-etiqueta">([^<]*)<\/span>/g)].map((m) => m[1]);
  assert.deepEqual(etiquetas, ['TABLERO 1', 'TABLERO 2', 'CONSUMO DE TOKENS · CLAUDE CODE EN ESTE MAC']);
  const pie = /<p class="hm-pie">([^<]*)<\/p>/.exec(HTML)?.[1] ?? '';
  assert.match(pie, /Con el foco en la barra, las teclas 0, 1 y 2/);
  assert.equal(/tecla/i.test(HTML.replace(/<p class="hm-pie">[^<]*<\/p>/, '')), false, 'solo el pie habla de teclas');
});

test('home.html: la lista de módulos del Home es exactamente la esperada (un módulo nuevo o perdido hace fallar este candado)', () => {
  assert.deepEqual(MODULOS, MODULOS_ESPERADOS);
});

test('home.html: la ilustración es un <svg aria-hidden> estático y genérico, sin nombres de sesiones ni datos', () => {
  const svgs = [...HTML.matchAll(/<svg\b([^>]*)>([\s\S]*?)<\/svg>/g)];
  assert.equal(svgs.length, 1);
  assert.match(svgs[0][1], /aria-hidden="true"/);
  assert.match(svgs[0][1], /focusable="false"/);
  const rotulos = [...svgs[0][2].matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
  assert.deepEqual(rotulos, ['Dirección', 'Líder', 'Fábricas']);
  assert.equal(/\d{2,}/.test(rotulos.join(' ')), false);
});

test('home.html: la frase de «Mapa vivo» no lleva el número 25 ni ningún número de proyectos', () => {
  const frase = /<p class="hm-frase">(Todos los proyectos[^<]*)<\/p>/.exec(HTML)?.[1] ?? '';
  assert.equal(frase, 'Todos los proyectos, con su etapa y lo que corre hoy.');
  assert.equal(/\d/.test(frase), false);
});

test('home.html: lista positiva de textos: todo texto visible está en la lista y la lista no tiene sobrantes', () => {
  const textos = [...HTML.matchAll(/>([^<>]+)</g)].map((m) => m[1].trim()).filter((t) => t !== '');
  const fuera = textos.filter((t) => !TEXTOS_PERMITIDOS.has(t));
  assert.deepEqual(fuera, []);
  const vistos = new Set(textos);
  assert.deepEqual([...TEXTOS_PERMITIDOS].filter((t) => !vistos.has(t)), []);
});

test('home.html: la línea de cifras, el pie y los literales prohibidos', () => {
  assert.match(HTML, /<p class="hm-linea"><span id="home-l-decide"><\/span><span class="hm-n" id="home-c-decide"><\/span><span id="home-d-decide"><\/span> · <span id="home-l-trabajando"><\/span><span class="hm-n" id="home-c-trabajando"><\/span><span id="home-d-trabajando"><\/span><\/p>/);
  assert.ok(HTML.includes('Con el foco en la barra, las teclas 0, 1 y 2 abren Inicio, Control de operación y Mapa vivo.'), 'B4 y G3: el pie dice que 0, 1 y 2 funcionan con el foco en la barra');
  assert.equal(/teclas 1 y 2/.test(HTML), false);
  assert.doesNotMatch(HTML, PROHIBIDOS);
  assert.doesNotMatch(CSS, PROHIBIDOS);
});

/** La propiedad vieja del contrato `monitor-1` (camelCase del modelo y snake_case del JSON), armadas por partes. */
const PROPIEDADES_VIEJAS = [['decide', NOMBRE_DUENO].join(''), ['decide', NOMBRE_DUENO.toLowerCase()].join('_')];
const LECTURA = 'contadores.decideDireccion';

/** @param {string} fuente @returns {boolean} true si nombra la propiedad vieja o el nombre del dueño, sea cual sea la forma */
const nombraLoViejo = (fuente) => new RegExp(NOMBRE_DUENO, 'i').test(fuente) || PROPIEDADES_VIEJAS.some((p) => fuente.includes(p));

test('ningún módulo del Home nombra la propiedad vieja del contrato ni el nombre del dueño (ni en comentarios)', () => {
  assert.ok(FUENTES.size >= MODULOS_ESPERADOS.length, 'el candado recorre los módulos del Home');
  for (const [m, fuente] of FUENTES) assert.equal(nombraLoViejo(fuente), false, m);
});

test('home-modelo.mjs lee la cifra de decisiones de contadores.decideDireccion, una sola vez, y la traduce a `decide`', () => {
  const modelo = FUENTES.get('home-modelo.mjs') ?? '';
  assert.equal(modelo.split(LECTURA).length - 1, 1, 'exactamente una lectura');
  assert.ok(modelo.includes(`decide: ${LECTURA},`), 'la lectura la traduce a `decide`');
});

test('mutación del candado: la propiedad vieja (en camelCase o snake_case), o el nombre del dueño, en cualquier módulo del Home hacen saltar el candado', () => {
  const [camel, snake] = PROPIEDADES_VIEJAS;
  const mutaciones = [`const x = contadores.${camel};`, `// la propiedad ${camel}`, `const y = o.contadores.${snake};`, `// ${NOMBRE_DUENO.toUpperCase()} decide`, `const z = '${NOMBRE_DUENO.toLowerCase()}';`];
  for (const [m, fuente] of FUENTES) {
    assert.equal(nombraLoViejo(fuente), false, `${m} limpio`);
    for (const mutacion of mutaciones) assert.equal(nombraLoViejo(`${fuente}\n${mutacion}\n`), true, `${m} con ${mutacion}`);
  }
});

test('home.html: #home-continuar es un enlace oculto de origen, sin href, y las cifras y la lista nacen vacías', () => {
  assert.match(HTML, /<a class="hm-continuar oculto" id="home-continuar"><\/a>/);
  assert.match(HTML, /<ol class="hm-proyectos" id="home-proyectos"><\/ol>/);
  for (const id of IDS_CONTRATO.filter((i) => /home-(?:c|op|n)-/.test(i))) assert.match(HTML, new RegExp(`id="${id}"[^>]*></(?:span|dd)>`), id);
});

test('los módulos del Home no tienen ningún sumidero (innerHTML, estilos desde código, eval, almacenamiento, red ajena...)', () => {
  for (const [m, fuente] of FUENTES) assert.deepEqual(buscarSumideros(`app/${m}`, fuente), [], m);
  assert.deepEqual(buscarSumideros('estilos/home.css', CSS), []);
});

test('candado por mutación: un innerHTML, un .style, un almacenamiento o una red ajena agregados a un módulo del Home saltan', () => {
  const limpio = FUENTES.get('home-pintar.mjs') ?? '';
  for (const sumidero of ['el.innerHTML = x;', 'el.style.left = x;', "el.setAttribute('style', x);", "fetch('https://ajeno.example/x');", "globalThis.localStorage.getItem('k');"]) {
    assert.notDeepEqual(buscarSumideros('app/home-pintar.mjs', `${limpio}\n${sumidero}\n`), [], sumidero);
  }
});

test('todo texto sale de textContent y no hay createTextNode ni asignaciones de texto por otra vía', () => {
  for (const [m, fuente] of FUENTES) {
    assert.equal(/\.(?:innerText|nodeValue|data)\s*=[^=]/.test(fuente), false, `${m}: asigna texto por otra vía`);
    assert.equal(/createTextNode|append\(\s*['"`]/.test(fuente), false, m);
  }
  assert.match(FUENTES.get('home-pintar.mjs') ?? '', /\.textContent = /);
});

test('home-app no importa el almacén del último tablero (llega inyectado) y home-principal solo conecta el navegador', () => {
  const app = FUENTES.get('home-app.mjs') ?? '';
  assert.equal(/ultimo-tablero/.test(app), false);
  assert.match(app, /leerUltimo/);
  const principal = FUENTES.get('home-principal.mjs') ?? '';
  assert.match(principal, /import \{ leerUltimo \} from '\.\/ultimo-tablero\.mjs';/);
  assert.match(principal, /import \{ iniciarHome \} from '\.\/home-app\.mjs';/);
  assert.equal(/\bif\s*\(|\bfor\s*\(|\bwhile\s*\(|\bfunction\b|\blocation\b/.test(principal.replace(/\/\*[\s\S]*?\*\//g, '')), false, 'sin lógica ni navegación');
  assert.ok(principal.split('\n').length < 30);
});

test('el módulo del Home que pinta no navega: ni location, ni window.open, ni history', () => {
  for (const [m, fuente] of FUENTES) assert.equal(/\blocation\b|history\.|\.assign\(|\.replace\(/.test(fuente.replace(/\/\*[\s\S]*?\*\//g, '')), false, m);
});

/** Quita comentarios y textos entre comillas para buscar números. @param {string} f */
const sinTextos = (f) => f.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s;{}(,])\/\/.*$/gm, '$1').replace(/(['"`])(?:\\.|(?!\1).)*\1/g, "''");

test('sin literales de 4 o más cifras en el JS del Home, funciones de menos de 50 líneas y archivos de menos de 800', () => {
  for (const [m, fuente] of FUENTES) {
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

test('los módulos del Home no declaran constantes numéricas en mayúsculas fuera de la lista del esquema (topes-esquema)', () => {
  for (const [m, fuente] of FUENTES) {
    const sueltas = [...fuente.matchAll(/^\s*(?:export\s+)?(?:const|let|var)\s+([A-Z_0-9]+)\s*=\s*\(?\s*-?\d/gm)].map((x) => x[1]).filter((n) => !['TOPE_FILAS', 'MIN_HORA', 'HORAS_DIA'].includes(n));
    assert.deepEqual(sueltas, [], m);
  }
});

test('CSS: sin fuentes, recursos externos ni 100vh/100dvh (la altura la manda la página y la barra), y sin html/body/main globales', () => {
  for (const prohibido of ['@font-face', 'url(', '@import', 'http']) assert.equal(CSS.includes(prohibido), false, prohibido);
  assert.equal(/100d?vh/.test(CSS), false);
  assert.equal(/(^|\n)(?:html|body)\b/.test(CSS), false, 'el body ya lo cubren pagina.css y barra-nav.css (padding por la barra)');
  assert.equal(/padding-top/.test(CSS.replace(/\/\*[\s\S]*?\*\//g, '')), false, 'no duplica el padding de la barra');
});

/** Cuerpos de las reglas cuyo selector es exactamente ese. @param {string} selector @returns {string[]} */
const reglas = (selector) => [...CSS.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)]
  .filter((m) => m[1].trim().split(/\s*,\s*/).includes(selector)).map((m) => m[2].replace(/\s+/g, ' ').trim());

test('CSS: rejilla auto-fit con minmax(min(100%, 420px), 1fr) y una sola columna a 390 px', () => {
  assert.match(reglas('.hm-tarjetas').join(' '), /display: grid;/);
  assert.match(reglas('.hm-tarjetas').join(' '), /grid-template-columns: repeat\(auto-fit, minmax\(min\(100%, 420px\), 1fr\)\);/);
  assert.equal(/min-width:\s*\d+px[^)]*\)\s*\{[^}]*\.hm-tarjetas/.test(CSS), false, 'sin saltos de columna fijos que rompan el celular');
});

test('CSS: tarjeta de radio 20, relleno 28, borde #1c2533; hover con borde turquesa que sube 2 px', () => {
  const t = reglas('.hm-tarjeta').join(' ');
  assert.match(t, /border-radius: 20px;/);
  assert.match(t, /padding: 28px;/);
  assert.match(t, /border: 1px solid #1c2533;/);
  assert.match(t, /position: relative;/);
  const h = reglas('.hm-tarjeta:hover').join(' ');
  assert.match(h, /border-color: var\(--encendido\);/);
  assert.match(h, /transform: translateY\(-2px\);/);
});

test('CSS: con movimiento reducido la tarjeta ni se mueve ni anima', () => {
  const bloque = /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n\}/.exec(CSS)?.[1] ?? '';
  assert.notEqual(bloque, '', 'falta el bloque de movimiento reducido');
  assert.match(bloque, /\.hm-tarjeta\s*\{[^}]*transition:\s*none/);
  assert.match(bloque, /\.hm-tarjeta:hover\s*\{[^}]*transform:\s*none/);
});

test('CSS: enlace estirado con ::after sobre toda la tarjeta y foco visible dibujado en la tarjeta', () => {
  assert.match(reglas('.hm-tarjeta-titulo a::after').join(' '), /content: "";\s*position: absolute;\s*inset: 0;/);
  assert.match(reglas('.hm-tarjeta-titulo a:focus-visible').join(' '), /outline: none;/);
  assert.match(reglas('.hm-tarjeta-titulo a:focus-visible::after').join(' '), /outline: 2px solid #22d3ee;/);
  assert.match(reglas('.hm-continuar:focus-visible').join(' '), /outline: 2px solid #22d3ee;/);
  assert.match(PAGINA_CSS, /:focus-visible\s*\{\s*outline:\s*2px solid #22d3ee/);
});

test('CSS: el main anula el grid horizontal de pagina.css y los enlaces tienen zona táctil de 44 px', () => {
  assert.match(reglas('.hm-main').join(' '), /display: block;/);
  assert.match(reglas('.hm-continuar').join(' '), /min-height: 44px;/);
  assert.match(reglas('.hm-tarjeta-titulo a').join(' '), /display: block;|display: inline-block;|min-height: 44px;/);
  assert.match(reglas('.hm-tarjeta-titulo a::after').join(' '), /inset: 0;/);
});

test('CSS: ningún texto por debajo de 8,5 px (todo font y font-size en rem o px)', () => {
  const declaraciones = [...CSS.matchAll(/font(?:-size)?:\s*([^;}]*)/g)].map((m) => m[1]);
  const tamanos = declaraciones.flatMap((d) => [...d.matchAll(/(\d*\.?\d+)(rem|px)\b/g)].map((m) => Number(m[1]) * (m[2] === 'rem' ? PX_POR_REM : 1)));
  assert.ok(tamanos.length > 10, `${tamanos.length} tamaños`);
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
    ['#e6edf5', '#0b1018'], ['#e6edf5', '#05070b'], ['#8b99ad', '#0b1018'], ['#8b99ad', '#05070b'],
    ['#3fe0cf', '#0b1018'], ['#3fe0cf', '#05070b'], ['#b197fc', '#0b1018'], ['#f4ad3d', '#0b1018'],
    ['#22d3ee', '#0b1018'], ['#f59e0b', '#0b1018'], ['#22c55e', '#0b1018'], ['#3fe0cf', '#163a3a'],
  ];
  for (const [t, f] of pares) assert.ok(contraste(t, f) >= CONTRASTE_MINIMO, `${t} sobre ${f}: ${contraste(t, f).toFixed(2)}`);
  for (const [t] of pares) assert.ok(CSS.toLowerCase().includes(t) || PAGINA_CSS.toLowerCase().includes(t), `${t} está en las hojas`);
});

test('CSS: todo color de texto que home.css escribe en hex está en la lista de pares probados', () => {
  const probados = new Set(['#e6edf5', '#8b99ad', '#3fe0cf', '#b197fc', '#f4ad3d', '#22d3ee', '#f59e0b', '#22c55e', '#1c2533', '#0b1018', '#05070b', '#163a3a', '#5b6576', '#1f7a45', '#fff', '#ffffff']);
  const colores = [...CSS.matchAll(/(?<![\w-])color:\s*(#[0-9a-fA-F]{3,6})\b/g)].map((m) => m[1].toLowerCase());
  assert.ok(colores.length > 5);
  for (const c of colores) assert.ok(probados.has(c), c);
});

test('CSS: cada clase hm-* que usa el HTML o que el código puede poner tiene regla en home.css', () => {
  const usadas = new Set([...HTML.matchAll(/class="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/)).filter((c) => c.startsWith('hm-')));
  for (const c of CLASES_HOME) if (c.startsWith('hm-')) usadas.add(c);
  const sinRegla = [...usadas].filter((c) => !new RegExp(`\\.${c}(?![\\w-])`).test(CSS));
  assert.deepEqual(sinRegla, []);
});

test('CSS: las clases del código son una lista cerrada y la fecha va en mono turquesa', () => {
  assert.equal(Array.isArray(CLASES_HOME) && Object.isFrozen(CLASES_HOME), true);
  assert.ok([...CLASES_HOME].every((c) => c === 'oculto' || c.startsWith('hm-')));
  assert.match(reglas('.hm-fecha').join(' '), /color: var\(--encendido\);/);
  assert.match(reglas('.hm-fecha').join(' '), /font: [^;]*var\(--fuente-mono\)/);
});

test('B7 · cada <article> de tarjeta se nombra con aria-labelledby apuntando al id de su <h2>', () => {
  const articulos = [...HTML.matchAll(/<article class="hm-tarjeta(?: hm-tokens)?" aria-labelledby="([^"]+)">([\s\S]*?)<\/article>/g)];
  assert.deepEqual(articulos.map((a) => a[1]), ['home-t-operacion', 'home-t-mapa', 'home-t-tokens']);
  for (const [, id, cuerpo] of articulos) assert.match(cuerpo, new RegExp(`<h2 class="hm-tarjeta-titulo" id="${id}">`));
  assert.equal((HTML.match(/<article\b/g) ?? []).length, 3);
});

test('M2 · el enlace «Saltar al contenido» es lo PRIMERO de body y apunta a <main id="principal" tabindex="-1">', () => {
  assert.match(HTML, /<body>\n<a class="saltar" href="#principal">Saltar al contenido<\/a>\n<noscript>/);
  assert.equal((HTML.match(/<main\b/g) ?? []).length, 1);
  assert.match(HTML, /<main class="hm-main" id="principal" tabindex="-1">/);
  assert.equal((HTML.match(/id="principal"/g) ?? []).length, 1);
});

test('M3 · hay una region role="status" con la clase .sr (#home-estado), vacia de origen y sin aria-live propio', () => {
  assert.match(HTML, /<div class="sr" id="home-estado" role="status"><\/div>/);
  assert.equal(/aria-live/.test(HTML), false, 'el rol status ya es polite; no se duplica');
});

test('B1 · la fecha ya no lleva role="timer"', () => {
  assert.match(HTML, /<p class="hm-fecha" id="home-fecha"><\/p>/);
  assert.equal(/role="timer"/.test(HTML), false);
});

test('M5 · el titulo del proyecto no se trunca: sin elipsis ni nowrap, salta de linea; bajo 480 px la pildora baja a una segunda linea', () => {
  const titulo = reglas('.hm-titulo').join(' ');
  assert.equal(/text-overflow|white-space: nowrap|overflow: hidden/.test(titulo), false, titulo);
  assert.match(titulo, /overflow-wrap: anywhere;/);
  const base = reglas('.hm-fila').join(' ');
  assert.match(base, /grid-template-columns: auto minmax\(0, 1fr\);/);
  assert.match(reglas('.hm-pil').join(' '), /grid-column: 1 \/ -1;|justify-self: start;/);
  assert.match(CSS, /@media \(min-width: 480px\) \{[^@]*\.hm-fila \{ grid-template-columns: auto minmax\(0, 1fr\) auto; \}[^@]*\.hm-pil \{ grid-column: auto; justify-self: auto; \}/);
});

test('M4 · la linea: las cifras (.hm-n) en negrita y los rotulos en normal; «sin dato» pierde la negrita', () => {
  assert.match(reglas('.hm-linea .hm-n').join(' '), /font-weight: 700;/);
  assert.equal(reglas('.hm-linea span').length, 0, 'ya no se pone negrita a todos los span');
  assert.match(reglas('.hm-linea .hm-sd').join(' '), /font-weight: 400;/);
});
