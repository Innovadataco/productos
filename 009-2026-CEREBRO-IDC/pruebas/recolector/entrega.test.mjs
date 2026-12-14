import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { entregar, releerArchivo } from '../../recolector/entrega.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { instantanea } from './apoyo/instantanea.mjs';

const FOTO = Buffer.from('{"esquema":"cerebro-1"}\n');
const OTRA = Buffer.from('{"otra":1}\n');
const ENTREGA = { ok: false, codigo: 'ENTREGA' };
const modo = (ruta) => fs.statSync(ruta).mode & 0o777;
const TEMPORAL = `.foto.json.tmp-${process.pid}`;

/** Carpeta de entrega con la pagina (archivos y carpetas que no son de la foto), como en `publicado/`. */
async function conCarpeta(fn) {
  return conTemporal(async (d) => {
    const dir = path.join(d, 'publicado');
    fs.mkdirSync(dir, { mode: 0o750 });
    fs.writeFileSync(path.join(dir, 'index.html'), '<html>pagina inventada</html>\n');
    fs.mkdirSync(path.join(dir, 'app'));
    fs.writeFileSync(path.join(dir, 'app', 'app.js'), 'export const x = 1;\n');
    fs.mkdirSync(path.join(dir, 'esquema'));
    fs.writeFileSync(path.join(dir, 'esquema', 'esquema.mjs'), 'export const y = 2;\n');
    return fn({ dir, d });
  });
}

const PAGINA = ['index.html', 'app', 'esquema'];
const sinFoto = (dir) => fs.readdirSync(dir).filter((n) => n !== 'foto.json').sort();

test('entrega: escribe solo foto.json con los mismos bytes y en modo 600', async () => {
  await conCarpeta(async ({ dir }) => {
    const r = await entregar({ dir, bytes: FOTO });
    assert.deepEqual({ ...r }, { ok: true, valor: true });
    assert.ok(fs.readFileSync(path.join(dir, 'foto.json')).equals(FOTO));
    assert.equal(modo(path.join(dir, 'foto.json')), 0o600);
    assert.ok(Object.isFrozen(r));
  });
});

test('entrega: no escribe foto.sha256 ni deja ningun temporal; la carpeta solo gana foto.json', async () => {
  await conCarpeta(async ({ dir }) => {
    await entregar({ dir, bytes: FOTO });
    assert.deepEqual(fs.readdirSync(dir).sort(), ['app', 'esquema', 'foto.json', 'index.html']);
    assert.equal(fs.existsSync(path.join(dir, 'foto.sha256')), false);
  });
});

test('entrega: el modo sale 600 aunque la mascara del proceso sea estricta', async () => {
  await conCarpeta(async ({ dir }) => {
    const previa = process.umask(0o077);
    try {
      await entregar({ dir, bytes: FOTO });
    } finally {
      process.umask(previa);
    }
    assert.equal(modo(path.join(dir, 'foto.json')), 0o600);
  });
});

test('entrega: una foto nueva reemplaza a la anterior', async () => {
  await conCarpeta(async ({ dir }) => {
    await entregar({ dir, bytes: FOTO });
    await entregar({ dir, bytes: OTRA });
    assert.ok(fs.readFileSync(path.join(dir, 'foto.json')).equals(OTRA));
    assert.deepEqual(sinFoto(dir), [...PAGINA].sort());
  });
});

test('entrega: el temporal esta en la misma carpeta y se llama .foto.json.tmp-<pid>', async () => {
  await conCarpeta(async ({ dir }) => {
    const vistos = [];
    const renombrar = async (de, a) => { vistos.push([path.dirname(de), path.basename(de), a]); fs.renameSync(de, a); };
    await entregar({ dir, bytes: FOTO, renombrar });
    assert.deepEqual(vistos, [[dir, TEMPORAL, path.join(dir, 'foto.json')]]);
  });
});

test('entrega: la pagina (index.html, app/ y esquema/) queda intacta, byte a byte y mtime a mtime', async () => {
  await conCarpeta(async ({ dir }) => {
    const antes = instantanea(dir);
    delete antes['.'];
    for (const bytes of [FOTO, OTRA]) await entregar({ dir, bytes });
    const despues = instantanea(dir);
    delete despues['.'];
    delete despues['foto.json'];
    assert.deepEqual(despues, antes);
  });
});

test('entrega: la carpeta no tiene que estar vacia (la pagina vive ahi)', async () => {
  await conCarpeta(async ({ dir }) => {
    assert.ok(fs.readdirSync(dir).length > 0);
    assert.equal((await entregar({ dir, bytes: FOTO })).ok, true);
  });
});

test('entrega: carpeta inexistente, archivo, enlace o relativa da ENTREGA y no escribe nada', async () => {
  await conCarpeta(async ({ dir, d }) => {
    const archivo = path.join(d, 'archivo');
    fs.writeFileSync(archivo, 'x');
    fs.symlinkSync(dir, path.join(d, 'enlace'));
    const antes = instantanea(dir);
    for (const malo of [path.join(d, 'no-existe'), archivo, path.join(d, 'enlace'), 'relativa', undefined, null, '']) {
      assert.deepEqual({ ...(await entregar({ dir: malo, bytes: FOTO })) }, ENTREGA, String(malo));
    }
    assert.deepEqual(instantanea(dir), antes);
    assert.equal(fs.readFileSync(archivo, 'utf8'), 'x');
  });
});

test('entrega: bytes que no son un Buffer o estan vacios dan ENTREGA', async () => {
  await conCarpeta(async ({ dir }) => {
    for (const malo of ['texto', new Uint8Array([1]), Buffer.alloc(0), null, undefined]) {
      assert.deepEqual({ ...(await entregar({ dir, bytes: malo })) }, ENTREGA);
    }
    assert.equal(fs.existsSync(path.join(dir, 'foto.json')), false);
  });
});

test('entrega: la carpeta con escritura para grupo u otros da ENTREGA y no escribe nada', async () => {
  await conCarpeta(async ({ dir }) => {
    for (const permisos of [0o770, 0o777, 0o722, 0o702, 0o720]) {
      fs.chmodSync(dir, permisos);
      assert.deepEqual({ ...(await entregar({ dir, bytes: FOTO })) }, ENTREGA, permisos.toString(8));
    }
    fs.chmodSync(dir, 0o750);
    assert.deepEqual(fs.readdirSync(dir).sort(), [...PAGINA].sort());
  });
});

test('entrega: la carpeta con lectura para otros (755) sigue siendo valida', async () => {
  await conCarpeta(async ({ dir }) => {
    fs.chmodSync(dir, 0o755);
    assert.equal((await entregar({ dir, bytes: FOTO })).ok, true);
  });
});

test('entrega: la carpeta que no es del usuario del proceso da ENTREGA', async () => {
  await conCarpeta(async ({ dir }) => {
    assert.deepEqual({ ...(await entregar({ dir, bytes: FOTO, uid: process.getuid() + 1 })) }, ENTREGA);
    assert.equal(fs.existsSync(path.join(dir, 'foto.json')), false);
  });
});

test('entrega: un foto.json que es un enlace da ENTREGA y no se toca ni se sigue', async () => {
  await conCarpeta(async ({ dir, d }) => {
    const objetivo = path.join(d, 'objetivo');
    fs.writeFileSync(objetivo, 'intacto');
    fs.symlinkSync(objetivo, path.join(dir, 'foto.json'));
    assert.deepEqual({ ...(await entregar({ dir, bytes: FOTO })) }, ENTREGA);
    assert.equal(fs.readFileSync(objetivo, 'utf8'), 'intacto');
    assert.equal(fs.lstatSync(path.join(dir, 'foto.json')).isSymbolicLink(), true);
    assert.equal(fs.existsSync(path.join(dir, TEMPORAL)), false);
  });
});

test('entrega: un foto.json que no es un archivo regular (carpeta) da ENTREGA y no se toca', async () => {
  await conCarpeta(async ({ dir }) => {
    fs.mkdirSync(path.join(dir, 'foto.json'));
    fs.writeFileSync(path.join(dir, 'foto.json', 'dentro.txt'), 'x');
    assert.deepEqual({ ...(await entregar({ dir, bytes: FOTO })) }, ENTREGA);
    assert.deepEqual(fs.readdirSync(path.join(dir, 'foto.json')), ['dentro.txt']);
  });
});

// ---------- relectura y sha256 por dentro ----------

test('entrega: relee el temporal y compara su sha256 antes del rename (orden releer, rename, sync)', async () => {
  await conCarpeta(async ({ dir }) => {
    const orden = [];
    const releer = async (ruta) => { orden.push(`releer:${path.basename(ruta)}`); return releerArchivo(ruta); };
    const renombrar = async (de, a) => { orden.push('rename'); fs.renameSync(de, a); };
    const sincronizar = async () => { orden.push('sync'); };
    assert.equal((await entregar({ dir, bytes: FOTO, releer, renombrar, sincronizar })).ok, true);
    assert.deepEqual(orden, [`releer:${TEMPORAL}`, 'rename', 'sync']);
  });
});

test('entrega: si lo releido no cuadra con el sha256 esperado da ENTREGA, borra el temporal y deja la foto anterior', async () => {
  await conCarpeta(async ({ dir }) => {
    await entregar({ dir, bytes: FOTO });
    let renombrado = false;
    const r = await entregar({
      dir, bytes: OTRA, releer: async () => Buffer.from('{"corrupta":1}\n'), renombrar: async () => { renombrado = true; },
    });
    assert.deepEqual({ ...r }, ENTREGA);
    assert.equal(renombrado, false);
    assert.ok(fs.readFileSync(path.join(dir, 'foto.json')).equals(FOTO));
    assert.equal(fs.existsSync(path.join(dir, TEMPORAL)), false);
  });
});

test('entrega: un temporal danado de verdad en disco (se le agrega un byte antes de releerlo) da ENTREGA', async () => {
  await conCarpeta(async ({ dir }) => {
    const releer = async (ruta) => { fs.appendFileSync(ruta, 'x'); return releerArchivo(ruta); };
    assert.deepEqual({ ...(await entregar({ dir, bytes: FOTO, releer })) }, ENTREGA);
    assert.equal(fs.existsSync(path.join(dir, 'foto.json')), false);
    assert.equal(fs.existsSync(path.join(dir, TEMPORAL)), false);
  });
});

test('entrega: si la relectura falla (lanza) da ENTREGA sin texto de la excepcion y sin temporal', async () => {
  await conCarpeta(async ({ dir }) => {
    const r = await entregar({ dir, bytes: FOTO, releer: async () => { throw new Error('texto-secreto-777'); } });
    assert.deepEqual({ ...r }, ENTREGA);
    assert.equal(JSON.stringify(r).includes('secreto'), false);
    assert.equal(fs.existsSync(path.join(dir, TEMPORAL)), false);
  });
});

// ---------- fallas ----------

test('entrega: si falla el rename queda la foto anterior intacta y ningun temporal', async () => {
  await conCarpeta(async ({ dir }) => {
    await entregar({ dir, bytes: FOTO });
    const r = await entregar({ dir, bytes: OTRA, renombrar: async () => { throw new Error('falla de prueba'); } });
    assert.deepEqual({ ...r }, ENTREGA);
    assert.ok(fs.readFileSync(path.join(dir, 'foto.json')).equals(FOTO));
    assert.deepEqual(sinFoto(dir), [...PAGINA].sort());
  });
});

test('entrega: si no se puede escribir el temporal queda la foto anterior y nada mas', async () => {
  await conCarpeta(async ({ dir }) => {
    await entregar({ dir, bytes: FOTO });
    fs.chmodSync(dir, 0o500);
    try {
      assert.deepEqual({ ...(await entregar({ dir, bytes: OTRA })) }, ENTREGA);
    } finally {
      fs.chmodSync(dir, 0o750);
    }
    assert.ok(fs.readFileSync(path.join(dir, 'foto.json')).equals(FOTO));
    assert.deepEqual(sinFoto(dir), [...PAGINA].sort());
  });
});

test('entrega: el error no lleva texto de la excepcion ni de los bytes', async () => {
  await conCarpeta(async ({ dir }) => {
    const r = await entregar({ dir, bytes: Buffer.from('secreto-777\n'), renombrar: async () => { throw new Error('secreto-777 en /ruta/real'); } });
    assert.equal(JSON.stringify(r).includes('secreto'), false);
  });
});

// ---------- fsync de la carpeta ----------

test('entrega: se sincroniza la carpeta una vez y despues del rename', async () => {
  await conCarpeta(async ({ dir }) => {
    const orden = [];
    const renombrar = async (de, a) => { orden.push(`rename:${path.basename(a)}`); fs.renameSync(de, a); };
    const sincronizar = async (ruta) => { orden.push(`sync:${ruta === dir}`); };
    assert.equal((await entregar({ dir, bytes: FOTO, renombrar, sincronizar })).ok, true);
    assert.deepEqual(orden, ['rename:foto.json', 'sync:true']);
  });
});

test('entrega: si falla la sincronizacion de la carpeta da ENTREGA sin texto de la excepcion', async () => {
  await conCarpeta(async ({ dir }) => {
    const r = await entregar({ dir, bytes: FOTO, sincronizar: async () => { throw new Error('texto-secreto-de-prueba'); } });
    assert.deepEqual({ ...r }, ENTREGA);
    assert.equal(JSON.stringify(r).includes('texto-secreto'), false);
  });
});

test('entrega: si falla el rename no se sincroniza la carpeta', async () => {
  await conCarpeta(async ({ dir }) => {
    let llamadas = 0;
    const r = await entregar({ dir, bytes: FOTO, renombrar: async () => { throw new Error('x'); }, sincronizar: async () => { llamadas += 1; } });
    assert.deepEqual({ ...r }, ENTREGA);
    assert.equal(llamadas, 0);
  });
});

test('entrega: la sincronizacion real de la carpeta funciona (sin inyectar nada)', async () => {
  await conCarpeta(async ({ dir }) => {
    assert.equal((await entregar({ dir, bytes: FOTO })).ok, true);
  });
});

// ---------- limpieza de temporales ----------

test('entrega: al empezar borra los .foto.json.tmp-* (archivos regulares, de cualquier edad) y nada mas', async () => {
  await conCarpeta(async ({ dir, d }) => {
    const borrar = ['.foto.json.tmp-1', '.foto.json.tmp-99999', '.foto.json.tmp-abc123'];
    const quedan = ['.foto.sha256.tmp-1', '.otro.json.tmp-1', 'foto.json.tmp-1', '.foto.json.tmpx-1', '.foto.json', 'otra-cosa.txt'];
    for (const n of [...borrar, ...quedan]) fs.writeFileSync(path.join(dir, n), 'x');
    const viejo = new Date(Date.now() - 5 * 3_600_000);
    fs.utimesSync(path.join(dir, borrar[0]), viejo, viejo);
    fs.writeFileSync(path.join(d, 'destino-ajeno'), 'no se toca');
    fs.symlinkSync(path.join(d, 'destino-ajeno'), path.join(dir, '.foto.json.tmp-777'));
    fs.mkdirSync(path.join(dir, '.foto.json.tmp-888'));
    assert.equal((await entregar({ dir, bytes: FOTO })).ok, true);
    assert.deepEqual(fs.readdirSync(dir).sort(), [...quedan, '.foto.json.tmp-777', '.foto.json.tmp-888', 'foto.json', ...PAGINA].sort());
    assert.equal(fs.readFileSync(path.join(d, 'destino-ajeno'), 'utf8'), 'no se toca');
  });
});

test('entrega: un temporal que quedo con el mismo nombre (mismo pid) no impide la entrega', async () => {
  await conCarpeta(async ({ dir }) => {
    fs.writeFileSync(path.join(dir, TEMPORAL), 'resto de otra corrida');
    assert.equal((await entregar({ dir, bytes: FOTO })).ok, true);
    assert.ok(fs.readFileSync(path.join(dir, 'foto.json')).equals(FOTO));
    assert.equal(fs.existsSync(path.join(dir, TEMPORAL)), false);
  });
});

test('entrega: con una carpeta que no vale no se borra ningun temporal', async () => {
  await conCarpeta(async ({ dir }) => {
    fs.writeFileSync(path.join(dir, '.foto.json.tmp-1'), 'x');
    fs.chmodSync(dir, 0o770);
    assert.deepEqual({ ...(await entregar({ dir, bytes: FOTO })) }, ENTREGA);
    fs.chmodSync(dir, 0o750);
    assert.equal(fs.existsSync(path.join(dir, '.foto.json.tmp-1')), true);
  });
});
