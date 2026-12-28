// CANDADO de privacidad: SESION_MSG (mensaje entre sesiones) no lleva texto. Lista cerrada de campos: el validador
// unico (pagina, canal y recolector) rechaza cualquier campo de texto y cualquier campo nuevo. Si alguien vuelve a
// poner texto, detalle, resumen, cuerpo o un string largo en SESION_MSG, estas pruebas fallan.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { TEXTOS_EVENTO, TOPES } from '../../sitio/esquema/esquema.mjs';
import { conCambio, fotoObjeto } from './apoyo.mjs';

const FLECHA = {
  hora: '10:00', tipo: 'SESION_MSG', de: 'lider', para: 'fabrica_cerebro', repo: null, producto: null, cantidad: null,
  texto: null, detalle: null, herramienta: null, objetivo: null, para_nombre: 'Fábrica Cerebro',
};
const CAMPOS_CERRADOS = Object.keys(FLECHA).sort();
const CAMPOS_DE_TEXTO = ['texto', 'detalle', 'herramienta', 'objetivo'];
const veredicto = (evento) => validarFoto(conCambio((f) => { f.eventos = [evento]; }));

test('una flecha sin texto es valida', () => {
  assert.equal(veredicto(FLECHA).ok, true);
});

test('el esquema declara SESION_MSG sin texto ni detalle (solo para_nombre, nombre de rol o null)', () => {
  assert.deepEqual(TEXTOS_EVENTO.SESION_MSG, { texto: 'no', detalle: 'no', para_nombre: 'opcional' });
});

test('cualquier campo de texto con valor en SESION_MSG se rechaza con CONDICION', () => {
  for (const campo of CAMPOS_DE_TEXTO) {
    assert.equal(veredicto({ ...FLECHA, [campo]: 'y'.repeat(TOPES.titulo) }).ok, false, `${campo} largo`);
    for (const valor of ['x', 'cuerpo inventado de un mensaje']) {
      assert.deepEqual(veredicto({ ...FLECHA, [campo]: valor }), { ok: false, codigo: 'CONDICION' }, `${campo}=${valor.length}`);
    }
  }
});

test('un campo nuevo (resumen, cuerpo, mensaje, summary...) en SESION_MSG se rechaza con CAMPO', () => {
  for (const campo of ['resumen', 'cuerpo', 'mensaje', 'summary', 'message', 'body', 'primera']) {
    assert.deepEqual(veredicto({ ...FLECHA, [campo]: 'texto inventado' }), { ok: false, codigo: 'CAMPO' }, campo);
  }
});

test('para_nombre es solo el nombre de un rol, nunca un cuerpo (ni uno corto ni uno del tope)', () => {
  assert.equal(veredicto({ ...FLECHA, para_nombre: 'Fábrica Cerebro' }).ok, true);
  assert.equal(veredicto({ ...FLECHA, para_nombre: 'n'.repeat(TOPES.nombre) }).ok, false);
  assert.equal(veredicto({ ...FLECHA, para_nombre: 'n'.repeat(TOPES.nombre + 1) }).ok, false);
  assert.equal(veredicto({ ...FLECHA, para_nombre: 'cuerpo inventado de un mensaje' }).ok, false);
});

test('recorrido de las fotos ficticias: todo SESION_MSG tiene exactamente la lista cerrada y ningun string largo', () => {
  const fotos = [fotoObjeto(), JSON.parse(readFileSync(new URL('../sitio/foto-pagina.ficticio.json', import.meta.url), 'utf8'))];
  let vistos = 0;
  for (const foto of fotos) {
    for (const e of foto.eventos.filter((x) => x.tipo === 'SESION_MSG')) {
      vistos += 1;
      assert.deepEqual(Object.keys(e).sort(), CAMPOS_CERRADOS);
      for (const campo of CAMPOS_DE_TEXTO) assert.equal(e[campo], null, campo);
      for (const [k, v] of Object.entries(e)) if (typeof v === 'string') assert.ok(v.length <= TOPES.nombre, `${k} largo`);
    }
  }
  assert.ok(vistos > 0, 'las fotos ficticias traen al menos un SESION_MSG');
});
