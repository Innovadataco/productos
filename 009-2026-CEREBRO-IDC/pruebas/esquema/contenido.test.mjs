// cerebro-2: la foto se sirve sin login, así que NINGÚN texto escrito por una sesión viaja: títulos, cuerpos, mensajes,
// asuntos y última acción van en null y el validador RECHAZA un texto ahí (CONDICION). Se conserva el tope de la
// fecha, las listas cerradas y la forma. Solo datos inventados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { TOPES } from '../../sitio/esquema/esquema.mjs';
import { fotoTexto, conCambio, conCambios } from './apoyo.mjs';

const rechaza = (texto, codigo) => assert.deepEqual(validarFoto(texto), { ok: false, codigo });
const pasa = (texto) => assert.equal(validarFoto(texto).ok, true, JSON.stringify(validarFoto(texto)));

const PELIGROSO = 'Línea 1 <script>alert("x")</script> \'comillas\' & «tildes» ñ ü\nLínea 2\ttab \\ barra 🙂';

test('cerebro-2: la foto ficticia pasa, sin texto de sesión, y conserva sus listas cerradas', () => {
  const r = validarFoto(fotoTexto());
  assert.equal(r.ok, true);
  assert.equal(r.foto.bandeja[0].cuerpo, null);
  assert.equal(r.foto.nodos.lider.ultima_texto, null);
  assert.notEqual(r.foto.nodos.lider.ultima_hora, null, 'la hora se conserva');
  assert.equal(r.foto.eventos[2].para, 'fabrica_cerebro');
  assert.equal(r.foto.eventos[2].para_nombre, 'Fábrica Cerebro');
});

test('cerebro-2: un texto con <script>, comillas, tildes, saltos de línea, barra y emoji se RECHAZA en cada campo que fue libre', () => {
  rechaza(conCambio((f) => { f.bandeja[0].titulo = PELIGROSO; }), 'CONDICION');
  rechaza(conCambio((f) => { f.bandeja[0].cuerpo = PELIGROSO; }), 'CONDICION');
  rechaza(conCambio((f) => { f.eventos[5].texto = PELIGROSO; }), 'CONDICION');
  rechaza(conCambio((f) => { f.eventos[5].detalle = PELIGROSO; }), 'CONDICION');
  rechaza(conCambio((f) => { f.eventos[2].para_nombre = PELIGROSO.slice(0, 80); }), 'CONDICION');
  rechaza(conCambio((f) => { f.nodos.lider.ultima_texto = PELIGROSO; }), 'CONDICION');
  rechaza(conCambio((f) => { f.eventos[1].texto = PELIGROSO; }), 'CONDICION');
});

test('cerebro-2: el UTF-8 va crudo (sin escapes) y también pasa', () => {
  const crudo = JSON.stringify(JSON.parse(fotoTexto()), null, 1);
  assert.match(crudo, /Fábrica Cerebro/);
  pasa(crudo);
});

test('cerebro-2: una cadena con forma de llave no entra en ningún campo: el detalle va null', () => {
  const texto = `clave_${'x'.repeat(30)}`;
  rechaza(conCambio((f) => { f.eventos[5].detalle = texto; }), 'CONDICION');
  rechaza(conCambio((f) => { f.eventos[1].texto = texto; }), 'CONDICION');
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
    rechaza(conCambio((f) => { f.bandeja[0].titulo = malo; }), 'CONDICION'); // solo null: cualquier otro valor es CONDICION
  }
  rechaza(conCambio((f) => { f.eventos[5].texto = 7; }), 'TIPO');
  rechaza(conCambio((f) => { f.nodos.lider.ultima_texto = false; }), 'CONDICION');
  rechaza(conCambio((f) => { f.bandeja = {}; }), 'TIPO');
});

test('cerebro-2: topes: el texto de sesión de cualquier largo se rechaza; la fecha solo con su formato y el nombre de rol con su tope', () => {
  for (const largo of [1, TOPES.titulo, TOPES.titulo + 1, TOPES.texto, TOPES.texto + 1]) {
    rechaza(conCambio((f) => { f.bandeja[0].titulo = 'a'.repeat(largo); }), 'CONDICION');
    rechaza(conCambio((f) => { f.bandeja[0].cuerpo = 'ñ'.repeat(largo); }), 'CONDICION');
    // el tope de largo de la forma sigue primero (RANGO); dentro del tope, el texto es CONDICION
    rechaza(conCambio((f) => { f.eventos[5].detalle = 'm'.repeat(largo); }), largo > TOPES.texto ? 'RANGO' : 'CONDICION');
    rechaza(conCambio((f) => { f.eventos[5].texto = 'm'.repeat(largo); }), largo > TOPES.titulo ? 'RANGO' : 'CONDICION');
    rechaza(conCambio((f) => { f.nodos.lider.ultima_texto = 'u'.repeat(largo); }), 'CONDICION');
  }
  pasa(conCambio((f) => { f.bandeja[0].fecha = '2027-12-31 23:59'; })); // la fecha ya no es texto libre: solo el formato de la BANDEJA
  rechaza(conCambio((f) => { f.bandeja[0].fecha = 'f'.repeat(40); }), 'FORMATO');
  rechaza(conCambio((f) => { f.eventos[2].para_nombre = 'p'.repeat(81); }), 'RANGO');
  rechaza(conCambio((f) => { f.eventos[2].para_nombre = 'Sin identificar'; }), 'CONDICION'); // solo nombres de rol
});

test('cerebro-2: tope de largo de cada lista (bandeja 99, eventos 200)', () => {
  const item = { de: null, para: null, fecha: '01-01', titulo: null, cuerpo: null };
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
  pasa(ev({ para_nombre: null })); // un nombre que no es de un rol sale null (antes era obligatorio)
  rechaza(ev({ para_nombre: 'Nombre libre' }), 'CONDICION');
  rechaza(ev({ para: '' }), 'LISTA');
  rechaza(ev({ texto: 'algo' }), 'CONDICION'); // privacidad: un mensaje entre sesiones no lleva texto
  rechaza(ev({ detalle: 'algo' }), 'CONDICION');
  rechaza(ev({ texto: 'algo', detalle: 'algo' }), 'CONDICION');
  rechaza(ev({ repo: 'odin' }), 'CONDICION');
  const ses = (cambio) => conCambio((f) => { Object.assign(f.eventos[0], cambio); });
  pasa(ses({}));
  rechaza(ses({ de: null }), 'CONDICION');
  rechaza(ses({ para: 'lider' }), 'CONDICION');
  pasa(ses({ texto: null }));
  rechaza(ses({ texto: 'algo' }), 'CONDICION'); // privacidad: la última acción de una sesión no lleva texto
  rechaza(ses({ detalle: 'otro' }), 'CONDICION');
});

test('cerebro-2: tipos sin texto lo exigen null; detalle sin texto no existe', () => {
  rechaza(conCambio((f) => { f.eventos[3].texto = 'algo'; }), 'CONDICION');
  rechaza(conCambio((f) => { f.eventos[6].detalle = 'algo'; }), 'CONDICION');
  rechaza(conCambio((f) => { f.eventos[4].texto = null; f.eventos[4].detalle = 'algo'; }), 'CONDICION');
  pasa(conCambio((f) => { f.eventos[4].texto = null; }));
  rechaza(conCambio((f) => { f.eventos[4].texto = 'algo'; }), 'CONDICION'); // CIERRE y MENSAJE tampoco llevan texto
});

test('cerebro-2: nodo con última acción: la hora se conserva con texto null; el texto se rechaza; la hora mala es FORMATO', () => {
  pasa(conCambio((f) => { f.nodos.lider.ultima_texto = null; }));
  pasa(conCambio((f) => { f.nodos.ceo_idc.ultima_hora = '10:00'; })); // hora sin texto: ya no hay coherencia hora-texto
  rechaza(conCambio((f) => { f.nodos.lider.ultima_texto = 'algo'; }), 'CONDICION');
  rechaza(conCambio((f) => { f.nodos.lider.ultima_hora = '25:00'; }), 'FORMATO');
});

test('cerebro-2: una clave de más o de menos en la bandeja o en el nodo -> CAMPO', () => {
  rechaza(conCambio((f) => { f.bandeja[0].extra = 'x'; }), 'CAMPO');
  rechaza(conCambio((f) => { delete f.bandeja[0].cuerpo; }), 'CAMPO');
  rechaza(conCambio((f) => { delete f.nodos.lider.ultima_hora; }), 'CAMPO');
  rechaza(conCambio((f) => { delete f.bandeja; }), 'CAMPO');
});

test('cerebro-2: JSON estricto: escape inválido, control crudo o sustituto suelto -> JSON (se prueba en la fecha de la bandeja, único texto libre que queda)', () => {
  const base = fotoTexto().replace('"fecha": "17-12 09:58"', '"fecha": "17-12 Revisar el plan"');
  pasa(fotoTexto().replace('17-12 09:58', '17-12 09\\u003a58')); // un escape valido decodifica y llega a una fecha valida
  rechaza(base.replace('Revisar el plan', 'Revisar\\x el plan'), 'JSON');
  rechaza(base.replace('Revisar el plan', 'Revisar\u0001 el plan'), 'JSON');
  rechaza(base.replace('Revisar el plan', 'Revisar \\ud800 el plan'), 'JSON');
  rechaza(base.replace('Revisar el plan', 'Revisar \\u12 el plan'), 'JSON');
  rechaza(base.replace('Revisar el plan', 'Revisar \\ud83d\\ude42 el plan'), 'FORMATO'); // el par sustituto valido pasa el JSON y cae en el formato
});
