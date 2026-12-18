// Marca de decision por bandera (--marca-decide): modulo puro `crearMarcaDecide`, su llegada a `dependenciasReales`
// y que el valor de la opcion no salga por ninguna parte. La marca es inventada: la expresion vieja NO la reconoce.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { crearMarcaDecide, marcaDecideValida } from '../../recolector/marca-decide.mjs';
import { dependenciasReales } from '../../recolector/recolectar.mjs';
import { MARCA_DECIDE } from '../../sitio/esquema/marcas.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { montarEscenario } from './apoyo/escenario.mjs';
import { validarFoto as simulado } from './apoyo/validar-simulado.mjs';

const MARCA = '\u00b7 DECIDE Junta Ficticia';
const PRINCIPAL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../recolector/principal.mjs');
const corrida = promisify(execFile);
const marca = () => crearMarcaDecide(MARCA);

test('marca-decide: el literal inventado no lo reconoce la expresion vieja (la prueba demuestra que se usa lo inyectado)', () => {
  assert.equal(MARCA_DECIDE.test(`${MARCA}: tema`), false);
});

test('marca-decide: un literal nulo o invalido da null', () => {
  for (const malo of [null, undefined, '', 'abc', 'a'.repeat(65), 5, {}, 'DECIDE\u200bJunta', 'DECIDE  Junta', ' DECIDE Junta', '--DECIDE Junta', '\u00b7 123456 \u00b7']) {
    assert.equal(crearMarcaDecide(malo), null, JSON.stringify(malo));
  }
});

test('marca-decide: rechaza el uso privado (U+E000) y el caracter de reemplazo (U+FFFD), con letras de sobra', () => {
  for (const malo of ['DECIDE Junta\ue000', 'DECIDE\ue000Junta', '\u{10fffd}DECIDE Junta', 'DECIDE Junta\ufffd', '\ufffdDECIDE Junta']) {
    assert.equal(marcaDecideValida(malo), false, JSON.stringify(malo));
    assert.equal(crearMarcaDecide(malo), null, JSON.stringify(malo));
  }
});

test('marca-decide: exige al menos 4 letras: 3 no pasan, 4 si, y los signos o las cifras no cuentan como letras', () => {
  for (const malo of ['abc\u00b7\u00b7\u00b7\u00b7\u00b7', 'a\u00b7\u00b7\u00b7\u00b7\u00b7', '\u00b7 ab c \u00b7', '\u00b7 123 abc 456', '\u00b7 \u00b7 \u00b7 abc']) {
    assert.equal(marcaDecideValida(malo), false, JSON.stringify(malo));
  }
  for (const bueno of ['abcd\u00b7\u00b7', '\u00b7 ab cd \u00b7', '\u00b7 12 abcd 34', '\u00b7 \u00c1ngel \u00b7']) {
    assert.equal(marcaDecideValida(bueno), true, JSON.stringify(bueno));
  }
});

test('marca-decide: un literal valido da un objeto congelado con lleva()', () => {
  const m = marca();
  assert.equal(typeof m.lleva, 'function');
  assert.ok(Object.isFrozen(m));
});

test('marca-decide: lleva() acepta la marca exacta, con o sin espacio tras el punto medio', () => {
  const m = marca();
  for (const t of [MARCA, `${MARCA}: tema`, `Tema ${MARCA}`, '\u00b7DECIDE Junta Ficticia', '\u00b7DECIDE Junta Ficticia.', `${MARCA} 2`, `(${MARCA})`]) {
    assert.equal(m.lleva(t), true, JSON.stringify(t));
  }
});

test('marca-decide: lleva() acepta NBSP, tabulador, saltos y varios espacios donde la marca lleva uno', () => {
  const m = marca();
  for (const t of ['\u00b7\u00a0DECIDE\u00a0Junta\u00a0Ficticia', '\u00b7\tDECIDE\tJunta\tFicticia', '\u00b7 \u00a0 DECIDE   Junta \t Ficticia', '\u00b7\nDECIDE\u202fJunta\u205fFicticia']) {
    assert.equal(m.lleva(t), true, JSON.stringify(t));
  }
});

test('marca-decide: lleva() normaliza a NFC el titulo y la marca', () => {
  const m = crearMarcaDecide('DECIDE Junta Ficticia \u00c1ngel');
  assert.equal(m.lleva('DECIDE Junta Ficticia A\u0301ngel'), true);
  assert.equal(m.lleva('DECIDE Junta Ficticia Angel'), false);
});

test('marca-decide: lleva() rechaza la marca seguida de una letra y otra palabra', () => {
  const m = marca();
  for (const t of ['\u00b7 DECIDE Junta Ficticiax', '\u00b7 DECIDE Junta Ficticia\u00e1', '\u00b7 DECIDE Junta FicticiaX', '\u00b7 DECIDE OTRA', '\u00b7 DECIDE', 'DECIDE Junta Ficticia', 'Junta Ficticia']) {
    assert.equal(m.lleva(t), false, JSON.stringify(t));
  }
});

test('marca-decide: lleva() mira todas las apariciones, no solo la primera', () => {
  const m = marca();
  assert.equal(m.lleva(`${MARCA}x y luego ${MARCA}`), true);
  assert.equal(m.lleva(`${MARCA}x y luego ${MARCA}z`), false);
});

test('marca-decide: lleva() distingue mayusculas', () => {
  const m = marca();
  for (const t of ['\u00b7 decide Junta Ficticia', '\u00b7 DECIDE junta ficticia', '\u00b7 DECIDE JUNTA FICTICIA']) assert.equal(m.lleva(t), false, t);
});

test('marca-decide: lleva() con un titulo que no es texto o esta vacio da false', () => {
  const m = marca();
  for (const t of [null, undefined, '', 5, {}, [], ['\u00b7 DECIDE Junta Ficticia']]) assert.equal(m.lleva(t), false, JSON.stringify(t));
});

test('marca-decide: el literal se busca como texto, no como expresion regular', () => {
  const m = crearMarcaDecide('DECIDE (.*)+ Junta [a-z]|x');
  assert.notEqual(m, null);
  assert.equal(m.lleva('DECIDE (.*)+ Junta [a-z]|x'), true);
  assert.equal(m.lleva('DECIDE abc Junta q'), false);
  assert.equal(m.lleva('x'), false);
  const larga = crearMarcaDecide('a'.repeat(30) + '(a+)+$ b');
  const t0 = performance.now();
  assert.equal(larga.lleva('a'.repeat(5000) + '!'), false);
  assert.ok(performance.now() - t0 < 500, 'sin retroceso exponencial');
});

test('marca-decide: una marca que termina en punto medio sigue contando ante el espacio que la normalizacion le agrega', () => {
  const m = crearMarcaDecide('DECIDE Junta \u00b7');
  assert.equal(m.lleva('DECIDE Junta \u00b7 tema'), true);
  assert.equal(m.lleva('DECIDE Junta \u00b7tema'), true);
});

test('marca-decide: el modulo no importa nada ni arma expresiones con lo externo (puro, sin disco ni reloj)', () => {
  const fuente = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../recolector/marca-decide.mjs'), 'utf8');
  assert.equal(/new\s+RegExp\s*\(/.test(fuente), false);
  assert.equal(/\bimport\b[^\n]*from/.test(fuente), false);
  assert.equal(/Date\.now|performance\.now|process\./.test(fuente), false);
});

test('dependenciasReales: lleva marcaDecide con el valor de la configuracion, y null sin el', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d);
    const mk = (config) => dependenciasReales({ config, validarFoto: simulado, git: async () => ({ ok: false }) });
    assert.equal(mk({ ...esc.config, marcaDecide: MARCA }).marcaDecide, MARCA);
    assert.equal(mk({ ...esc.config, marcaDecide: null }).marcaDecide, null);
  });
});

test('marca-decide: un CONFIG por el valor invalido no imprime el valor (salida 20, sin stdout ni stderr con el)', async () => {
  const secreto = 'DECIDE  Junta-Ficticia-Secreta';
  let r;
  try {
    r = await corrida(process.execPath, [PRINCIPAL, '--marca-decide', secreto]);
  } catch (e) {
    r = e;
  }
  assert.equal(r.code, 20);
  assert.equal(`${r.stdout}${r.stderr}`.includes('Secreta'), false);
});
