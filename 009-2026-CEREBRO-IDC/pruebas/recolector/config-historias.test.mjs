// Rutas de las historias de tokens y fecha de la reconstrucción: colisiones, carpetas, nombres y tope de antigüedad. Datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { leerConfig, OPCIONES } from '../../recolector/config.mjs';
import { agregarDias } from '../../recolector/historia-tokens.mjs';
import { ejecutar } from '../../recolector/principal.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { instante } from './apoyo/transcripciones-tokens.mjs';

const BASE = OPCIONES.flatMap((o) => [o, `/ruta/inventada${o}`]);
const con = (...extra) => leerConfig([...BASE, ...extra]);
const FALLA = { ok: false, codigo: 'CONFIG' };

test('las dos historias no pueden ser el mismo archivo (la poda borraría las filas de día)', () => {
  assert.deepEqual({ ...con('--historia-tokens', '/estado/h.jsonl', '--historia-hora', '/estado/h.jsonl') }, FALLA);
  assert.equal(con('--historia-tokens', '/estado/dia.jsonl', '--historia-hora', '/estado/hora.jsonl').ok, true);
});

test('una historia no puede estar dentro de --entrega ni ser igual a otra ruta de la configuración', () => {
  for (const opcion of ['--historia-tokens', '--historia-hora']) {
    assert.deepEqual({ ...con(opcion, '/ruta/inventada--entrega/h.jsonl') }, FALLA, `${opcion} dentro de la entrega`);
    assert.deepEqual({ ...con(opcion, '/ruta/inventada--bandeja') }, FALLA, `${opcion} igual a --bandeja`);
    assert.deepEqual({ ...con(opcion, '/ruta/inventada--sesiones-log') }, FALLA, `${opcion} igual a --sesiones-log`);
  }
});

test('el nombre del archivo: de 1 a 64 caracteres [A-Za-z0-9._-], sin espacios; y no puede ser una carpeta existente', async () => {
  for (const malo of ['/estado/con espacio.jsonl', `/estado/${'a'.repeat(65)}`, '/estado/ñandú.jsonl']) {
    assert.deepEqual({ ...con('--historia-hora', malo) }, FALLA, malo);
  }
  assert.equal(con('--historia-hora', `/estado/${'a'.repeat(64)}`).ok, true);
  await conTemporal(async (raiz) => {
    assert.deepEqual({ ...con('--historia-tokens', raiz) }, FALLA, 'una carpeta');
  });
});

test('agregarDias: rechaza ANTES de escribir lo que dejaría el archivo por encima del tope de lectura y no es cuadrática con muchas filas', async () => {
  await conTemporal(async (raiz) => {
    const ruta = path.join(raiz, 'dia.jsonl');
    const fila = (fecha) => ({ fecha, roles: { lider: [1, 0, 0, 0] }, origen: 'reconstruido' });
    const muchas = Array.from({ length: 2 ** 14 }, (_, i) => fila(new Date(Date.UTC(1970, 0, 1 + i)).toISOString().slice(0, 10)));
    const inicio = Date.now();
    const r = await agregarDias(ruta, muchas);
    assert.ok(Date.now() - inicio < 2 ** 13, 'con Set es lineal');
    assert.equal(r.ok, true);
    const tam = fs.statSync(ruta).size;
    const tope = await agregarDias(ruta, Array.from({ length: 2 ** 17 }, (_, i) => fila(new Date(Date.UTC(2100, 0, 1 + i)).toISOString().slice(0, 10))));
    assert.deepEqual({ ok: tope.ok, codigo: tope.codigo }, { ok: false, codigo: 'TOPE' });
    assert.equal(fs.statSync(ruta).size, tam, 'no escribió nada del lote que pasaba el tope');
  });
});

test('--reconstruir-tokens: una fecha futura o de más de 60 días atrás es CONFIG, con línea fija y sin tocar nada', async () => {
  await conTemporal(async (raiz) => {
    const estado = path.join(raiz, 'estado');
    fs.mkdirSync(estado);
    const rutas = Object.fromEntries(OPCIONES.map((o) => [o, path.join(raiz, `ficticio${o}`)]));
    Object.assign(rutas, { '--estado': estado, '--proyectos': path.join(raiz, 'proyectos'), '--sesiones-log': path.join(raiz, 'sesiones.log') });
    const historia = path.join(raiz, 'dia.jsonl');
    const hoy = instante(3, 10, 0);
    for (const fecha of ['1000-01-01', '2026-09-01', '2026-12-04', '2099-01-01']) {
      const salida = [];
      const codigo = await ejecutar([...Object.entries(rutas).flat(), '--reconstruir-tokens', fecha, '--historia-tokens', historia], { ahoraMs: hoy, escribir: (l) => salida.push(l) });
      assert.equal(codigo, 20, fecha);
      assert.deepEqual(salida, ['tokens no reconstruidos · la fecha pedida es futura o de mas de 60 dias atras']);
      assert.equal(fs.existsSync(historia), false);
      assert.equal(fs.existsSync(path.join(estado, 'recolector.candado')), false);
    }
  });
});
