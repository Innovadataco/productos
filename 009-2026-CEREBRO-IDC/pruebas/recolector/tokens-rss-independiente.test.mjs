// Tokens: el resultado del lector NO depende del RSS real del proceso que corre las pruebas.
// Causa del rojo del CI (Linux, node 22): las pruebas de tokens.test.mjs no inyectaban `rss`; la prueba de
// «un millón de respuestas» dejaba el proceso con más de 256 MiB y las siguientes veían la pasada cortada
// (sin_leer > 0, descartadas 0). En Mac el máximo del archivo queda en el borde del tope y no se notaba.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { crearAgregado } from '../../recolector/tokens-agregado.mjs';
import { crearLector, TOPE_RSS_PASADA } from '../../recolector/tokens-lector.mjs';
import { crearContadorTokens } from '../../recolector/tokens.mjs';
import { instanteBogota } from '../../recolector/tiempo.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { SIN_RSS } from './apoyo/sin-rss.mjs';

const AHORA = instanteBogota({ anio: 2026, mes: 12, dia: 17, hora: 23, minuto: 59 });
const MIB = 2 ** 20;
const LASTRE_MIB = 320; // más que el tope de 256 MiB: con el RSS real el lector siempre cortaría
const DIEZ_GIB = 10 * 2 ** 30;
const SESIONES = 3;

const respuesta = (n) => JSON.stringify({
  type: 'assistant', sessionId: 'sesion-inventada-1', uuid: `u-${n}`, requestId: `req_${n}`,
  timestamp: new Date(instanteBogota({ anio: 2026, mes: 12, dia: 17, hora: 9, minuto: 0 }) + n).toISOString(),
  message: { id: `msg_${n}`, model: 'modelo-inventado', usage: { input_tokens: 1, output_tokens: 2, cache_creation_input_tokens: 3, cache_read_input_tokens: 4 } },
});

function montar(raiz) {
  const proyecto = path.join(raiz, 'proyecto-inventado-uno');
  fs.mkdirSync(proyecto, { recursive: true });
  for (let i = 0; i < SESIONES; i += 1) fs.writeFileSync(path.join(proyecto, `sesion-${i}.jsonl`), `${respuesta(i)}\n`);
}

async function leerTodo(raiz, extra) {
  const agregado = crearAgregado({ anio: 2026, mes: 12 });
  const lector = crearLector({ proyectos: raiz, agregado, ...extra });
  let r;
  do { r = await lector.avanzar({ ahoraMs: AHORA }); } while (!r.terminado);
  return { r, total: agregado.instantanea(AHORA).hoy.total };
}

/** Retiene memoria de verdad (la rellena para que sea residente) mientras corre `fn`. */
async function conLastre(fn) {
  let lastre = Buffer.alloc(LASTRE_MIB * MIB, 1);
  try {
    assert.ok(process.memoryUsage.rss() > TOPE_RSS_PASADA, 'precondición: el RSS real pasa el tope de la pasada');
    return await fn(lastre.length);
  } finally { lastre = null; }
}

test('con el RSS real por encima del tope, un lector con sonda inyectada lee todo y no corta', async () => {
  await conTemporal(async (raiz) => {
    montar(raiz);
    await conLastre(async () => {
      const { r, total } = await leerTodo(raiz, { rss: SIN_RSS });
      assert.equal(r.cortada, false);
      assert.equal(r.sinLeer, 0);
      assert.equal(total, SESIONES * (1 + 2 + 3 + 4));
    });
  });
});

test('la sonda inyectada manda: 10 GiB corta la pasada aunque el RSS real sea bajo', async () => {
  await conTemporal(async (raiz) => {
    montar(raiz);
    const { r } = await leerTodo(raiz, { rss: () => DIEZ_GIB });
    assert.equal(r.cortada, true);
    assert.ok(r.sinLeer >= 1);
  });
});

test('el contador con sonda inyectada no cambia con el RSS real alto: sin_leer 0 y la cifra completa', async () => {
  await conTemporal(async (raiz) => {
    montar(raiz);
    await conLastre(async () => {
      const contador = crearContadorTokens({ rss: SIN_RSS, proyectos: raiz, reloj: () => AHORA, registrar: () => {} });
      await contador.esperarPrimeraPasada();
      const t = await contador.leer(AHORA);
      contador.detener();
      assert.equal(t.hoy.total, SESIONES * (1 + 2 + 3 + 4));
      assert.equal(t.sin_leer, 0);
    });
  });
});

/** Las líneas de un texto que llaman a una de las cuatro construcciones sin una sonda `rss:` en la misma línea. */
const CONSTRUCCIONES = /\b(crearLector|crearContadorTokens|reconstruirTokens|recuperarHuecos)\(/;
export const sinSonda = (texto) => texto.split('\n').filter((l) => CONSTRUCCIONES.test(l) && !l.includes('rss:'));

test('candado: toda prueba que construye un lector, un contador, una reconstrucción o una recuperación inyecta `rss`', () => {
  assert.deepEqual(sinSonda('const c = crearContadorTokens({ proyectos, reloj });'), ['const c = crearContadorTokens({ proyectos, reloj });']);
  assert.deepEqual(sinSonda('const c = crearContadorTokens({ rss: SIN_RSS, proyectos });'), []);
  const aqui = path.dirname(new URL(import.meta.url).pathname);
  const archivos = fs.readdirSync(aqui).filter((n) => n.endsWith('.test.mjs') && n !== path.basename(new URL(import.meta.url).pathname));
  assert.ok(archivos.length > 20);
  const infractores = archivos.flatMap((n) => sinSonda(fs.readFileSync(path.join(aqui, n), 'utf8')).map((l) => `${n}: ${l.trim().slice(0, 80)}`));
  assert.deepEqual(infractores, []);
});
