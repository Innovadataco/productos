// cerebro-2: leerContenido(proyectos) da, además de la actividad, lo último que hizo cada rol y los mensajes entre sesiones.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { leerContenido, leerActividad } from '../../recolector/fuente-sesiones.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { asistente, texto, herramienta, enviar, entrante } from './apoyo/transcripcion.mjs';

const AHORA = Date.parse('2026-12-17T15:20:00Z');
const MIN = 60 * 1000;
const SESIONES = [{ id: 's-lider', rol: 'lider' }, { id: 's-dev', rol: 'desarrollo_cerebro' }, { id: 's-fab', rol: 'fabrica_cerebro' }];

function escribir(d, carpeta, nombre, lineas) {
  const dir = path.join(d, carpeta);
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, nombre);
  fs.writeFileSync(f, `${lineas.join('\n')}\n`);
  fs.utimesSync(f, new Date(AHORA - MIN), new Date(AHORA - MIN));
}

test('contenido: da la actividad, la última acción de cada rol y los mensajes (saliente y entrante, sin duplicar)', async () => {
  await conTemporal(async (d) => {
    escribir(d, 'proy-a', 'uno.jsonl', [
      asistente('s-lider', AHORA - 3 * MIN, [enviar('Fábrica Cerebro', 'Revisa el plan <b>x</b>')]),
      asistente('s-lider', AHORA - 2 * MIN, [herramienta('Bash', { description: 'Corre algo' })]),
    ]);
    escribir(d, 'proy-b', 'dos.jsonl', [
      entrante('s-fab', AHORA - 3 * MIN + 1000, 'Revisa el plan <b>x</b>', 'Líder de Fábrica'),
      asistente('s-dev', AHORA - MIN, [texto('Escribiendo el informe')]),
    ]);
    const r = await leerContenido({ proyectos: d, sesiones: SESIONES, ahoraMs: AHORA });
    assert.equal(r.ok, true);
    assert.deepEqual(r.valor.actividad, { lider: AHORA - 2 * MIN, fabrica_cerebro: AHORA - 3 * MIN + 1000, desarrollo_cerebro: AHORA - MIN });
    assert.equal(r.valor.acciones.lider.texto, 'Bash', 'sin comando no hay subcomando ni argumentos que mostrar');
    assert.equal(r.valor.acciones.desarrollo_cerebro.texto, 'Escribiendo el informe');
    assert.equal(r.valor.acciones.fabrica_cerebro, undefined);
    assert.equal(r.valor.mensajes.length, 1);
    assert.deepEqual({ ...r.valor.mensajes[0] }, {
      tipo: 'SESION_MSG', ms: AHORA - 3 * MIN, de: 'lider', para: 'fabrica_cerebro', para_nombre: 'Fábrica Cerebro', texto: 'resumen inventado', detalle: 'Revisa el plan <b>x</b>',
    });
    assert.ok(Object.isFrozen(r));
  });
});

test('contenido: la actividad por rol coincide con la de leerActividad (las reglas de estado no cambian)', async () => {
  await conTemporal(async (d) => {
    escribir(d, 'p', 'a.jsonl', [asistente('s-lider', AHORA - 5 * MIN, [texto('a')]), asistente('s-dev', AHORA - 90 * MIN, [texto('b')])]);
    const nuevo = await leerContenido({ proyectos: d, sesiones: SESIONES, ahoraMs: AHORA });
    const viejo = await leerActividad({ proyectos: d, sesiones: SESIONES, ahoraMs: AHORA });
    assert.deepEqual({ ...nuevo.valor.actividad }, { ...viejo.valor });
  });
});

test('contenido: sin carpeta de proyectos o con la mayoría de los archivos ilegibles da FUENTE', async () => {
  assert.deepEqual({ ...(await leerContenido({ proyectos: 'relativa', sesiones: [], ahoraMs: AHORA })) }, { ok: false, codigo: 'FUENTE' });
  await conTemporal(async (d) => {
    assert.deepEqual({ ...(await leerContenido({ proyectos: path.join(d, 'no-existe'), sesiones: [], ahoraMs: AHORA })) }, { ok: false, codigo: 'FUENTE' });
    const dir = path.join(d, 'p');
    fs.mkdirSync(dir);
    fs.mkdirSync(path.join(dir, 'no-es-archivo.jsonl'));
    escribir(d, 'p', 'bien.jsonl', [asistente('s-dev', AHORA - MIN, [texto('x')])]);
    assert.equal((await leerContenido({ proyectos: d, sesiones: SESIONES, ahoraMs: AHORA })).ok, true);
  });
});
