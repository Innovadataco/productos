// @ts-check
/**
 * monitor-6, aviso y recuperacion de la pagina del Mapa vivo (DOM falso, ciclo real de lectura):
 *  - un `monitor.json` de OTRO esquema (monitor-5) o que no valida muestra un aviso visible y claro («esquema distinto»);
 *    sus datos NO se pintan (ni mezclados con los del monitor-6 valido);
 *  - la pagina se recupera SOLA en la siguiente lectura cuando llega un monitor-6 valido: el aviso desaparece y se pintan los datos, sin recargar.
 * Datos inventados: el monitor sale del fixture ficticio, cambiado en memoria.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { iniciarMonitor, AVISO_LECTURA } from '../../sitio/app/monitor-app.mjs';
import { MONITOR_VERSION } from '../../sitio/esquema/monitor-esquema.mjs';
import { crearDocMonitor } from './monitor-doc.mjs';

const TEXTO = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const ESQUEMA_VIEJO = 'monitor-5';
const MARCA_VIEJA = 'Marca del esquema viejo';
const MARCA_NUEVA = 'Marca del segundo monitor valido';

/** @param {(o: any) => void} [mutar] @returns {string} */
const cuerpoCon = (mutar) => { const o = JSON.parse(TEXTO); mutar?.(o); return JSON.stringify(o); };
/** monitor-5 inventado: otro esquema y un titulo propio para detectar que no se pinta. */
const cuerpoViejo = () => cuerpoCon((o) => { o.esquema = ESQUEMA_VIEJO; o.proyectos[4].titulo = MARCA_VIEJA; });
const cuerpoValido = (/** @type {string} */ titulo) => cuerpoCon((o) => { o.proyectos[4].titulo = titulo; });

/** @param {string} primero */
function montar(primero) {
  const d = crearDocMonitor();
  const e = { cuerpo: primero, pedidas: 0 };
  const { ciclo } = iniciarMonitor({
    doc: d.doc,
    pedir: async () => { e.pedidas += 1; const cuerpo = e.cuerpo; return { ok: true, status: 200, headers: { get: () => null }, text: async () => cuerpo }; },
    unaVez: () => () => {},
  });
  return { d, e, ciclo };
}

/** Pide otra lectura (la del intervalo) y espera a que termine. @param {any} c @param {string} cuerpo */
async function leerOtra(c, cuerpo) {
  c.e.cuerpo = cuerpo;
  await c.ciclo.leer();
  await c.ciclo.espera();
}

/** @param {any} d */
const aviso = (d) => d.el('mv-aviso');
/** @param {any} d */
const avisoVisible = (d) => !aviso(d).classes.has('oculto');
/** Todo el texto de la zona de datos (recorrido, tablero y selector), para buscar rastros. @param {any} d */
const textoDeDatos = (d) => [d.el('mv-filas').todoElTexto(), d.el('mv-bandas').todoElTexto(), d.el('mv-filtro').todoElTexto()].join('\n');

test('secuencia monitor-6 valido -> monitor-5 -> monitor-6: el aviso sale con «esquema distinto», no se pintan los datos del monitor-5 y la pagina se recupera sola', async () => {
  const c = montar(cuerpoValido('Primer titulo valido'));
  await c.ciclo.espera();
  assert.equal(avisoVisible(c.d), false, 'con un monitor-6 valido no hay aviso');
  assert.equal(c.d.el('mv-filas').hijos.length, 5);
  assert.match(textoDeDatos(c.d), /Primer titulo valido/);

  await leerOtra(c, cuerpoViejo());
  assert.equal(avisoVisible(c.d), true, 'el aviso se ve');
  assert.equal(aviso(c.d).classes.has('mv-error'), true);
  assert.match(aviso(c.d).textContent, /esquema distinto/i, 'el aviso dice por que');
  assert.equal(aviso(c.d).textContent.includes(MONITOR_VERSION), true, 'dice cual es el esquema que la pagina lee');
  assert.doesNotMatch(textoDeDatos(c.d), new RegExp(MARCA_VIEJA), 'ningun dato del monitor-5 se pinta');
  assert.doesNotMatch(c.d.el('mv-vivo').textContent + aviso(c.d).textContent, new RegExp(MARCA_VIEJA));

  await leerOtra(c, cuerpoValido(MARCA_NUEVA));
  assert.equal(avisoVisible(c.d), false, 'el aviso desaparece en la siguiente lectura valida');
  assert.equal(aviso(c.d).classes.has('mv-error'), false);
  assert.match(textoDeDatos(c.d), new RegExp(MARCA_NUEVA), 'se pintan los datos del monitor-6 nuevo');
  assert.doesNotMatch(textoDeDatos(c.d), /Primer titulo valido/, 'el titulo viejo se reemplazo');
  assert.equal(c.d.el('mv-filas').hijos.length, 5);
});

test('la pagina abre con un monitor-5 en disco: aviso visible, sin «Cargando» ni datos, y se recupera sola cuando llega el monitor-6', async () => {
  const c = montar(cuerpoViejo());
  await c.ciclo.espera();
  assert.equal(avisoVisible(c.d), true);
  assert.match(aviso(c.d).textContent, /esquema distinto/i);
  assert.equal(c.d.el('mv-cargando').classes.has('oculto'), true, 'no sigue diciendo «Cargando el monitor…» (ya se sabe que pasa)');
  assert.equal(c.d.el('mv-filas').hijos.length, 0, 'ninguna fila del monitor-5');
  assert.equal(c.d.el('mv-bandas').conClase('mv-pastilla').length, 0, 'ninguna pastilla del monitor-5');
  assert.doesNotMatch(textoDeDatos(c.d), new RegExp(MARCA_VIEJA));

  await leerOtra(c, cuerpoValido(MARCA_NUEVA));
  assert.equal(avisoVisible(c.d), false);
  assert.equal(c.d.el('mv-filas').hijos.length, 5);
  assert.match(textoDeDatos(c.d), new RegExp(MARCA_NUEVA));
  assert.equal(c.d.doc.body.classList.contains('mv-cargando'), false);
});

test('el monitor-5 persistente se vuelve a avisar en cada lectura y el aviso no se duplica ni se acumula', async () => {
  const c = montar(cuerpoViejo());
  await c.ciclo.espera();
  for (let i = 0; i < 3; i += 1) await leerOtra(c, cuerpoViejo());
  assert.equal(avisoVisible(c.d), true);
  assert.match(aviso(c.d).textContent, /esquema distinto/i);
  assert.equal(aviso(c.d).hijos.length, 0, 'el aviso es un solo texto');
  assert.equal(c.e.pedidas, 4);
});

test('un monitor que no valida (no es JSON, esquema roto, sin proyectos) avisa tambien y se recupera con el siguiente valido', async () => {
  const rotos = ['{"esquema": "monitor-6", ', 'no es json', cuerpoCon((o) => { delete o.proyectos; }), cuerpoCon((o) => { o.esquema = 7; }), ''];
  for (const roto of rotos) {
    const c = montar(cuerpoValido('Titulo antes de romper'));
    await c.ciclo.espera();
    await leerOtra(c, roto);
    assert.equal(avisoVisible(c.d), true, `aviso con ${JSON.stringify(roto.slice(0, 24))}`);
    assert.equal(aviso(c.d).classes.has('mv-error'), true);
    assert.notEqual(aviso(c.d).textContent.trim(), '');
    await leerOtra(c, cuerpoValido(MARCA_NUEVA));
    assert.equal(avisoVisible(c.d), false, `se recupera tras ${JSON.stringify(roto.slice(0, 24))}`);
    assert.match(textoDeDatos(c.d), new RegExp(MARCA_NUEVA));
  }
});

test('el aviso de esquema distinto es propio: no es el aviso generico de lectura fallida, que sigue igual para HTTP y red', async () => {
  const c = montar(cuerpoViejo());
  await c.ciclo.espera();
  assert.notEqual(aviso(c.d).textContent, AVISO_LECTURA);
  const d = crearDocMonitor();
  const { ciclo } = iniciarMonitor({ doc: d.doc, pedir: async () => ({ ok: false, status: 500, headers: { get: () => null }, text: async () => '' }), unaVez: () => () => {} });
  await ciclo.espera();
  assert.equal(d.el('mv-aviso').textContent, AVISO_LECTURA);
  assert.equal(d.el('mv-aviso').classes.has('oculto'), false);
});

test('el aviso es texto: nada del monitor-5 entra por HTML (el documento falso lanza ante innerHTML) y un esquema hostil no se pinta', async () => {
  const hostil = cuerpoCon((o) => { o.esquema = '<img src=x onerror=alert(1)>'; });
  const c = montar(hostil);
  await c.ciclo.espera();
  assert.equal(avisoVisible(c.d), true);
  assert.doesNotMatch(aviso(c.d).textContent, /<img|onerror/);
  assert.doesNotMatch(c.d.escrituras.join('\n'), /<img|onerror/);
});
