import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { conTemporal } from './apoyo/temporal.mjs';
import { correrEnHijo } from './apoyo/hijo.mjs';
import { MINUTO_MS } from '../../recolector/constantes.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../recolector');
const modulo = (n) => pathToFileURL(path.join(RAIZ, n)).href;
const fifo = (ruta) => execFileSync('mkfifo', [ruta]);
const FALLA = JSON.stringify({ ok: false, codigo: 'FUENTE' });

/** Corre `cuerpo` en un hijo y exige que termine, y devuelva lo esperado. */
async function exigir(d, cuerpo, args, esperado) {
  const { salida, colgado } = await correrEnHijo(d, cuerpo, args);
  assert.equal(colgado, false, 'el hijo se colgo con un FIFO');
  assert.equal(salida, esperado);
}

test('fifo: BANDEJA.md que es un FIFO da FUENTE sin colgarse', async () => {
  await conTemporal(async (d) => {
    fifo(path.join(d, 'BANDEJA.md'));
    const cuerpo = `import { leerBandeja } from '${modulo('fuente-bandeja.mjs')}'; process.stdout.write(JSON.stringify(await leerBandeja({ archivo: process.argv[2] })));`;
    await exigir(d, cuerpo, [path.join(d, 'BANDEJA.md')], FALLA);
  });
});

test('fifo: sesiones.log que es un FIFO da FUENTE sin colgarse', async () => {
  await conTemporal(async (d) => {
    fifo(path.join(d, 'sesiones.log'));
    const cuerpo = `import { leerRolesSesion } from '${modulo('fuente-sesiones.mjs')}'; process.stdout.write(JSON.stringify(await leerRolesSesion({ archivo: process.argv[2] })));`;
    await exigir(d, cuerpo, [path.join(d, 'sesiones.log')], FALLA);
  });
});

test('fifo: un archivo del vigia que es un FIFO da FUENTE sin colgarse', async () => {
  await conTemporal(async (d) => {
    const vigia = path.join(d, 'vigia');
    fs.mkdirSync(vigia);
    for (const n of ['BI', 'piweb', 'Inversiones']) fs.writeFileSync(path.join(vigia, n), '0\n');
    fifo(path.join(vigia, 'PI'));
    const cuerpo = `import { leerVigia } from '${modulo('fuente-vigia.mjs')}'; process.stdout.write(JSON.stringify(await leerVigia({ carpeta: process.argv[2] })));`;
    await exigir(d, cuerpo, [vigia], FALLA);
  });
});

test('fifo: estado.json que es un FIFO da FUENTE sin colgarse', async () => {
  await conTemporal(async (d) => {
    const dir = path.join(d, 'estado');
    fs.mkdirSync(dir, { mode: 0o700 });
    fifo(path.join(dir, 'estado.json'));
    const cuerpo = `import { leerEstado } from '${modulo('estado.mjs')}'; process.stdout.write(JSON.stringify(await leerEstado({ dir: process.argv[2] })));`;
    await exigir(d, cuerpo, [dir], FALLA);
  });
});

test('fifo: una transcripcion que se vuelve FIFO entre el listado y la apertura no cuelga y cuenta como lectura fallida', async () => {
  await conTemporal(async (d) => {
    fifo(path.join(d, 'x.jsonl'));
    const cuerpo = `import { leerArchivos, estadoInicial } from '${modulo('sesiones-incremental.mjs')}'; const r = await leerArchivos({ estado: estadoInicial(), archivos: [process.argv[2]], ahoraMs: Date.now() }); process.stdout.write(JSON.stringify(r.fallidas));`;
    await exigir(d, cuerpo, [path.join(d, 'x.jsonl')], '1');
  });
});

test('fifo: un *.jsonl FIFO reciente dentro de proyectos se salta sin colgarse', async () => {
  await conTemporal(async (d) => {
    const proyectos = path.join(d, 'proyectos');
    fs.mkdirSync(path.join(proyectos, 'p1'), { recursive: true });
    fifo(path.join(proyectos, 'p1', 'x.jsonl'));
    const cuerpo = `import { listarRecientes } from '${modulo('fuente-sesiones.mjs')}'; const r = await listarRecientes({ proyectos: process.argv[2], ahoraMs: Date.now(), ventanaMs: 86400000 }); process.stdout.write(JSON.stringify({ ok: Array.isArray(r) }));`;
    await exigir(d, cuerpo, [proyectos], JSON.stringify({ ok: true }));
  });
});

test('fifo: un archivo normal sigue leyendose igual en el hijo (la prueba no es vacia)', async () => {
  await conTemporal(async (d) => {
    fs.writeFileSync(path.join(d, 'BANDEJA.md'), '- [ ] **Para CEO IDC · 13-12** x\n');
    const cuerpo = `import { leerBandeja } from '${modulo('fuente-bandeja.mjs')}'; const r = await leerBandeja({ archivo: process.argv[2] }); process.stdout.write(JSON.stringify(r.valor.length));`;
    await exigir(d, cuerpo, [path.join(d, 'BANDEJA.md')], '1');
    assert.ok(MINUTO_MS > 0);
  });
});
