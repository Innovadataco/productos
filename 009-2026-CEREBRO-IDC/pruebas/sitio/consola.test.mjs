// @ts-check
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { armarVista } from '../../sitio/app/vista.mjs';

const RUTA_FOTO = new URL('./foto-pagina.ficticio.json', import.meta.url);
const AHORA = Date.UTC(2026, 11, 17, 15, 22, 0);

/** @returns {any} */
const foto = () => JSON.parse(readFileSync(RUTA_FOTO, 'utf8'));

/** Evento con todas las claves y los nulos por omisión. @param {Record<string, unknown>} p */
const evento = (p) => ({ hora: '10:00', tipo: 'ODIN_SYNC', de: 'bandeja', para: 'github', repo: null, producto: null, cantidad: null, texto: null, detalle: null, herramienta: null, objetivo: null, para_nombre: null, ...p });

/**
 * Arma la vista de la foto ficticia con otros eventos.
 * @param {any[]} eventos
 * @returns {any}
 */
function vistaConEventos(eventos) {
  const f = foto();
  f.eventos = eventos;
  const v = armarVista(f, AHORA);
  assert.equal(v.ok, true);
  return v;
}

/** @param {any} v */
const filas = (v) => v.consola.filas.map((/** @type {any} */ r) => [r.hora, r.etiqueta, r.color, r.frase]);

test('consola de la foto ficticia: las 8 filas, en el orden de la foto, con sus tipos nuevos', () => {
  const v = armarVista(foto(), AHORA);
  assert.deepEqual(filas(v), [
    ['10:20', 'HACE', 'c-cian', 'Desarrollo Cerebro'],
    ['10:15', 'COMMIT', 'c-verde', '2 commits nuevos en el repo de código · Cerebro IDC'],
    ['10:12', 'SESIÓN', 'c-violeta', 'Líder de Fábrica → Fábrica Cerebro'],
    ['10:07', 'ODIN-SYNC', 'c-verde', 'odin-sync sube ODIN a GitHub'],
    ['10:01', 'CIERRE', 'c-gris-claro', 'Se cierra un mensaje de CEO IDC para Líder de Fábrica'],
    ['09:58', 'MENSAJE', 'c-cian', 'CEO IDC → Líder de Fábrica · mensaje nuevo en la BANDEJA'],
    ['09:40', 'RECUPERA', 'c-verde', 'BI · responde de nuevo'],
    ['09:30', 'LLAMADA', 'c-ambar', 'Desarrollo Inv → VPS · ssh'],
  ]);
  assert.equal(v.consola.sinEventos, null);
});

test('consola: la vista está congelada, filas incluidas', () => {
  const v = armarVista(foto(), AHORA);
  assert.ok(Object.isFrozen(v.consola));
  assert.ok(Object.isFrozen(v.consola.filas));
  assert.ok(Object.isFrozen(v.consola.filas[0]));
});

test('MENSAJE con y sin origen', () => {
  const v = vistaConEventos([
    evento({ tipo: 'MENSAJE', de: 'fabrica_pi', para: 'lider' }),
    evento({ tipo: 'MENSAJE', de: null, para: 'lider' }),
  ]);
  assert.deepEqual(filas(v).map((/** @type {any[]} */ r) => [r[1], r[2], r[3]]), [
    ['MENSAJE', 'c-cian', 'Fábrica PI → Líder de Fábrica · mensaje nuevo en la BANDEJA'],
    ['MENSAJE', 'c-cian', 'Mensaje nuevo para Líder de Fábrica en la BANDEJA'],
  ]);
});

test('CIERRE con y sin origen', () => {
  const v = vistaConEventos([
    evento({ tipo: 'CIERRE', de: 'desarrollo_pi', para: 'fabrica_pi' }),
    evento({ tipo: 'CIERRE', de: null, para: 'fabrica_pi' }),
  ]);
  assert.deepEqual(filas(v).map((/** @type {any[]} */ r) => [r[1], r[2], r[3]]), [
    ['CIERRE', 'c-gris-claro', 'Se cierra un mensaje de Desarrollo PI para Fábrica PI'],
    ['CIERRE', 'c-gris-claro', 'Se cierra un mensaje para Fábrica PI'],
  ]);
});

test('MENSAJE y CIERRE: cada uno de los 8 roles se escribe con su nombre de FORMA §6', () => {
  const nombres = [
    ['ceo_idc', 'CEO IDC'], ['lider', 'Líder de Fábrica'], ['fabrica_pi', 'Fábrica PI'], ['desarrollo_pi', 'Desarrollo PI'],
    ['fabrica_inv', 'Fábrica Inv'], ['desarrollo_inv', 'Desarrollo Inv'], ['fabrica_cerebro', 'Fábrica Cerebro'], ['desarrollo_cerebro', 'Desarrollo Cerebro'],
  ];
  for (const [id, nombre] of nombres) {
    const v = vistaConEventos([evento({ tipo: 'MENSAJE', de: id, para: id }), evento({ tipo: 'CIERRE', de: id, para: id })]);
    assert.equal(v.consola.filas[0].frase, `${nombre} → ${nombre} · mensaje nuevo en la BANDEJA`, id);
    assert.equal(v.consola.filas[1].frase, `Se cierra un mensaje de ${nombre} para ${nombre}`, id);
  }
});

test('COMMIT: 1 commit en singular, n en plural, con y sin producto', () => {
  const base = { tipo: 'COMMIT', de: 'desarrollo_inv', para: 'github', repo: 'gestion' };
  const v = vistaConEventos([
    evento({ ...base, cantidad: 1, producto: null }),
    evento({ ...base, cantidad: 1, producto: 'inversiones' }),
    evento({ ...base, cantidad: 7, producto: null }),
    evento({ ...base, cantidad: 99, producto: 'piweb' }),
  ]);
  assert.deepEqual(filas(v).map((/** @type {any[]} */ r) => r[3]), [
    '1 commit nuevo en la gestión',
    '1 commit nuevo en la gestión · Inversiones',
    '7 commits nuevos en la gestión',
    '99 commits nuevos en la gestión · piweb',
  ]);
  assert.ok(filas(v).every((/** @type {any[]} */ r) => r[1] === 'COMMIT' && r[2] === 'c-verde'));
});

test('COMMIT: cada repo se escribe con su frase de FORMA §6', () => {
  const frases = [['codigo', 'el repo de código'], ['gestion', 'la gestión'], ['odin', 'ODIN']];
  for (const [repo, frase] of frases) {
    const v = vistaConEventos([evento({ tipo: 'COMMIT', de: null, para: 'github', repo, cantidad: 3 })]);
    assert.equal(v.consola.filas[0].frase, `3 commits nuevos en ${frase}`, repo);
  }
});

test('COMMIT: cada producto se escribe con su nombre de FORMA §6', () => {
  const nombres = [['pi', 'PI'], ['bi', 'BI'], ['piweb', 'piweb'], ['inversiones', 'Inversiones'], ['cerebro', 'Cerebro IDC']];
  for (const [producto, nombre] of nombres) {
    const v = vistaConEventos([evento({ tipo: 'COMMIT', de: null, para: 'github', repo: 'codigo', producto, cantidad: 2 })]);
    assert.equal(v.consola.filas[0].frase, `2 commits nuevos en el repo de código · ${nombre}`, producto);
  }
});

test('ODIN_SYNC, CAIDA y RECUPERA: etiqueta, color y frase', () => {
  const v = vistaConEventos([
    evento({ hora: '11:11', tipo: 'ODIN_SYNC', de: 'bandeja', para: 'github' }),
    evento({ hora: '08:05', tipo: 'CAIDA', de: null, para: 'produccion', producto: 'pi' }),
    evento({ hora: '00:00', tipo: 'RECUPERA', de: null, para: 'produccion', producto: 'inversiones' }),
  ]);
  assert.deepEqual(filas(v), [
    ['11:11', 'ODIN-SYNC', 'c-verde', 'odin-sync sube ODIN a GitHub'],
    ['08:05', 'CAÍDA', 'c-rojo', 'PI · no responde'],
    ['00:00', 'RECUPERA', 'c-verde', 'Inversiones · responde de nuevo'],
  ]);
});

test('CAIDA y RECUPERA llevan «vigía» como texto de la fila (quién lo detectó) sin cambiar su frase', () => {
  const v = vistaConEventos([
    evento({ hora: '08:05', tipo: 'CAIDA', de: null, para: 'produccion', producto: 'pi' }),
    evento({ hora: '00:00', tipo: 'RECUPERA', de: null, para: 'produccion', producto: 'inversiones' }),
  ]);
  assert.deepEqual(v.consola.filas.map((/** @type {any} */ r) => [r.frase, r.texto]), [['PI · no responde', 'vigía'], ['Inversiones · responde de nuevo', 'vigía']]);
});

test('la consola lleva todos los eventos de la foto (la página muestra 8 y desplaza el resto)', () => {
  const horas = ['10:08', '10:07', '10:06', '10:05', '10:04', '10:03', '10:02', '10:01', '10:00'];
  const v = vistaConEventos(horas.map((hora) => evento({ hora })));
  assert.deepEqual(v.consola.filas.map((/** @type {any} */ r) => r.hora), horas);
});

test('privacidad: el texto de sesión de una fila (texto, detalle, con saltos y etiquetas) nunca se pinta: la fila trae solo hora, tipo y frase cerrada', () => {
  const largo = `${'a'.repeat(200)}\nsegunda <img src=x onerror=alert(1)>`;
  const v = vistaConEventos([evento({ tipo: 'MENSAJE', de: 'lider', para: 'fabrica_pi', texto: largo, detalle: 'cuerpo\tcon "comillas"' })]);
  const fila = v.consola.filas[0];
  assert.deepEqual([fila.hora, fila.etiqueta, fila.frase], ['10:00', 'MENSAJE', 'Líder de Fábrica → Fábrica PI · mensaje nuevo en la BANDEJA']);
  assert.equal(fila.texto, null);
  assert.equal(fila.completo, null);
  assert.equal(JSON.stringify(v).includes('onerror'), false);
});

test('privacidad: un SESION con texto de sesión se pinta solo como quién actuó (tipo HACE), sin texto de una línea', () => {
  const v = vistaConEventos([evento({ tipo: 'SESION', de: 'lider', para: null, texto: 'uno\ndos\ttres' })]);
  assert.deepEqual([v.consola.filas[0].etiqueta, v.consola.filas[0].frase, v.consola.filas[0].texto], ['HACE', 'Líder de Fábrica', null]);
});

test('un SESION sin texto (null, lo normal) es válido y no se rechaza la foto', () => {
  const v = vistaConEventos([evento({ tipo: 'SESION', de: 'lider', para: null })]);
  assert.equal(v.consola.filas[0].texto, null);
});

test('fila sin texto: sin texto de una línea y sin texto completo (el botón queda inactivo)', () => {
  const v = vistaConEventos([evento({ tipo: 'ODIN_SYNC', de: 'bandeja', para: 'github' })]);
  assert.equal(v.consola.filas[0].texto, null);
  assert.equal(v.consola.filas[0].completo, null);
});

test('COMMIT: la fila dice la cantidad y el repo; los asuntos de commit (texto de sesión) no se pintan ni se abren', () => {
  const base = { tipo: 'COMMIT', de: null, para: 'github', repo: 'codigo', cantidad: 2 };
  const v = vistaConEventos([evento({ ...base, texto: 'b', detalle: 'b\na' }), evento({ ...base, cantidad: 1, texto: 'solo' })]);
  assert.equal(v.consola.filas[0].frase, '2 commits nuevos en el repo de código');
  assert.equal(v.consola.filas[1].frase, '1 commit nuevo en el repo de código');
  assert.deepEqual(v.consola.filas.map((/** @type {any} */ f) => [f.texto, f.completo]), [[null, null], [null, null]]);
});

test('SESION_MSG: solo «de → para» (rol o nombre sin resolver), la hora y el tipo; sin remitente, «Sesión sin rol»; no hay texto que abrir', () => {
  const v = vistaConEventos([
    evento({ tipo: 'SESION_MSG', de: 'lider', para: null, para_nombre: 'nombre libre <b>' }),
    evento({ tipo: 'SESION_MSG', de: null, para: 'lider', para_nombre: 'Líder' }),
  ]);
  assert.equal(v.consola.filas[0].frase, 'Líder de Fábrica → nombre libre <b>');
  assert.deepEqual([v.consola.filas[0].texto, v.consola.filas[0].completo], [null, null], 'la fila no tiene texto ni se abre');
  assert.equal(v.consola.filas[0].etiqueta, 'SESIÓN');
  assert.equal(v.consola.filas[1].frase, 'Sesión sin rol → Líder de Fábrica');
  assert.deepEqual(v.mensajes.map((/** @type {any} */ m) => [m.de, m.para, m.hora]), [
    ['Líder de Fábrica', 'nombre libre <b>', '10:00'],
    ['Sesión sin rol', 'Líder de Fábrica', '10:00'],
  ]);
  assert.deepEqual(Object.keys(v.mensajes[0]).sort(), ['de', 'hora', 'para'], 'un mensaje de la lista no tiene campo de texto');
});

test('SESION_MSG con para_nombre null (el destino no es un rol y su nombre no viaja): se acepta y dice «Sesión sin rol»; antes rechazaba toda la foto', () => {
  const v = vistaConEventos([evento({ tipo: 'SESION_MSG', de: 'lider', para: null, para_nombre: null })]);
  assert.equal(v.consola.filas[0].frase, 'Líder de Fábrica → Sesión sin rol');
  assert.equal(v.mensajes[0].para, 'Sesión sin rol');
});

test('SESION_MSG sin destino resuelto y sin para_nombre: «Sesión sin rol», sin inventar un nombre', () => {
  const v = vistaConEventos([
    evento({ tipo: 'SESION_MSG', de: 'lider', para: null, para_nombre: '' }),
    evento({ tipo: 'SESION_MSG', de: null, para: null, para_nombre: '' }),
  ]);
  assert.equal(v.consola.filas[0].frase, 'Líder de Fábrica → Sesión sin rol');
  assert.equal(v.consola.filas[1].frase, 'Sesión sin rol → Sesión sin rol');
  assert.equal(v.mensajes[0].para, 'Sesión sin rol');
});

test('tipos nuevos: SESION_MSG con herramienta, SESION sin rol o con destino, y claves de más, se rechazan', () => {
  const malos = [
    evento({ tipo: 'SESION_MSG', de: 'lider', para: null, para_nombre: 'x', herramienta: 'x' }),
    evento({ tipo: 'SESION_MSG', de: 'lider', para: 'Libre', para_nombre: 'x' }),
    evento({ tipo: 'SESION', de: null }),
    evento({ tipo: 'SESION', de: 'lider', para: 'github' }),
    { ...evento({}), extra: 'x' },
  ];
  for (const m of malos) {
    const f = foto();
    f.eventos = [m];
    assert.deepEqual(armarVista(f, AHORA), { ok: false }, JSON.stringify(m));
  }
});

test('privacidad: SESION_MSG con texto, detalle u objetivo no se rechaza (la página los descarta): la fila sigue siendo solo la flecha y nada del texto llega a la vista', () => {
  const v = vistaConEventos([
    evento({ tipo: 'SESION_MSG', de: 'lider', para: null, para_nombre: 'x', texto: 'SECRETO-A', detalle: 'SECRETO-B', objetivo: 'SECRETO-C' }),
    evento({ tipo: 'SESION', de: 'lider', para: null, texto: 'SECRETO-D', detalle: 5 }),
  ]);
  assert.equal(v.consola.filas[0].frase, 'Líder de Fábrica → x');
  assert.equal(/SECRETO/.test(JSON.stringify(v)), false);
});

test('sin eventos: ninguna fila y el texto de FORMA §6', () => {
  const v = vistaConEventos([]);
  assert.deepEqual(v.consola.filas, []);
  assert.equal(v.consola.sinEventos, 'Sin eventos en las últimas 24 horas.');
});

test('pie: líneas exactas de FORMA §7 con dd-mm hh:mm de la foto', () => {
  const v = armarVista(foto(), AHORA);
  assert.equal(v.pie.linea1, 'Solo lectura · se actualiza cada minuto · última foto 17-12 10:20 · Cerebro IDC [009]');
  assert.deepEqual(Object.keys(v.pie), ['linea1'], 'sin línea 2 (FORMA v0.9)');
});

test('pie en tiempo real: «Solo lectura · en tiempo real · …» (FORMA §7)', () => {
  const v = armarVista(foto(), AHORA, { abierta: true, latidoMs: 1000 });
  assert.equal(v.pie.linea1, 'Solo lectura · en tiempo real · última foto 17-12 10:20 · Cerebro IDC [009]');
});

test('BANDEJA: ítems con de → para y fecha; el título y el cuerpo (texto de sesión) son null aunque llegaran', () => {
  const f = foto();
  f.bandeja[0].titulo = 'SECRETO-T';
  f.bandeja[0].cuerpo = 'SECRETO-C';
  const v = armarVista(f, AHORA);
  assert.equal(v.bandeja.length, 2);
  assert.match(v.bandeja[0].cabecera, /→|Para /);
  assert.equal(v.bandeja[0].titulo, null);
  assert.equal(v.bandeja[0].cuerpo, null);
  assert.equal(JSON.stringify(v).includes('SECRETO'), false);
});

test('pie: con foto vieja sigue diciendo la hora de la última foto', () => {
  const v = armarVista(foto(), AHORA + 3 * 3600000);
  assert.equal(v.pie.linea1, 'Solo lectura · se actualiza cada minuto · última foto 17-12 10:20 · Cerebro IDC [009]');
});

test('DESPLIEGUE: la foto con ese evento no se rechaza; etiqueta verde, «Despliegue {sha}» y el texto en la fila', () => {
  const sha = '0123456789ab';
  const v = vistaConEventos([
    evento({ tipo: 'DESPLIEGUE', de: null, para: null, repo: 'cerebro', producto: 'cerebro', texto: sha }),
    evento({ tipo: 'DESPLIEGUE', de: null, para: null, repo: 'cerebro', producto: 'cerebro', texto: `${sha} · EN PRODUCCIÓN` }),
  ]);
  assert.deepEqual(filas(v).map((/** @type {any[]} */ r) => [r[1], r[2], r[3]]), [
    ['DESPLIEGUE', 'c-verde', `Despliegue ${sha}`],
    ['DESPLIEGUE', 'c-verde', `Despliegue ${sha}`],
  ]);
  assert.equal(v.consola.filas[0].enProduccion, false);
  assert.equal(v.consola.filas[1].enProduccion, true);
  assert.equal(v.consola.filas[1].texto, 'EN PRODUCCIÓN');
});

test('DESPLIEGUE mal formado (sha corto, con de, sin sha, repo equivocado) se rechaza; un detalle suelto se descarta', () => {
  for (const mal of [{ texto: 'abc' }, { de: 'lider' }, { texto: null }, { repo: 'codigo' }]) {
    const f = foto();
    f.eventos = [evento({ tipo: 'DESPLIEGUE', de: null, para: null, repo: 'cerebro', producto: 'cerebro', texto: '0123456789ab', ...mal })];
    assert.deepEqual(armarVista(f, AHORA), { ok: false }, JSON.stringify(mal));
  }
});

test('INTEGRACION: «de → integración · herramienta»; objetivo y detalle (texto de sesión) no se pintan ni se abren; sin herramienta, solo «de → integración»; las tareas programadas actúan como un rol', () => {
  const v = vistaConEventos([
    evento({ tipo: 'INTEGRACION', de: 'parte_diario', para: 'telegram', herramienta: 'send', objetivo: 'aviso de ejemplo', detalle: 'comando completo <b>' }),
    evento({ tipo: 'INTEGRACION', de: 'auditoria', para: 'github', producto: 'cerebro', herramienta: 'gh pr view' }),
    evento({ tipo: 'INTEGRACION', de: 'lider', para: 'vps' }),
  ]);
  assert.equal(v.consola.filas[0].frase, 'Parte diario → Telegram · send');
  assert.equal(v.consola.filas[0].texto, null);
  assert.equal(v.consola.filas[0].completo, null);
  assert.equal(v.consola.filas[1].frase, 'Auditoría → GitHub · gh pr view');
  assert.equal(v.consola.filas[1].texto, null);
  assert.equal(v.consola.filas[1].completo, null);
  assert.equal(v.consola.filas[2].frase, 'Líder de Fábrica → VPS');
  assert.equal(JSON.stringify(v).includes('aviso de ejemplo'), false);
});

test('INTEGRACION inválida en la página: destino que no es integración o actor desconocido se rechaza', () => {
  const malos = [
    evento({ tipo: 'INTEGRACION', de: 'lider', para: 'lider', herramienta: 'x' }),
    evento({ tipo: 'INTEGRACION', de: 'github', para: 'vps', herramienta: 'x' }),
    evento({ tipo: 'INTEGRACION', de: null, para: 'vps', herramienta: 'x' }),
  ];
  for (const m of malos) {
    const f = foto();
    f.eventos = [m];
    assert.deepEqual(armarVista(f, AHORA), { ok: false }, JSON.stringify(m));
  }
});
