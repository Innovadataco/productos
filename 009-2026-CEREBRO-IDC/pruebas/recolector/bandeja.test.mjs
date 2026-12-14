import test from 'node:test';
import assert from 'node:assert/strict';
import { parsearAbiertos, diferenciar, eventosDeCambio } from '../../recolector/bandeja.mjs';

const item = (cabecera, titulo = 'titulo inventado') => `- [ ] **${cabecera}** ${titulo}`;

test('bandeja: cuenta solo las lineas "- [ ] **De" y "- [ ] **Para"', () => {
  const texto = [
    '# BANDEJA',
    item('De Líder de Fábrica para Fábrica PI · 13-12 10:00'),
    item('Para CEO IDC · 13-12'),
    '- [ ] otra cosa sin negrita',
    '- [ ] **Nota** algo',
    '  - [ ] **De Fábrica PI para Líder de Fábrica · 13-12**',
    '* [ ] **De Fábrica PI para Líder de Fábrica · 13-12**',
    'texto **De Fábrica PI para Líder de Fábrica · 13-12**',
  ].join('\n');
  const abiertos = parsearAbiertos(texto);
  assert.equal(abiertos.length, 2);
});

test('bandeja: ignora los items cerrados [x] y [X]', () => {
  const texto = [
    '- [x] **De Líder de Fábrica para Fábrica PI · 13-12 10:00** hecho',
    '- [X] **Para CEO IDC · 13-12** hecho',
    item('De Fábrica Inv para Líder de Fábrica · 12-12'),
  ].join('\n');
  const abiertos = parsearAbiertos(texto);
  assert.equal(abiertos.length, 1);
  assert.equal(abiertos[0].de, 'fabrica_inv');
  assert.equal(abiertos[0].para, 'lider');
});

test('bandeja: "Para Y" tiene de = null', () => {
  const [a] = parsearAbiertos(item('Para CEO IDC · 13-12'));
  assert.equal(a.de, null);
  assert.equal(a.para, 'ceo_idc');
});

test('bandeja: reconoce roles con articulo, parentesis y alias anteriores', () => {
  const [a, b] = parsearAbiertos([
    item('De el Líder de Fábrica (sesión nueva) para CEO IDC · 13-12 09:30'),
    item('De CEO-PI para la Fábrica PI · 13-12'),
  ].join('\n'));
  assert.deepEqual([a.de, a.para], ['lider', 'ceo_idc']);
  assert.deepEqual([b.de, b.para], ['lider', 'fabrica_pi']);
});

test('bandeja: un rol desconocido cuenta como abierto pero con rol null', () => {
  const abiertos = parsearAbiertos([
    item('De Marta Inventada para Líder de Fábrica · 13-12'),
    item('De Líder de Fábrica para Dirección · 13-12'),
  ].join('\n'));
  assert.equal(abiertos.length, 2);
  assert.deepEqual([abiertos[0].de, abiertos[0].para], [null, 'lider']);
  assert.deepEqual([abiertos[1].de, abiertos[1].para], ['lider', null]);
});

test('bandeja: cada item lleva exactamente clave, de, para, fecha, titulo y cuerpo (cerebro-2: el texto sale tal cual)', () => {
  const titulo = 'texto inventado con <b>etiquetas</b> y «comillas»';
  const abiertos = parsearAbiertos(item('De Líder de Fábrica para Fábrica PI · 13-12 09:07', titulo));
  assert.deepEqual(Object.keys(abiertos[0]).sort(), ['clave', 'cuerpo', 'de', 'fecha', 'para', 'titulo']);
  assert.equal(abiertos[0].titulo, titulo);
  assert.equal(abiertos[0].fecha, '13-12 09:07');
});

test('bandeja: la cabecera sin cierre de negrita lleva el resto de la línea como título', () => {
  const abiertos = parsearAbiertos('- [ ] **De Fábrica PI para Líder de Fábrica · 13-12 10:00 titulo-inventado-abc');
  assert.equal(abiertos.length, 1);
  assert.equal(abiertos[0].titulo, 'titulo-inventado-abc');
});

test('bandeja: acepta saltos de linea CRLF', () => {
  const abiertos = parsearAbiertos(`${item('Para CEO IDC · 13-12')}\r\n${item('De Fábrica PI para Líder de Fábrica · 13-12')}\r\n`);
  assert.equal(abiertos.length, 2);
  assert.equal(abiertos[0].para, 'ceo_idc');
});

test('bandeja: entradas que no son texto o estan vacias dan lista vacia', () => {
  for (const t of ['', undefined, null, 7, {}]) assert.deepEqual([...parsearAbiertos(t)], []);
});

test('bandeja: editar el titulo o mover el item no cambia la clave', () => {
  const a = parsearAbiertos([item('Para CEO IDC · 13-12', 'uno'), item('De Fábrica PI para Líder de Fábrica · 13-12', 'dos')].join('\n'));
  const b = parsearAbiertos([item('De Fábrica PI para Líder de Fábrica · 13-12', 'dos editado, mucho mas largo'), item('Para CEO IDC · 13-12', 'uno')].join('\n'));
  assert.deepEqual(a.map((x) => x.clave).sort(), b.map((x) => x.clave).sort());
  const d = diferenciar(a, b);
  assert.equal(d.entran.length, 0);
  assert.equal(d.salen.length, 0);
});

test('bandeja: cambiar el articulo o el parentesis del rol no cambia la clave', () => {
  const [a] = parsearAbiertos(item('De Líder de Fábrica para Fábrica PI · 13-12'));
  const [b] = parsearAbiertos(item('De el Líder de Fábrica (sesión nueva) para Fábrica PI · 13-12'));
  assert.equal(a.clave, b.clave);
});

test('bandeja: la fecha y la hora escritas distinguen items del mismo par', () => {
  const [a, b, c] = parsearAbiertos([
    item('De Fábrica PI para Líder de Fábrica · 13-12 10:00'),
    item('De Fábrica PI para Líder de Fábrica · 13-12 11:00'),
    item('De Fábrica PI para Líder de Fábrica · 12-12 10:00'),
  ].join('\n'));
  assert.equal(new Set([a.clave, b.clave, c.clave]).size, 3);
});

test('bandeja: diferencia detecta lo que entra y lo que sale', () => {
  const antes = parsearAbiertos(item('Para CEO IDC · 12-12'));
  const despues = parsearAbiertos([item('Para CEO IDC · 12-12'), item('De Fábrica PI para Líder de Fábrica · 13-12')].join('\n'));
  const d = diferenciar(antes, despues);
  assert.equal(d.entran.length, 1);
  assert.equal(d.salen.length, 0);
  assert.deepEqual([d.entran[0].de, d.entran[0].para], ['fabrica_pi', 'lider']);
  const inversa = diferenciar(despues, antes);
  assert.equal(inversa.entran.length, 0);
  assert.equal(inversa.salen.length, 1);
});

test('bandeja: dos items iguales y uno solo que sale dan un solo CIERRE', () => {
  const doble = parsearAbiertos([item('De Fábrica PI para Líder de Fábrica · 13-12'), item('De Fábrica PI para Líder de Fábrica · 13-12', 'otro titulo')].join('\n'));
  const uno = parsearAbiertos(item('De Fábrica PI para Líder de Fábrica · 13-12'));
  const d = diferenciar(doble, uno);
  assert.equal(d.salen.length, 1);
  assert.equal(d.entran.length, 0);
  assert.deepEqual(eventosDeCambio(d).map((e) => e.tipo), ['CIERRE']);
});

test('bandeja: eventosDeCambio genera MENSAJE y CIERRE con de/para y omite roles de destino desconocidos', () => {
  const antes = parsearAbiertos(item('De Líder de Fábrica para CEO IDC · 12-12'));
  const despues = parsearAbiertos([
    item('De Fábrica PI para Líder de Fábrica · 13-12'),
    item('De Marta Inventada para Líder de Fábrica · 13-12'),
    item('De Líder de Fábrica para Dirección · 13-12'),
    item('Para CEO IDC · 13-12'),
  ].join('\n'));
  const eventos = eventosDeCambio(diferenciar(antes, despues));
  const claves = eventos.map((e) => `${e.tipo}:${e.de}>${e.para}`).sort();
  assert.deepEqual(claves, [
    'CIERRE:lider>ceo_idc',
    'MENSAJE:fabrica_pi>lider',
    'MENSAJE:null>ceo_idc',
    'MENSAJE:null>lider',
  ].sort());
  for (const e of eventos) assert.deepEqual(Object.keys(e).sort(), ['de', 'detalle', 'para', 'texto', 'tipo']);
});

test('bandeja: resultados congelados', () => {
  const a = parsearAbiertos(item('Para CEO IDC · 13-12'));
  assert.ok(Object.isFrozen(a));
  assert.ok(Object.isFrozen(a[0]));
  assert.ok(Object.isFrozen(diferenciar(a, a)));
});

test('bandeja: 10 000 items se procesan sin problema', () => {
  const lineas = [];
  for (let i = 0; i < 10_000; i += 1) lineas.push(item(`De Fábrica PI para Líder de Fábrica · 13-12 ${String(i % 24).padStart(2, '0')}:00`));
  assert.equal(parsearAbiertos(lineas.join('\n')).length, 10_000);
});
