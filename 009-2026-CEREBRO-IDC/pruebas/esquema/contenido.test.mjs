// cerebro-2: el esquema solo revisa la FORMA. El texto libre (títulos, cuerpos, mensajes, asuntos,
// última acción) pasa tal cual, con tope de largo; los estados calculados siguen en listas cerradas.
// Solo datos inventados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { fotoTexto, conCambio, conCambios } from './apoyo.mjs';

const rechaza = (texto, codigo) => assert.deepEqual(validarFoto(texto), { ok: false, codigo });
const pasa = (texto) => assert.equal(validarFoto(texto).ok, true, JSON.stringify(validarFoto(texto)));

const PELIGROSO = 'Línea 1 <script>alert("x")</script> \'comillas\' & «tildes» ñ ü\nLínea 2\ttab \\ barra 🙂';

test('cerebro-2: la foto ficticia pasa y conserva el texto tal cual', () => {
  const r = validarFoto(fotoTexto());
  assert.equal(r.ok, true);
  assert.equal(r.foto.bandeja[0].cuerpo, 'Primera línea del cuerpo.\n  - Segunda línea con ñ y «comillas».');
  assert.equal(r.foto.eventos[2].para, 'fabrica_cerebro');
  assert.equal(r.foto.eventos[2].para_nombre, 'Fábrica Cerebro');
});

test('cerebro-2: un texto con <script>, comillas, tildes, saltos de línea, barra y emoji PASA en cada campo libre', () => {
  pasa(conCambio((f) => { f.bandeja[0].titulo = PELIGROSO; f.bandeja[0].cuerpo = PELIGROSO; }));
  pasa(conCambio((f) => { f.eventos[5].texto = PELIGROSO; f.eventos[5].detalle = PELIGROSO; f.eventos[2].para_nombre = PELIGROSO.slice(0, 80); }));
  pasa(conCambio((f) => { f.nodos.lider.ultima_texto = PELIGROSO; }));
  pasa(conCambio((f) => { f.eventos[1].texto = PELIGROSO; f.eventos[1].detalle = PELIGROSO; }));
});

test('cerebro-2: el UTF-8 va crudo (sin escapes) y también pasa', () => {
  const crudo = JSON.stringify(JSON.parse(fotoTexto()), null, 1);
  assert.match(crudo, /Fábrica Cerebro/);
  pasa(crudo);
});

test('cerebro-2: una cadena con forma de llave no se filtra ni se enmascara', () => {
  const texto = `clave_${'x'.repeat(30)}`;
  const r = validarFoto(conCambio((f) => { f.eventos[5].detalle = texto; }));
  assert.equal(r.ok, true);
  assert.equal(r.foto.eventos[5].detalle, texto);
});

test('cerebro-2: otra versión del esquema -> ESQUEMA (cerebro-1 y cerebro-3)', () => {
  rechaza(conCambio((f) => { f.esquema = 'cerebro-1'; }), 'ESQUEMA');
  rechaza(conCambio((f) => { f.esquema = 'cerebro-3'; }), 'ESQUEMA');
});

test('cerebro-2: clave duplicada -> DUPLICADA (también escrita con escape)', () => {
  rechaza(fotoTexto().replace('{\n', '{\n  "esquema": "cerebro-2",\n'), 'DUPLICADA');
  rechaza(fotoTexto().replace('{\n', '{\n  "es\\u0071uema": "cerebro-2",\n'), 'DUPLICADA');
});

test('cerebro-2: tipo malo en un texto libre (número, objeto, arreglo, booleano) -> TIPO', () => {
  for (const malo of [5, {}, [], true]) {
    rechaza(conCambio((f) => { f.bandeja[0].titulo = malo; }), 'TIPO');
  }
  rechaza(conCambio((f) => { f.eventos[5].texto = 7; }), 'TIPO');
  rechaza(conCambio((f) => { f.nodos.lider.ultima_texto = false; }), 'TIPO');
  rechaza(conCambio((f) => { f.bandeja = {}; }), 'TIPO');
});

test('cerebro-2: tope de largo: títulos y asuntos 300, mensajes y cuerpos 4000 (el tope exacto pasa)', () => {
  pasa(conCambio((f) => { f.bandeja[0].titulo = 'a'.repeat(300); }));
  rechaza(conCambio((f) => { f.bandeja[0].titulo = 'a'.repeat(301); }), 'RANGO');
  pasa(conCambio((f) => { f.bandeja[0].cuerpo = 'ñ'.repeat(4000); }));
  rechaza(conCambio((f) => { f.bandeja[0].cuerpo = 'ñ'.repeat(4001); }), 'RANGO');
  pasa(conCambio((f) => { f.eventos[5].detalle = 'm'.repeat(4000); }));
  rechaza(conCambio((f) => { f.eventos[5].detalle = 'm'.repeat(4001); }), 'RANGO');
  rechaza(conCambio((f) => { f.eventos[5].texto = 'm'.repeat(301); }), 'RANGO');
  rechaza(conCambio((f) => { f.eventos[2].para_nombre = 'p'.repeat(81); }), 'RANGO');
  rechaza(conCambio((f) => { f.nodos.lider.ultima_texto = 'u'.repeat(301); }), 'RANGO');
  rechaza(conCambio((f) => { f.bandeja[0].fecha = 'f'.repeat(41); }), 'RANGO');
});

test('cerebro-2: tope de largo de cada lista (bandeja 99, eventos 200)', () => {
  const item = { de: null, para: null, fecha: '01-01', titulo: 't', cuerpo: '' };
  pasa(conCambios([[['bandeja'], Array.from({ length: 99 }, () => item)], [['cabecera', 'bandeja_abiertos'], 99]]));
  rechaza(conCambios([[['bandeja'], Array.from({ length: 100 }, () => item)], [['cabecera', 'bandeja_abiertos'], 99]]), 'RANGO');
  const ev = JSON.parse(fotoTexto()).eventos[3];
  pasa(conCambio((f) => { f.eventos = Array.from({ length: 200 }, () => ev); }));
  rechaza(conCambio((f) => { f.eventos = Array.from({ length: 201 }, () => ev); }), 'RANGO');
});

test('cerebro-2: más de 1 MiB -> TAMANO; justo 1 MiB pasa', () => {
  const base = fotoTexto();
  const mib = 1024 * 1024;
  const exacto = base + ' '.repeat(mib - Buffer.byteLength(base));
  assert.equal(Buffer.byteLength(exacto), mib);
  pasa(exacto);
  rechaza(`${exacto} `, 'TAMANO');
});

test('cerebro-2: el tamaño se mide en bytes UTF-8, no en caracteres', () => {
  const mib = 1024 * 1024;
  const conTildes = 'é'.repeat(mib / 2 + 1);
  assert.ok(conTildes.length < mib);
  rechaza(`"${conTildes}"`, 'TAMANO');
});

test('cerebro-2: estados calculados siguen cerrados: rol, producción y estado general fuera de lista -> LISTA', () => {
  rechaza(conCambio((f) => { f.nodos.lider.estado = 'OCUPADO'; }), 'LISTA');
  rechaza(conCambio((f) => { f.nodos.produccion.estado = 'BIEN'; }), 'LISTA');
  rechaza(conCambio((f) => { f.cabecera.estado_general = 'OK'; }), 'LISTA');
  rechaza(conCambio((f) => { f.bandeja[0].de = 'Jefe'; }), 'LISTA');
});

test('cerebro-2: los tipos nuevos SESION_MSG y SESION: su condición', () => {
  const ev = (cambio) => conCambio((f) => { Object.assign(f.eventos[2], cambio); });
  pasa(ev({}));
  pasa(ev({ de: null })); // mensaje entrante cuyo remitente no se pudo resolver a un rol
  rechaza(ev({ de: 'github' }), 'CONDICION');
  pasa(ev({ para: null })); // destino sin resolver a un rol: queda el nombre
  rechaza(ev({ para_nombre: null }), 'CONDICION');
  rechaza(ev({ para: '' }), 'LISTA');
  rechaza(ev({ texto: 'algo' }), 'CONDICION'); // privacidad: un mensaje entre sesiones no lleva texto
  rechaza(ev({ detalle: 'algo' }), 'CONDICION');
  rechaza(ev({ texto: 'algo', detalle: 'algo' }), 'CONDICION');
  rechaza(ev({ repo: 'odin' }), 'CONDICION');
  const ses = (cambio) => conCambio((f) => { Object.assign(f.eventos[0], cambio); });
  pasa(ses({}));
  rechaza(ses({ de: null }), 'CONDICION');
  rechaza(ses({ para: 'lider' }), 'CONDICION');
  rechaza(ses({ texto: null }), 'CONDICION');
  rechaza(ses({ detalle: 'otro' }), 'CONDICION');
});

test('cerebro-2: tipos sin texto lo exigen null; detalle sin texto no existe', () => {
  rechaza(conCambio((f) => { f.eventos[3].texto = 'algo'; }), 'CONDICION');
  rechaza(conCambio((f) => { f.eventos[6].detalle = 'algo'; }), 'CONDICION');
  rechaza(conCambio((f) => { f.eventos[4].texto = null; f.eventos[4].detalle = 'algo'; }), 'CONDICION');
  pasa(conCambio((f) => { f.eventos[4].texto = null; }));
});

test('cerebro-2: nodo con última acción: hora y texto van juntos o ninguno -> COHERENCIA', () => {
  rechaza(conCambio((f) => { f.nodos.lider.ultima_texto = null; }), 'COHERENCIA');
  rechaza(conCambio((f) => { f.nodos.ceo_idc.ultima_hora = '10:00'; }), 'COHERENCIA');
  rechaza(conCambio((f) => { f.nodos.lider.ultima_hora = '25:00'; }), 'FORMATO');
});

test('cerebro-2: una clave de más o de menos en la bandeja o en el nodo -> CAMPO', () => {
  rechaza(conCambio((f) => { f.bandeja[0].extra = 'x'; }), 'CAMPO');
  rechaza(conCambio((f) => { delete f.bandeja[0].cuerpo; }), 'CAMPO');
  rechaza(conCambio((f) => { delete f.nodos.lider.ultima_hora; }), 'CAMPO');
  rechaza(conCambio((f) => { delete f.bandeja; }), 'CAMPO');
});

test('cerebro-2: JSON estricto: escape inválido, control crudo o sustituto suelto -> JSON', () => {
  rechaza(fotoTexto().replace('Revisar el plan', 'Revisar\\x el plan'), 'JSON');
  rechaza(fotoTexto().replace('Revisar el plan', 'Revisar\u0001 el plan'), 'JSON');
  rechaza(fotoTexto().replace('Revisar el plan', 'Revisar \\ud800 el plan'), 'JSON');
  rechaza(fotoTexto().replace('Revisar el plan', 'Revisar \\u12 el plan'), 'JSON');
  pasa(fotoTexto().replace('Revisar el plan', 'Revisar \\ud83d\\ude42 el plan'));
});
