import test from 'node:test';
import assert from 'node:assert/strict';
import { leerPlistJson, RUTA_PLUTIL } from '../../recolector/plist.mjs';
import { RUTA_PLUTIL as REEXPORTADA } from '../../recolector/despliegues.mjs';

/** `execFile` falso de plutil: devuelve `salida` (o el error dado) y anota como se llamo. */
function falso({ salida = '{}', error = null } = {}) {
  const llamadas = [];
  const execFile = (cmd, args, opciones, cb) => {
    llamadas.push({ cmd, args, opciones });
    if (error) cb(error, '', '');
    else cb(null, salida, '');
  };
  return { execFile, llamadas };
}
const RUTA = '/ruta/inventada/com.idc.ejemplo.plist';

test('plist: RUTA_PLUTIL es absoluta y despliegues la reexporta', () => {
  assert.equal(RUTA_PLUTIL, '/usr/bin/plutil');
  assert.equal(REEXPORTADA, RUTA_PLUTIL);
});

test('plist: ejecuta plutil con argumentos exactos, sin shell, con tiempo y tope', async () => {
  const f = falso({ salida: JSON.stringify({ Label: 'com.idc.ejemplo' }) });
  const r = await leerPlistJson({ ruta: RUTA, execFile: f.execFile });
  assert.deepEqual(r, { ok: true, valor: { Label: 'com.idc.ejemplo' } });
  assert.equal(f.llamadas.length, 1);
  const { cmd, args, opciones } = f.llamadas[0];
  assert.equal(cmd, RUTA_PLUTIL);
  assert.deepEqual(args, ['-convert', 'json', '-o', '-', RUTA]);
  assert.equal(opciones.shell, false);
  assert.equal(opciones.timeout, 5000);
  assert.equal(opciones.maxBuffer, 256 * 1024);
  assert.equal(opciones.windowsHide, true);
});

test('plist: rutaPlutil inyectada se usa; una relativa o ruta relativa no ejecutan nada', async () => {
  const f = falso();
  assert.equal((await leerPlistJson({ ruta: RUTA, execFile: f.execFile, rutaPlutil: '/otra/plutil' })).ok, true);
  assert.equal(f.llamadas[0].cmd, '/otra/plutil');
  assert.deepEqual(await leerPlistJson({ ruta: RUTA, execFile: f.execFile, rutaPlutil: 'plutil' }), { ok: false });
  assert.deepEqual(await leerPlistJson({ ruta: 'relativa.plist', execFile: f.execFile }), { ok: false });
  assert.deepEqual(await leerPlistJson({ ruta: 42, execFile: f.execFile }), { ok: false });
  assert.equal(f.llamadas.length, 1);
});

test('plist: sin execFile no ejecuta nada y da ok:false', async () => {
  assert.deepEqual(await leerPlistJson({ ruta: RUTA }), { ok: false });
});

test('plist: error del proceso, JSON malo o algo que no es objeto dan ok:false', async () => {
  assert.deepEqual(await leerPlistJson({ ruta: RUTA, execFile: falso({ error: new Error('x') }).execFile }), { ok: false });
  assert.deepEqual(await leerPlistJson({ ruta: RUTA, execFile: falso({ salida: '{no es json' }).execFile }), { ok: false });
  for (const salida of ['[]', '"texto"', '7', 'null']) {
    assert.deepEqual(await leerPlistJson({ ruta: RUTA, execFile: falso({ salida }).execFile }), { ok: false }, salida);
  }
});
