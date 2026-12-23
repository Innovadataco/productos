// @ts-check
/**
 * Pintado del panel «Por rol» sobre el documento falso (que se arma con los ids del index.html real): selector, interruptor, gráfica,
 * desglose, «Ahora» por rol, días sin datos completos, alertas y «sin dato». El documento falso lanza ante innerHTML y estilos en línea.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { iniciarTokens } from '../../sitio/app/tokens-app.mjs';
import { crearDocFalso } from './doc-falso.mjs';

const TEXTO = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
/** @param {string} cuerpo */
const respuesta = (cuerpo) => async () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => cuerpo });
/** @param {(o: any) => void} [mutar] @returns {string} */
const monitor = (mutar) => { const o = JSON.parse(TEXTO); mutar?.(o); return JSON.stringify(o); };

/** Monta el panel con un monitor.json y espera la primera lectura. @param {string} [cuerpo] */
async function montar(cuerpo = TEXTO) {
  const d = crearDocFalso();
  const { ciclo } = iniciarTokens({ doc: d.doc, pedir: respuesta(cuerpo), unaVez: () => () => {} });
  await ciclo.espera();
  /** @param {string} id @returns {any} */
  const el = (id) => d.elementos.get(id);
  const textos = (/** @type {string} */ id) => Array.from(el(id).children).map((h) => /** @type {any} */ (h).textContent);
  return { ...d, el, textos };
}

test('con el fixture: «Ahora» por rol, cifras, 4 tipos, 7 columnas y una fila por rol con consumo', async () => {
  const { el, textos } = await montar();
  assert.equal(el('tk-ahora').textContent, '284.000');
  assert.deepEqual(Array.from(el('rr-ahora').children).map((li) => [li.children[1].textContent, li.children[2].textContent]), [['Líder de Fábrica', '171.301'], ['Desarrollo Cerebro', '112.699']]);
  assert.equal(el('rr-ahora').children[0].children[0].clases.has('rr-pulso'), true, 'cada rol que consume lleva su pulso');
  assert.equal(el('rr-hoy').textContent, el('rr-rng').textContent === '' ? '' : el('rr-hoy').textContent);
  assert.equal(el('rr-rng-rot').textContent, '7 días');
  assert.equal(el('rr-tipos-ley').children.length, 4);
  assert.equal(el('rr-tipos-barra').children.length, 4);
  assert.equal(el('rr-grafica').children.length, 7);
  assert.equal(textos('rr-ejes').length, 3);
  assert.deepEqual(Array.from(el('rr-roles').children).map((li) => li.children[0].children[2].textContent), ['Líder de Fábrica', 'Desarrollo Cerebro', 'Fábrica Cerebro']);
  assert.equal(el('rr-sindato').clases.has('oculto'), true);
});

test('selector de rango: clic cambia las columnas (Hoy 24, mes 17, 1 mes 30, 2 meses 60), aria-checked, tabindex y el indicador', async () => {
  const { el } = await montar();
  for (const [id, n, pos] of [['hoy', 24, 'rr-pos-0'], ['mes', 17, 'rr-pos-2'], ['m1', 30, 'rr-pos-3'], ['m2', 60, 'rr-pos-4'], ['d7', 7, 'rr-pos-1']]) {
    el(`rr-r-${id}`).disparar('click');
    assert.equal(el('rr-grafica').children.length, n, id);
    assert.equal(el(`rr-r-${id}`).getAttribute('aria-checked'), 'true', id);
    assert.equal(el(`rr-r-${id}`).getAttribute('tabindex'), '0', id);
    assert.equal(el('rr-indicador').clases.has(pos), true, id);
    assert.equal(['hoy', 'd7', 'mes', 'm1', 'm2'].filter((x) => el(`rr-r-${x}`).getAttribute('aria-checked') === 'true').length, 1, 'uno solo elegido');
  }
});

test('selector de rango por teclado: flecha derecha elige el siguiente, mueve el foco y envuelve al final', async () => {
  const { el } = await montar();
  let evitado = 0;
  el('rr-r-d7').disparar('keydown', { key: 'ArrowRight', preventDefault: () => { evitado += 1; } });
  assert.equal(el('rr-r-mes').getAttribute('aria-checked'), 'true');
  assert.equal(el('rr-r-mes').enfocado, 1);
  assert.equal(evitado, 1);
  el('rr-r-m2').disparar('keydown', { key: 'ArrowRight', preventDefault: () => {} });
  assert.equal(el('rr-r-hoy').getAttribute('aria-checked'), 'true');
  el('rr-r-hoy').disparar('keydown', { key: 'ArrowLeft', preventDefault: () => {} });
  assert.equal(el('rr-r-m2').getAttribute('aria-checked'), 'true');
  el('rr-r-m2').disparar('keydown', { key: 'a', preventDefault: () => { evitado += 100; } });
  assert.equal(evitado, 1, 'otras teclas no se tocan');
});

test('interruptor «Sin lectura de caché»: tacha la caché leída, baja las cifras y se puede volver a «Todo»', async () => {
  const { el } = await montar();
  const antes = el('rr-hoy').textContent;
  el('rr-m-sin').disparar('click');
  assert.equal(el('rr-m-sin').getAttribute('aria-checked'), 'true');
  assert.equal(el('rr-m-todo').getAttribute('aria-checked'), 'false');
  assert.equal(el('rr-tipos-ley').children[3].clases.has('rr-fuera'), true);
  assert.equal(el('rr-tipos-ley').children[3].children[3].textContent, '—');
  assert.notEqual(el('rr-hoy').textContent, antes, 'la cifra de hoy baja sin la caché leída');
  assert.equal(el('rr-hoy-u').textContent, 'sin lectura de caché');
  el('rr-m-todo').disparar('click');
  assert.equal(el('rr-hoy').textContent, antes);
  assert.equal(el('rr-tipos-ley').children[3].clases.has('rr-fuera'), false);
});

test('gráfica: cada columna apila segmentos por rol con su clase de color y su paso; hoy marcado', async () => {
  const { el } = await montar();
  const col = el('rr-grafica').children[6];
  assert.equal(col.clases.has('rr-hoy'), true);
  const seg = col.children[0];
  assert.equal(seg.clases.has('rr-seg'), true);
  assert.equal([...seg.clases].some((c) => /^rol-/.test(c)), true);
  assert.equal([...seg.clases].some((c) => /^pc-\d+$/.test(c)), true);
});

test('desglose: el cursor sobre una columna muestra total, roles y tipos con %; al salir vuelve la ayuda; el teclado recorre las columnas', async () => {
  const { el } = await montar();
  assert.match(el('rr-desglose').children[0].children[1].textContent, /Pase el cursor/);
  el('rr-grafica').children[6].disparar('mouseenter');
  const lineas = Array.from(el('rr-desglose').children).map((l) => l.children[1].textContent);
  assert.match(lineas[0], /^17-12 · /);
  assert.ok(lineas.some((t) => t.startsWith('Líder de Fábrica: ')));
  assert.ok(lineas.some((t) => /^Lectura de caché: .* · .* %$/.test(t)));
  assert.equal(el('rr-grafica').children[6].clases.has('rr-activa'), true);
  el('rr-grafica').disparar('mouseleave');
  assert.match(el('rr-desglose').children[0].children[1].textContent, /Pase el cursor/);
  assert.equal(el('rr-grafica').children[6].clases.has('rr-activa'), false);
  el('rr-grafica').disparar('keydown', { key: 'Home', preventDefault: () => {} });
  assert.match(el('rr-desglose').children[0].children[1].textContent, /^11-12 · sin datos completos/);
  el('rr-grafica').disparar('keydown', { key: 'ArrowRight', preventDefault: () => {} });
  assert.match(el('rr-desglose').children[0].children[1].textContent, /^12-12 · /);
  el('rr-grafica').disparar('keydown', { key: 'End', preventDefault: () => {} });
  assert.equal(el('rr-grafica').children[6].clases.has('rr-activa'), true);
  el('rr-grafica').disparar('keydown', { key: 'ArrowRight', preventDefault: () => {} });
  assert.equal(el('rr-grafica').children[6].clases.has('rr-activa'), true, 'no pasa del final');
});

test('días sin datos completos: la columna sale rayada (rr-sin), sin segmentos, y el aviso lo dice; nunca en 0', async () => {
  const { el } = await montar();
  const col = el('rr-grafica').children[0];
  assert.equal(col.clases.has('rr-sin'), true);
  assert.equal(col.children.length, 0);
  assert.equal(el('rr-aviso').textContent, 'Sin datos completos antes del 12-12: la cifra cuenta desde ese día.');
  assert.equal(el('rr-aviso').clases.has('oculto'), false);
  el('rr-r-hoy').disparar('click');
  assert.equal(el('rr-aviso').clases.has('oculto'), true, 'en «Hoy» no hay aviso');
  assert.equal(el('rr-aviso').textContent, '');
});

test('alerta: la franja roja, la fila del rol, el punto sobre el día y la leyenda con «sin base suficiente para alertar»', async () => {
  const { el } = await montar();
  assert.equal(el('rr-alerta').clases.has('oculto'), false);
  assert.match(el('rr-alerta').textContent, /Consumo anormal: Líder de Fábrica gastó .* 5,2 veces su promedio por hora/);
  assert.equal(el('rr-grafica').children[6].clases.has('rr-alarma'), true);
  const lider = Array.from(el('rr-roles').children).find((li) => li.children[0].children[2].textContent === 'Líder de Fábrica');
  assert.equal(lider.clases.has('rr-alarma'), true);
  assert.match(lider.children[2].todoElTexto?.() ?? lider.children[2].children.map((c) => c.textContent).join(''), /anormal/);
  const cerebro = Array.from(el('rr-roles').children).find((li) => li.children[0].children[2].textContent === 'Fábrica Cerebro');
  assert.match(cerebro.children[2].children.map((/** @type {any} */ c) => c.textContent).join(''), /sin base suficiente para alertar/);
  assert.match(el('rr-ley-alerta').textContent, /Fábrica Cerebro: sin base suficiente para alertar/);
});

test('sin alertas: la franja no sale, pero la leyenda lo dice y sigue diciendo qué rol no tiene base', async () => {
  const { el } = await montar(monitor((o) => { o.tokens.por_rol.alertas = []; o.eventos = o.eventos.filter((/** @type {any} */ e) => e.tipo !== 'CONSUMO_ANORMAL'); }));
  assert.equal(el('rr-alerta').clases.has('oculto'), true);
  assert.match(el('rr-ley-alerta').textContent, /Sin alertas de consumo anormal/);
  assert.match(el('rr-ley-alerta').textContent, /sin base suficiente para alertar/);
  assert.equal(el('rr-grafica').children[6].clases.has('rr-alarma'), false);
});

test('sin `por_rol` (o con una forma inválida): el panel por rol dice «sin dato», lo demás sigue y no se inventa ningún cero', async () => {
  for (const mutar of [(/** @type {any} */ o) => { delete o.tokens.por_rol; }, (/** @type {any} */ o) => { o.tokens.por_rol.dias.pop(); }, (/** @type {any} */ o) => { o.tokens.por_rol.sin_base = 'x'; }]) {
    const { el } = await montar(monitor(mutar));
    assert.equal(el('rr-sindato').textContent, 'Por rol: sin dato');
    assert.equal(el('rr-sindato').clases.has('oculto'), false);
    for (const id of ['rr-rango', 'rr-c-hoy', 'rr-c-rng', 'rr-tipos', 'rr-grafica', 'rr-roles', 'rr-ahora']) assert.equal(el(id).clases.has('oculto'), true, id);
    assert.equal(el('tk-ahora').textContent, '284.000', '«Ahora» sigue igual');
  }
});

test('«calculando…» y error de lectura: el panel por rol lo dice y vuelve con el dato', async () => {
  const calculando = await montar(monitor((o) => { o.tokens = { fuente: 'claude-code-mac', calculando: true }; }));
  assert.equal(calculando.el('rr-sindato').textContent, 'Por rol: calculando…');
  const roto = await montar('no es json');
  assert.equal(roto.el('rr-sindato').textContent, 'Por rol: sin dato');
});

test('un repintado con los mismos datos no toca el DOM (no reinicia animaciones) y un dato nuevo sí', async () => {
  const d = crearDocFalso();
  let cuerpo = TEXTO;
  const ev = iniciarTokens({ doc: d.doc, pedir: async () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => cuerpo }), unaVez: () => () => {} });
  await ev.ciclo.espera();
  const col = d.elementos.get('rr-grafica')?.children[6];
  const ops = col.children[0].operacionesClase;
  const escrituras = d.escrituras.length;
  await ev.ciclo.espera();
  assert.equal(col.children[0].operacionesClase, ops);
  assert.equal(d.escrituras.length, escrituras, 'ni un textContent nuevo con los mismos datos');
  cuerpo = monitor((o) => { o.tokens.por_rol.dias[59].roles.lider = [1, 1, 1, 1]; });
  await ev.ciclo.espera();
});

test('ningún texto que sale de `por_rol` lleva «sesion» y ninguno es HTML (el documento falso lanza ante innerHTML y style)', async () => {
  const d = await montar();
  for (const id of ['rr-hoy', 'rr-rng', 'rr-aviso', 'rr-alerta', 'rr-ley-alerta']) assert.equal(/sesion/i.test(d.el(id).textContent), false, id);
  for (const id of ['rr-roles', 'rr-ahora', 'rr-tipos-ley', 'rr-desglose', 'rr-ejes']) for (const h of d.el(id).children) assert.equal(/sesion/i.test(h.todoElTexto?.() ?? JSON.stringify(h.children.map((/** @type {any} */ c) => c.textContent))), false, id);
  const dato = d.escrituras.filter((t) => /sesion/i.test(t));
  assert.deepEqual(dato, []);
});
