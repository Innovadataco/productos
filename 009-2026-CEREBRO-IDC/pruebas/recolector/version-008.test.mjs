// Monitor 5 · la version de 008 y la hora en que cambio: `<estado>/version-008.json` = {formato, version, desde_ms}. Datos inventados;
// la consulta es una `salud` falsa. Una linea base (primera observacion) NO es un despliegue.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { crearVersion008, decidirVersion008, ARCHIVO_VERSION_008, FORMATO_VERSION_008, AVISO_VERSION_008 } from '../../recolector/version-008.mjs';
import { dependenciasReales } from '../../recolector/recolectar.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { MINUTO_MS, HORA_MS } from '../../recolector/constantes.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { montarEscenario, AHORA } from './apoyo/escenario.mjs';
import { entorno } from './apoyo/repo-git.mjs';
import { validarFoto as simulado } from './apoyo/validar-simulado.mjs';

const V1 = 'a1b2c3d4e5f6';
const V2 = '0f9e8d7c6b5a';
const T1 = AHORA;
const T2 = AHORA + 7 * MINUTO_MS;
const T3 = AHORA + 2 * HORA_MS;
const buena = (version) => ({ ok: true, valor: { version } });
const FALLA = { ok: false };

/** Una `salud` falsa que da, en orden, lo que se le diga (la ultima se repite). */
const saludCon = (...respuestas) => {
  let i = 0;
  return { leer: async () => { const r = respuestas[Math.min(i, respuestas.length - 1)]; i += 1; if (r instanceof Error) throw r; return r; } };
};
const archivo = (dir) => path.join(dir, ARCHIVO_VERSION_008);
const leerArchivo = (dir) => JSON.parse(fs.readFileSync(archivo(dir), 'utf8'));
const md5 = (dir) => crypto.createHash('md5').update(fs.readFileSync(archivo(dir))).digest('hex');
const nuevo = (dir, salud, avisos = []) => crearVersion008({ dir, salud, registrar: (l) => avisos.push(l) });

test('decidir: la primera observacion es una linea base (desde null); la misma version la conserva; un cambio fija la hora; volver a una anterior tambien es cambio', () => {
  assert.deepEqual({ ...decidirVersion008(null, V1, T1) }, { version: V1, desde_ms: null, cambio: true });
  assert.deepEqual({ ...decidirVersion008({ version: V1, desde_ms: null }, V1, T2) }, { version: V1, desde_ms: null, cambio: false });
  assert.deepEqual({ ...decidirVersion008({ version: V1, desde_ms: null }, V2, T2) }, { version: V2, desde_ms: T2, cambio: true });
  assert.deepEqual({ ...decidirVersion008({ version: V2, desde_ms: T2 }, V2, T3) }, { version: V2, desde_ms: T2, cambio: false });
  assert.deepEqual({ ...decidirVersion008({ version: V2, desde_ms: T2 }, V1, T3) }, { version: V1, desde_ms: T3, cambio: true });
});

test('primera observacion: devuelve la version SIN hora de despliegue y guarda {formato, version, desde_ms: null} con modo 600', async () => {
  await conTemporal(async (dir) => {
    const v = nuevo(dir, saludCon(buena(V1)));
    const r = await v.leer(T1);
    assert.deepEqual({ ...r }, { version: V1, desplegadoMs: null });
    assert.deepEqual(leerArchivo(dir), { formato: FORMATO_VERSION_008, version: V1, desde_ms: null });
    assert.equal(fs.statSync(archivo(dir)).mode & 0o777, 0o600);
    assert.deepEqual(fs.readdirSync(dir), [ARCHIVO_VERSION_008], 'sin temporales sobrantes');
  });
});

test('la misma version en la corrida siguiente no escribe ni cambia nada; cuando la version cambia, desde_ms es la hora de esa foto y se conserva', async () => {
  await conTemporal(async (dir) => {
    const v = nuevo(dir, saludCon(buena(V1), buena(V1), buena(V2), buena(V2)));
    await v.leer(T1);
    const antes = md5(dir);
    assert.deepEqual({ ...(await v.leer(T2)) }, { version: V1, desplegadoMs: null });
    assert.equal(md5(dir), antes, 'el archivo no se reescribe sin cambio');
    assert.deepEqual({ ...(await v.leer(T3)) }, { version: V2, desplegadoMs: T3 });
    assert.deepEqual(leerArchivo(dir), { formato: FORMATO_VERSION_008, version: V2, desde_ms: T3 });
    assert.deepEqual({ ...(await v.leer(T3 + HORA_MS)) }, { version: V2, desplegadoMs: T3 }, 'la hora del cambio se conserva');
  });
});

test('volver a una version anterior cuenta como cambio', async () => {
  await conTemporal(async (dir) => {
    const v = nuevo(dir, saludCon(buena(V1), buena(V2), buena(V1)));
    await v.leer(T1); await v.leer(T2);
    assert.deepEqual({ ...(await v.leer(T3)) }, { version: V1, desplegadoMs: T3 });
  });
});

test('una nueva instancia (otro arranque del residente) sigue desde el archivo, no desde la memoria', async () => {
  await conTemporal(async (dir) => {
    await nuevo(dir, saludCon(buena(V1), buena(V2))).leer(T1);
    await nuevo(dir, saludCon(buena(V2))).leer(T2);
    const r = await nuevo(dir, saludCon(buena(V2))).leer(T3);
    assert.deepEqual({ ...r }, { version: V2, desplegadoMs: T2 });
  });
});

test('si la consulta falla (falla, lanza, forma rara): sin dato, y lo guardado queda intacto; al volver, la hora se conserva', async () => {
  await conTemporal(async (dir) => {
    const v = nuevo(dir, saludCon(buena(V1), buena(V2), FALLA, new Error('x'), { ok: true }, null, buena(V2)));
    await v.leer(T1); await v.leer(T2);
    const antes = md5(dir);
    for (let i = 0; i < 4; i += 1) assert.equal(await v.leer(T3), null);
    assert.equal(md5(dir), antes);
    assert.deepEqual({ ...(await v.leer(T3)) }, { version: V2, desplegadoMs: T2 });
  });
});

test('una version observada con forma rara (no son 12 hexadecimales) es sin dato y no se guarda', async () => {
  await conTemporal(async (dir) => {
    for (const version of ['local', 'A1B2C3D4E5F6', 'a1b2c3d4e5f', 'a'.repeat(40), 7, null, undefined, '../x']) {
      assert.equal(await nuevo(dir, saludCon(buena(version))).leer(T1), null, String(version));
    }
    assert.equal(fs.existsSync(archivo(dir)), false);
  });
});

test('archivo dañado o con formato raro: nueva linea base (desde null), sin cortar', async () => {
  const MALOS = [
    'no es json', '', '[]', 'null', '7',
    JSON.stringify({ formato: 2, version: V1, desde_ms: T1 }),
    JSON.stringify({ formato: FORMATO_VERSION_008, version: V1.toUpperCase(), desde_ms: T1 }),
    JSON.stringify({ formato: FORMATO_VERSION_008, version: 'a'.repeat(40), desde_ms: T1 }),
    JSON.stringify({ formato: FORMATO_VERSION_008, version: V1, desde_ms: -1 }),
    JSON.stringify({ formato: FORMATO_VERSION_008, version: V1, desde_ms: 1.5 }),
    JSON.stringify({ formato: FORMATO_VERSION_008, version: V1, desde_ms: String(T1) }),
    JSON.stringify({ formato: FORMATO_VERSION_008, version: V1 }),
    JSON.stringify({ formato: FORMATO_VERSION_008, version: V1, desde_ms: T1, extra: 'x' }),
    `${JSON.stringify({ formato: FORMATO_VERSION_008, version: V1, desde_ms: T1 })}${' '.repeat(2048)}`,
  ];
  for (const contenido of MALOS) {
    await conTemporal(async (dir) => {
      fs.writeFileSync(archivo(dir), contenido);
      const r = await nuevo(dir, saludCon(buena(V1))).leer(T2);
      assert.deepEqual({ ...r }, { version: V1, desplegadoMs: null }, contenido.slice(0, 40));
      assert.deepEqual(leerArchivo(dir), { formato: FORMATO_VERSION_008, version: V1, desde_ms: null });
    });
  }
});

test('un enlace o una carpeta donde va el archivo no se siguen ni se leen: linea base', async () => {
  await conTemporal(async (dir) => {
    const ajeno = path.join(dir, 'ajeno.json');
    fs.writeFileSync(ajeno, JSON.stringify({ formato: FORMATO_VERSION_008, version: V2, desde_ms: T1 }));
    fs.symlinkSync(ajeno, archivo(dir));
    const r = await nuevo(dir, saludCon(buena(V1))).leer(T2);
    assert.deepEqual({ ...r }, { version: V1, desplegadoMs: null }, 'no leyo lo del enlace');
  });
  await conTemporal(async (dir) => {
    fs.mkdirSync(archivo(dir));
    const r = await nuevo(dir, saludCon(buena(V1))).leer(T2);
    assert.deepEqual({ ...r }, { version: V1, desplegadoMs: null });
  });
});

test('si no se puede guardar, igual devuelve lo observado y deja el aviso fijo (sin ruta ni version)', async () => {
  await conTemporal(async (dir) => {
    const avisos = [];
    const inexistente = path.join(dir, 'no-existe');
    const r = await nuevo(inexistente, saludCon(buena(V1)), avisos).leer(T1);
    assert.deepEqual({ ...r }, { version: V1, desplegadoMs: null });
    assert.deepEqual(avisos, [AVISO_VERSION_008]);
    assert.equal(AVISO_VERSION_008, 'aviso: version 008 no guardada');
    assert.equal(JSON.stringify(avisos).includes(V1), false);
  });
});

test('nunca lanza: una `salud` que lanza, un ahoraMs invalido o un registrar que lanza dan sin dato', async () => {
  await conTemporal(async (dir) => {
    assert.equal(await nuevo(dir, saludCon(new Error('x'))).leer(T1), null);
    for (const ahora of [NaN, Infinity, -1, 1.5, '1', null, undefined]) assert.equal(await nuevo(dir, saludCon(buena(V1))).leer(ahora), null, String(ahora));
    const sinCarpeta = crearVersion008({ dir: path.join(dir, 'x'), salud: saludCon(buena(V1)), registrar: () => { throw new Error('y'); } });
    assert.deepEqual({ ...(await sinCarpeta.leer(T1)) }, { version: V1, desplegadoMs: null });
  });
});

test('el archivo guarda solo formato, version y desde_ms: ni URL, ni host, ni estado de la consulta', async () => {
  await conTemporal(async (dir) => {
    await nuevo(dir, saludCon(buena(V1), buena(V2))).leer(T1);
    assert.deepEqual(Object.keys(leerArchivo(dir)), ['formato', 'version', 'desde_ms']);
  });
});

test('dependenciasReales: sin --salud-008 `leerVersion008` da null y no hay red ni archivo; con la opcion y una consulta falsa, el cambio de version queda con su hora', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d);
    const git = crearGit({ entorno: entorno(AHORA) });
    const sin = dependenciasReales({ config: esc.config, validarFoto: simulado, git });
    assert.equal(typeof sin.leerVersion008, 'function');
    assert.equal(await sin.leerVersion008(AHORA), null);
    assert.equal(fs.existsSync(path.join(esc.rutas.estado, ARCHIVO_VERSION_008)), false);

    const sha = (c) => c.repeat(40);
    const respuestas = [sha('a'), sha('a'), sha('b')];
    const llamadas = [];
    const pedirSalud = async (a) => {
      llamadas.push(a.host);
      return { status: 200, tipo: 'application/json', cuerpo: Buffer.from(JSON.stringify({ version: respuestas[llamadas.length - 1] })) };
    };
    const con = dependenciasReales({
      config: { ...esc.config, salud008: 'https://salud.host-inventado.example/api/x' }, validarFoto: simulado, git, pedirSalud, resolverSalud: async () => [],
    });
    assert.deepEqual({ ...(await con.leerVersion008(AHORA)) }, { version: 'a'.repeat(12), desplegadoMs: null });
    assert.deepEqual({ ...(await con.leerVersion008(AHORA + 2 * MINUTO_MS)) }, { version: 'a'.repeat(12), desplegadoMs: null });
    assert.deepEqual({ ...(await con.leerVersion008(AHORA + 4 * MINUTO_MS)) }, { version: 'b'.repeat(12), desplegadoMs: AHORA + 4 * MINUTO_MS });
    assert.deepEqual(llamadas, ['salud.host-inventado.example', 'salud.host-inventado.example', 'salud.host-inventado.example']);
  });
});

test('dependenciasReales: dentro del latido la consulta de salud no se repite, y un fallo deja el aviso fijo por el registrar', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d);
    const git = crearGit({ entorno: entorno(AHORA) });
    let pedidas = 0;
    const avisos = [];
    const deps = dependenciasReales({
      config: { ...esc.config, salud008: 'https://salud.host-inventado.example/api/x' }, validarFoto: simulado, git,
      registrar: (l) => avisos.push(l), pedirSalud: async () => { pedidas += 1; throw new Error('caida'); },
    });
    assert.equal(await deps.leerVersion008(AHORA), null);
    assert.equal(await deps.leerVersion008(AHORA + 1), null);
    assert.equal(pedidas, 1);
    assert.deepEqual(avisos.filter((l) => l.includes('salud')), ['aviso: salud 008 no disponible']);
  });
});
