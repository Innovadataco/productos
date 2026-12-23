// Fechas imposibles en las historias y aviso fijo cuando la historia por día es ilegible. Datos inventados.
import test from 'node:test';
import { SIN_RSS } from './apoyo/sin-rss.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { filaValida, leerHistoria } from '../../recolector/historia-tokens.mjs';
import { filaHoraValida } from '../../recolector/historia-hora.mjs';
import { crearContadorTokens } from '../../recolector/tokens.mjs';
import { FORMATOS_FECHA } from '../../sitio/esquema/fecha-bogota.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { instante, linea, montar } from './apoyo/transcripciones-tokens.mjs';

const dia = (fecha) => ({ fecha, roles: { lider: [1, 0, 0, 0] }, origen: 'reconstruido' });

test('las fechas que no existen en el calendario (o absurdas) se rechazan: 2026-02-31, 2026-04-31, 0000-01-01, y 29 de febrero solo en bisiesto', () => {
  for (const mala of ['2026-02-31', '2026-04-31', '2026-02-29', '0000-01-01', '1999-12-31']) assert.equal(filaValida(dia(mala)), false, mala);
  for (const buena of ['2026-12-31', '2028-02-29', '2026-02-28']) assert.equal(filaValida(dia(buena)), true, buena);
  assert.equal(FORMATOS_FECHA.hora('2026-02-31T10'), false);
  assert.equal(FORMATOS_FECHA.iso('2026-02-31T10:00:00-05:00'), false);
  assert.equal(filaHoraValida({ hora: '2026-04-31T10', roles: { lider: 1 } }), false);
  assert.equal(filaHoraValida({ hora: '2026-12-31T23', roles: { lider: 1 } }), true);
});

test('una fila con fecha imposible y vieja no fija completo_desde: se salta al leer', async () => {
  await conTemporal(async (raiz) => {
    const ruta = path.join(raiz, 'dia.jsonl');
    fs.writeFileSync(ruta, `${JSON.stringify(dia('2026-02-31'))}\n${JSON.stringify(dia('2026-12-10'))}\n`, { mode: 0o600 });
    assert.equal((await leerHistoria(ruta)).valor.completoDesde, '2026-12-10');
  });
});

test('B5: con la historia por día ilegible (un enlace simbólico) el contador avisa con una línea fija, nunca en silencio', async () => {
  await conTemporal(async (raiz) => {
    const ahora = instante(12, 0, 30);
    fs.mkdirSync(path.join(raiz, 'proyectos'));
    montar(path.join(raiz, 'proyectos'), [{ conv: 'conv-l', lineas: [linea({ ms: instante(11, 9, 0), id: 'a', req: 'r-a', sesion: 'conv-l', uso: [7, 0, 0, 0] })] }], ahora);
    fs.writeFileSync(path.join(raiz, 'real.jsonl'), '', { mode: 0o600 });
    fs.symlinkSync(path.join(raiz, 'real.jsonl'), path.join(raiz, 'dia.jsonl'));
    const avisos = [];
    const contador = crearContadorTokens({ rss: SIN_RSS, proyectos: path.join(raiz, 'proyectos'), reloj: () => ahora, registrar: (l) => avisos.push(l), historia: path.join(raiz, 'dia.jsonl') });
    await contador.esperarPrimeraPasada();
    const t = await contador.leer(ahora, { roles: new Map([['conv-l', 'lider']]), estado: { sesiones: {}, nombres: {} } });
    contador.detener();
    assert.equal(t.por_rol.completo_desde, null);
    assert.deepEqual(avisos.filter((l) => l.includes('historia')), ['aviso: tokens historia ilegible']);
    assert.equal(avisos.join('').includes(raiz), false);
  });
});
