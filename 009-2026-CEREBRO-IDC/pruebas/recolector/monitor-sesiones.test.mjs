// Monitor de trabajo, fuentes de sesion: las senales de etapa y la ultima llamada de cada sesion (datos inventados).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { leerLinea, aplicarLineas, estadoInicial } from '../../recolector/sesiones-incremental.mjs';
import { leerFuentes, REGISTRO } from '../../recolector/fuentes.mjs';
import { dependenciasReales } from '../../recolector/recolectar.mjs';
import { MINUTO_MS } from '../../recolector/constantes.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { asistente, herramienta, texto } from './apoyo/transcripcion.mjs';
import { plantarClave } from './apoyo/clave.mjs';

const AHORA = Date.parse('2027-01-15T15:00:00Z');
const RUTA_009 = '/x/009-2026-CEREBRO-IDC/recolector/a.mjs';

test('leerLinea: una edicion en la carpeta de un proyecto deja su senal y su ultima llamada, sin la ruta', () => {
  const linea = leerLinea(asistente('s1', AHORA, [herramienta('Edit', { file_path: RUTA_009 })]), AHORA);
  assert.deepEqual(linea.senales, [{ etapa: 'CONSTRUYE', proyecto: '009' }]);
  assert.deepEqual(linea.ultima, { herramienta: 'Edit', objetivo: null, proyecto: '009' });
  assert.ok(!JSON.stringify({ s: linea.senales, u: linea.ultima }).includes('recolector'));
});

test('leerLinea: un Agent con subagent_type de la lista deja PLAN y su objetivo; fuera de la lista no deja senal', () => {
  const planner = leerLinea(asistente('s1', AHORA, [herramienta('Agent', { subagent_type: 'planner' })]), AHORA);
  assert.deepEqual(planner.senales, [{ etapa: 'PLAN', proyecto: null }]);
  assert.deepEqual(planner.ultima, { herramienta: 'Agent', objetivo: 'planner', proyecto: null });
  const otro = leerLinea(asistente('s1', AHORA, [herramienta('Agent', { subagent_type: 'general-purpose' })]), AHORA);
  assert.equal(otro.senales, undefined);
  assert.deepEqual(otro.ultima, { herramienta: 'Agent', objetivo: null, proyecto: null });
});

test('leerLinea: una linea de solo texto no trae senales ni ultima (su forma no cambia)', () => {
  const linea = leerLinea(asistente('s1', AHORA, [texto('hola')]), AHORA);
  assert.equal(Object.hasOwn(linea, 'senales'), false);
  assert.equal(Object.hasOwn(linea, 'ultima'), false);
});

test('aplicarLineas: la sesion acumula la ultima hora de cada senal y su ultima llamada; una linea vieja no la pisa', () => {
  const lineas = [
    asistente('s1', AHORA - 10 * MINUTO_MS, [herramienta('Agent', { subagent_type: 'planner' })]),
    asistente('s1', AHORA - 2 * MINUTO_MS, [herramienta('Edit', { file_path: RUTA_009 })]),
    asistente('s1', AHORA - 5 * MINUTO_MS, [herramienta('Agent', { subagent_type: 'planner' })]),
  ];
  const e = aplicarLineas(estadoInicial(), lineas, { ahoraMs: AHORA, carpeta: 'p1' });
  const s = e.sesiones.s1;
  assert.deepEqual(s.etapas, { 'PLAN|-': AHORA - 5 * MINUTO_MS, 'CONSTRUYE|009': AHORA - 2 * MINUTO_MS });
  assert.deepEqual(s.ultima, { ms: AHORA - 2 * MINUTO_MS, herramienta: 'Edit', objetivo: null, proyecto: '009' });
});

test('aplicarLineas: una sesion sin llamadas de etapa queda sin `etapas` ni `ultima` (estado como antes)', () => {
  const e = aplicarLineas(estadoInicial(), [asistente('s1', AHORA, [texto('hola')])], { ahoraMs: AHORA, carpeta: 'p1' });
  assert.equal(Object.hasOwn(e.sesiones.s1, 'etapas'), false);
  assert.equal(Object.hasOwn(e.sesiones.s1, 'ultima'), false);
});

const sesionBase = { ms: 5, accion: null, carpeta: 'p1', tarea: null, titulo: null };
const cargar = async (d, sesion) => {
  plantarClave(d);
  fs.writeFileSync(path.join(d, 'sesiones.json'), JSON.stringify({ version: 3, archivos: {}, sesiones: { s1: sesion }, mensajes: [], llamadas: [], nombres: {} }));
  const deps = dependenciasReales({ config: { estado: d, integracionDetalle: false }, validarFoto: () => ({ ok: true }), git: async () => ({ ok: false }) });
  const original = process.stderr.write;
  process.stderr.write = () => true;
  try { return await deps.leerEstadoSesiones(); } finally { process.stderr.write = original; }
};

test('sesiones.json v3: `etapas` y `ultima` son opcionales; con forma buena cargan y con mala forma se descarta el estado', async () => {
  await conTemporal(async (d) => {
    assert.equal(Object.keys((await cargar(d, sesionBase)).sesiones).length, 1, 'un estado viejo sin los campos carga');
    const bien = { ...sesionBase, etapas: { 'PLAN|-': 5 }, ultima: { ms: 5, herramienta: 'Edit', objetivo: null, proyecto: '009' } };
    assert.deepEqual((await cargar(d, bien)).sesiones.s1.etapas, { 'PLAN|-': 5 });
    const malos = [
      { etapas: 7 }, { etapas: { 'PLAN|-': 'x' } }, { etapas: { 'PLAN|-': 5 }, ultima: 'x' }, { ultima: { ms: 'x', herramienta: 'E' } },
      { ultima: { ms: 5, herramienta: 7 } }, { etapas: [5] },
    ];
    for (const m of malos) {
      assert.deepEqual({ ...(await cargar(d, { ...sesionBase, ...m })).sesiones }, {}, JSON.stringify(m));
    }
  });
});

test('fuentes: sesiones entrega `registros` (los de Monitor) y el registro de fuentes no cambia', async () => {
  assert.equal(REGISTRO.length, 8);
  await conTemporal(async (d) => {
    const log = path.join(d, 'sesiones.log');
    fs.writeFileSync(log, '2027-01-15 09:00:00 ROL s1 desarrollo_cerebro\n');
    const proyectos = path.join(d, 'proyectos');
    fs.mkdirSync(path.join(proyectos, 'p1'), { recursive: true });
    const archivo = path.join(proyectos, 'p1', 's1.jsonl');
    fs.writeFileSync(archivo, `${asistente('s1', AHORA - MINUTO_MS, [herramienta('Agent', { subagent_type: 'planner' })])}\n`);
    fs.utimesSync(archivo, new Date(AHORA - MINUTO_MS), new Date(AHORA - MINUTO_MS));
    const deps = { leerEstadoSesiones: async () => estadoInicial(), registrar: () => {} };
    const sesiones = REGISTRO.find((f) => f.nombre === 'sesiones');
    const r = await sesiones.leer({ sesionesLog: log, proyectos, integracionDetalle: false, dominioPropio: null }, deps, AHORA, {});
    assert.equal(r.ok, true);
    assert.deepEqual(r.valor.registros.map((x) => [x.rol, x.proyecto, Object.keys(x.etapas)]), [['desarrollo_cerebro', '009', ['PLAN']]]);
  });
  assert.equal(typeof leerFuentes, 'function');
});
