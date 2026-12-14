import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { leerRolesSesion, leerActividad } from '../../recolector/fuente-sesiones.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { MINUTO_MS } from '../../recolector/constantes.mjs';

const AHORA = Date.parse('2027-01-15T15:00:00Z');
const MIN = MINUTO_MS;
const iso = (ms) => new Date(ms).toISOString();
const S1 = 'sesion-inventada-0001';
const S2 = 'sesion-inventada-0002';
const S3 = 'sesion-inventada-0003';

const linea = (id, clave, fecha = '2027-01-15 09:00:00') => `${fecha} ROL ${id} ${clave}`;
const escribirLog = (d, lineas) => { const a = path.join(d, 'sesiones.log'); fs.writeFileSync(a, `${lineas.join('\n')}\n`); return a; };
const pares = (r) => r.valor.map((s) => `${s.id}=${s.rol}`).sort();

test('sesiones.log: lee las lineas "<fecha> <hora> ROL <id> <clave>" con clave de la lista cerrada', async () => {
  await conTemporal(async (d) => {
    const archivo = escribirLog(d, [linea(S1, 'fabrica_inv'), linea(S2, 'lider'), linea(S3, 'desarrollo_cerebro')]);
    const r = await leerRolesSesion({ archivo });
    assert.equal(r.ok, true);
    assert.deepEqual(pares(r), [`${S1}=fabrica_inv`, `${S2}=lider`, `${S3}=desarrollo_cerebro`].sort());
    assert.ok(Object.isFrozen(r));
  });
});

test('sesiones.log: descarta lineas mal formadas y claves desconocidas, sin normalizar', async () => {
  await conTemporal(async (d) => {
    const archivo = escribirLog(d, [
      linea(S1, 'fabrica_pix'),
      linea(S1, 'Fabrica_PI'),
      linea(S1, 'fabrica pi'),
      linea(S1, 'Líder de Fábrica'),
      linea(S1, 'fabrica_pi extra'),
      `2027-01-15 09:00:00 ROL ${S1}`,
      `2027-01-15 09:00 ROL ${S1} lider`,
      `15-01-2027 09:00:00 ROL ${S1} lider`,
      `2027-01-15 09:00:00 rol ${S1} lider`,
      `2027-01-15  09:00:00 ROL ${S1} lider`,
      `2027-01-15 09:00:00 ROL id con espacios lider`,
      `2027-01-15 09:00:00 ROL ${'a'.repeat(65)} lider`,
      `basura sin formato`,
      '',
      linea(S2, 'desarrollo_pi'),
    ]);
    const r = await leerRolesSesion({ archivo });
    assert.deepEqual(pares(r), [`${S2}=desarrollo_pi`]);
  });
});

test('sesiones.log: para una misma sesion manda su ultima linea', async () => {
  await conTemporal(async (d) => {
    const archivo = escribirLog(d, [linea(S1, 'fabrica_pi'), linea(S2, 'lider'), linea(S1, 'desarrollo_pi'), `${linea(S2, 'lider_raro')}`]);
    const r = await leerRolesSesion({ archivo });
    assert.deepEqual(pares(r), [`${S1}=desarrollo_pi`, `${S2}=lider`].sort());
  });
});

test('sesiones.log: acepta fin de linea CRLF', async () => {
  await conTemporal(async (d) => {
    const archivo = path.join(d, 'sesiones.log');
    fs.writeFileSync(archivo, `${linea(S1, 'lider')}\r\n${linea(S2, 'fabrica_pi')}\r\n`);
    assert.equal((await leerRolesSesion({ archivo })).valor.length, 2);
  });
});

test('sesiones.log: ausente, vacio como carpeta o enlace da FUENTE; vacio de contenido da lista vacia', async () => {
  await conTemporal(async (d) => {
    fs.mkdirSync(path.join(d, 'carpeta.log'));
    fs.writeFileSync(path.join(d, 'real.log'), linea(S1, 'lider'));
    fs.symlinkSync(path.join(d, 'real.log'), path.join(d, 'enlace.log'));
    fs.writeFileSync(path.join(d, 'vacio.log'), '');
    for (const n of ['no-existe.log', 'carpeta.log', 'enlace.log']) {
      assert.deepEqual({ ...(await leerRolesSesion({ archivo: path.join(d, n) })) }, { ok: false, codigo: 'FUENTE' }, n);
    }
    assert.deepEqual({ ...(await leerRolesSesion({ archivo: 'relativo.log' })) }, { ok: false, codigo: 'FUENTE' });
    const vacio = await leerRolesSesion({ archivo: path.join(d, 'vacio.log') });
    assert.deepEqual([...vacio.valor], []);
  });
});

test('sesiones.log: de un archivo mayor de 4 MB solo se lee la cola, sin tomar una linea cortada', async () => {
  await conTemporal(async (d) => {
    const archivo = path.join(d, 'sesiones.log');
    const relleno = 'x'.repeat(5 * 1024 * 1024);
    fs.writeFileSync(archivo, `${linea(S3, 'fabrica_inv')}\n${relleno}\n${linea(S1, 'fabrica_pi')}\n`);
    const r = await leerRolesSesion({ archivo });
    assert.deepEqual(pares(r), [`${S1}=fabrica_pi`]);
  });
});

// ---------- transcripciones ----------

const evento = (id, type, ms, extra = {}) => JSON.stringify({ type, timestamp: iso(ms), sessionId: id, ...extra });

function escribirTranscripcion(proyectos, carpeta, nombre, lineas, edadMin = 1) {
  const dir = path.join(proyectos, carpeta);
  fs.mkdirSync(dir, { recursive: true });
  const archivo = path.join(dir, nombre);
  fs.writeFileSync(archivo, `${lineas.join('\n')}\n`);
  const t = new Date(AHORA - edadMin * MIN);
  fs.utimesSync(archivo, t, t);
  return archivo;
}

const SESIONES = [{ id: S1, rol: 'fabrica_inv' }, { id: S2, rol: 'lider' }, { id: S3, rol: 'desarrollo_pi' }];

async function actividad(proyectos, sesiones = SESIONES) {
  return leerActividad({ proyectos, sesiones, ahoraMs: AHORA });
}

test('actividad: cuentan solo las lineas con type user o assistant, y gana la mas reciente', async () => {
  await conTemporal(async (d) => {
    escribirTranscripcion(d, 'p1', `${S1}.jsonl`, [
      evento(S1, 'user', AHORA - 30 * MIN),
      evento(S1, 'assistant', AHORA - 10 * MIN),
      evento(S1, 'system', AHORA - 1 * MIN),
      evento(S1, 'summary', AHORA - 1 * MIN),
      evento(S1, 'file-history-snapshot', AHORA - 1 * MIN),
      evento(S1, 'queue-operation', AHORA - 1 * MIN),
    ]);
    const r = await actividad(d);
    assert.equal(r.ok, true);
    assert.deepEqual({ ...r.valor }, { fabrica_inv: AHORA - 10 * MIN });
    assert.ok(Object.isFrozen(r));
  });
});

test('actividad: una sesion sin linea ROL no cuenta', async () => {
  await conTemporal(async (d) => {
    escribirTranscripcion(d, 'p1', 'otra.jsonl', [evento('sesion-sin-rol', 'user', AHORA - MIN)]);
    assert.deepEqual({ ...(await actividad(d)).valor }, {});
  });
});

test('actividad: una linea ilegible se descarta y las demas se leen', async () => {
  await conTemporal(async (d) => {
    escribirTranscripcion(d, 'p1', `${S1}.jsonl`, [
      '{no es json con secreto-555',
      '[]', '5', 'null', '"texto"', '',
      JSON.stringify({ type: 'user', timestamp: 'ayer', sessionId: S1 }),
      JSON.stringify({ type: 'user', timestamp: iso(AHORA - 5 * MIN) }),
      JSON.stringify({ type: 'user', sessionId: S1 }),
      JSON.stringify({ type: 7, timestamp: iso(AHORA - 5 * MIN), sessionId: S1 }),
      JSON.stringify({ type: 'user', timestamp: iso(AHORA - 5 * MIN), sessionId: { a: 1 } }),
      evento(S1, 'user', AHORA - 20 * MIN),
    ]);
    const r = await actividad(d);
    assert.deepEqual({ ...r.valor }, { fabrica_inv: AHORA - 20 * MIN });
  });
});

test('actividad: una marca de tiempo en el futuro (mas de 5 min) se descarta', async () => {
  await conTemporal(async (d) => {
    escribirTranscripcion(d, 'p1', `${S1}.jsonl`, [evento(S1, 'user', AHORA + 6 * MIN), evento(S1, 'user', AHORA - 20 * MIN)]);
    assert.deepEqual({ ...(await actividad(d)).valor }, { fabrica_inv: AHORA - 20 * MIN });
  });
});

test('actividad: solo el primer nivel de cada carpeta de proyecto, y solo *.jsonl', async () => {
  await conTemporal(async (d) => {
    escribirTranscripcion(d, 'p1', `${S1}.jsonl`, [evento(S1, 'user', AHORA - 50 * MIN)]);
    escribirTranscripcion(path.join(d, 'p1', S1), 'subagents', 'agente.jsonl', [evento(S1, 'user', AHORA - MIN)]);
    escribirTranscripcion(d, 'p1', 'notas.txt', [evento(S1, 'user', AHORA - MIN)]);
    escribirTranscripcion(d, 'p1', 'x.jsonl.bak', [evento(S1, 'user', AHORA - MIN)]);
    fs.writeFileSync(path.join(d, 'suelto.jsonl'), `${evento(S1, 'user', AHORA - MIN)}\n`);
    assert.deepEqual({ ...(await actividad(d)).valor }, { fabrica_inv: AHORA - 50 * MIN });
  });
});

test('actividad: un archivo sin cambios en mas de 61 minutos ni se lee', async () => {
  await conTemporal(async (d) => {
    escribirTranscripcion(d, 'p1', `${S1}.jsonl`, [evento(S1, 'user', AHORA - 30 * MIN)], 62);
    escribirTranscripcion(d, 'p1', `${S2}.jsonl`, [evento(S2, 'user', AHORA - 50 * MIN)], 60);
    assert.deepEqual({ ...(await actividad(d)).valor }, { lider: AHORA - 50 * MIN });
  });
});

test('actividad: dos sesiones del mismo rol dan la actividad mas reciente', async () => {
  await conTemporal(async (d) => {
    escribirTranscripcion(d, 'p1', `${S1}.jsonl`, [evento(S1, 'user', AHORA - 40 * MIN)]);
    escribirTranscripcion(d, 'p2', `${S2}.jsonl`, [evento(S2, 'assistant', AHORA - 4 * MIN)]);
    const sesiones = [{ id: S1, rol: 'lider' }, { id: S2, rol: 'lider' }];
    assert.deepEqual({ ...(await actividad(d, sesiones)).valor }, { lider: AHORA - 4 * MIN });
  });
});

test('actividad (criterio 3): el contenido de la sesion nunca llega al resultado', async () => {
  await conTemporal(async (d) => {
    escribirTranscripcion(d, 'p1', `${S1}.jsonl`, [
      evento(S1, 'user', AHORA - 5 * MIN, { message: { role: 'user', content: 'monto 9.999.999 y clave-SECRETA-123 en /Users/inventado' }, cwd: '/Users/inventado/proyecto', usage: { input_tokens: 777777 } }),
      evento(S1, 'assistant', AHORA - 4 * MIN, { message: { content: [{ type: 'text', text: 'respuesta-privada-xyz' }] }, uuid: 'uuid-inventado-1' }),
    ]);
    const r = await actividad(d);
    assert.deepEqual({ ...r.valor }, { fabrica_inv: AHORA - 4 * MIN });
    const texto = JSON.stringify(r);
    for (const dato of ['9.999.999', 'SECRETA', '/Users', 'privada', '777777', 'uuid', S1]) assert.equal(texto.includes(dato), false, dato);
  });
});

test('actividad: una carpeta de proyecto sin permiso o un enlace se saltan sin fallar', async () => {
  await conTemporal(async (d) => {
    escribirTranscripcion(d, 'p1', `${S1}.jsonl`, [evento(S1, 'user', AHORA - 5 * MIN)]);
    const cerrada = path.join(d, 'cerrada');
    escribirTranscripcion(d, 'cerrada', `${S2}.jsonl`, [evento(S2, 'user', AHORA - MIN)]);
    fs.chmodSync(cerrada, 0o000);
    const fuera = path.join(d, '..', `fuera-${path.basename(d)}`);
    fs.mkdirSync(fuera);
    try {
      fs.writeFileSync(path.join(fuera, `${S3}.jsonl`), `${evento(S3, 'user', AHORA - MIN)}\n`);
      fs.symlinkSync(fuera, path.join(d, 'enlace'));
      const r = await actividad(d);
      assert.equal(r.ok, true);
      assert.deepEqual({ ...r.valor }, { fabrica_inv: AHORA - 5 * MIN });
    } finally {
      fs.chmodSync(cerrada, 0o700);
      fs.rmSync(fuera, { recursive: true, force: true });
    }
  });
});

test('actividad: carpeta de proyectos ausente, que no sea carpeta o relativa da FUENTE', async () => {
  await conTemporal(async (d) => {
    fs.writeFileSync(path.join(d, 'archivo'), 'x');
    for (const p of [path.join(d, 'no-existe'), path.join(d, 'archivo'), 'relativa', undefined]) {
      assert.deepEqual({ ...(await actividad(p)) }, { ok: false, codigo: 'FUENTE' }, String(p));
    }
  });
});

test('actividad: sin sesiones o con proyectos vacios da un objeto vacio', async () => {
  await conTemporal(async (d) => {
    assert.deepEqual({ ...(await actividad(d)).valor }, {});
    escribirTranscripcion(d, 'p1', `${S1}.jsonl`, [evento(S1, 'user', AHORA - MIN)]);
    assert.deepEqual({ ...(await actividad(d, [])).valor }, {});
  });
});

test('actividad: un transcripcion de 20 000 lineas se lee entera', async () => {
  await conTemporal(async (d) => {
    const lineas = [];
    for (let i = 0; i < 20_000; i += 1) lineas.push(evento(S1, i % 2 ? 'assistant' : 'user', AHORA - 59 * MIN + i, { message: 'x'.repeat(50) }));
    escribirTranscripcion(d, 'p1', `${S1}.jsonl`, lineas);
    const r = await actividad(d);
    assert.equal(r.valor.fabrica_inv, AHORA - 59 * MIN + 19_999);
  });
});

// ---------- lecturas fallidas y orden por antiguedad ----------

/** Deja una transcripcion que existe y es reciente pero no se puede abrir. */
function transcripcionIlegible(proyectos, nombre) {
  const archivo = escribirTranscripcion(proyectos, 'p1', nombre, ['x'], 1);
  fs.chmodSync(archivo, 0o000);
  return archivo;
}

test('actividad: si fallan todas las transcripciones recientes da FUENTE', async () => {
  await conTemporal(async (d) => {
    transcripcionIlegible(d, 'a.jsonl');
    transcripcionIlegible(d, 'b.jsonl');
    assert.deepEqual({ ...(await actividad(d)) }, { ok: false, codigo: 'FUENTE' });
  });
});

test('actividad: si fallan mas de la mitad da FUENTE; la mitad exacta todavia sigue', async () => {
  await conTemporal(async (d) => {
    escribirTranscripcion(d, 'p1', `${S1}.jsonl`, [evento(S1, 'user', AHORA - 5 * MIN)]);
    transcripcionIlegible(d, 'a.jsonl');
    assert.equal((await actividad(d)).ok, true);
    transcripcionIlegible(d, 'b.jsonl');
    assert.equal((await actividad(d)).ok, false);
  });
});

test('actividad: un archivo suelto que falla entre varios buenos no frena la lectura', async () => {
  await conTemporal(async (d) => {
    escribirTranscripcion(d, 'p1', `${S1}.jsonl`, [evento(S1, 'user', AHORA - 5 * MIN)]);
    escribirTranscripcion(d, 'p1', `${S2}.jsonl`, [evento(S2, 'user', AHORA - 6 * MIN)]);
    escribirTranscripcion(d, 'p1', `${S3}.jsonl`, [evento(S3, 'user', AHORA - 7 * MIN)]);
    transcripcionIlegible(d, 'a.jsonl');
    const r = await actividad(d);
    assert.equal(r.ok, true);
    assert.deepEqual(Object.keys(r.valor).sort(), ['desarrollo_pi', 'fabrica_inv', 'lider']);
  });
});

test('actividad: si hay mas archivos que el maximo se leen los mas recientes, no los primeros del listado', async () => {
  await conTemporal(async (d) => {
    const ids = [['sesion-inventada-0a', 50], ['sesion-inventada-0b', 40], ['sesion-inventada-0c', 3], ['sesion-inventada-0d', 2]];
    const sesiones = ids.map(([id], i) => ({ id, rol: ['lider', 'fabrica_pi', 'fabrica_inv', 'desarrollo_inv'][i] }));
    for (const [id, edad] of ids) escribirTranscripcion(d, 'p1', `${id}.jsonl`, [evento(id, 'user', AHORA - edad * MIN)], edad);
    const r = await leerActividad({ proyectos: d, sesiones, ahoraMs: AHORA, maximoArchivos: 2 });
    assert.deepEqual(Object.keys(r.valor).sort(), ['desarrollo_inv', 'fabrica_inv']);
  });
});
