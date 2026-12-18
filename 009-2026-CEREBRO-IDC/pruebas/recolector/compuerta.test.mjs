import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { compuerta } from '../../recolector/compuerta.mjs';
import { leerFuentes } from '../../recolector/fuentes.mjs';
import { dependenciasReales } from '../../recolector/recolectar.mjs';
import { SALIDAS, salidaCaida } from '../../recolector/config.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { entorno } from './apoyo/repo-git.mjs';
import { validarFoto as simulado } from './apoyo/validar-simulado.mjs';
import { montarEscenario, listar, AHORA } from './apoyo/escenario.mjs';

const git = crearGit({ entorno: entorno(AHORA) });
const AQUI = path.dirname(new URL(import.meta.url).pathname);
const FALLA = (paso, codigo, salida) => ({ ok: false, paso, codigo, salida });

/** Escenario, fuentes leidas y dependencias reales con espias (el contenido de la foto lo decide derivar). */
async function preparar(d, cambios = {}) {
  const esc = await montarEscenario(d);
  const base = dependenciasReales({ config: esc.config, validarFoto: simulado, git });
  const visto = [];
  const deps = {
    ...base,
    validarFoto: (t) => { visto.push(['validar', t]); return base.validarFoto(t); },
    entregar: (b) => { visto.push(['entregar', b]); return base.entregar(b); },
    guardarEstado: (e) => { visto.push(['guardar', e]); return base.guardarEstado(e); },
    ...cambios,
  };
  const leidos = await leerFuentes({ config: esc.config, deps: base, ahoraMs: esc.ahoraMs });
  assert.equal(leidos.ok, true);
  return { esc, deps, visto, leidos: leidos.valor };
}
const pasos = (visto) => visto.map((v) => v[0]);

test('compuerta: deriva, valida, entrega y guarda el estado, en ese orden y sobre los mismos bytes', async () => {
  await conTemporal(async (d) => {
    const { esc, deps, visto, leidos } = await preparar(d);
    const r = await compuerta({ leidos, ahoraMs: esc.ahoraMs, deps });
    assert.equal(r.ok, true);
    assert.deepEqual(pasos(visto), ['validar', 'entregar', 'guardar']);
    const entregada = fs.readFileSync(path.join(esc.rutas.entrega, 'foto.json'));
    assert.equal(visto[0][1], entregada.toString('utf8'));
    assert.ok(visto[1][1].equals(entregada));
    assert.ok(r.valor.bytes.equals(entregada));
    assert.deepEqual(listar(esc.rutas.entrega), ['foto.json']);
    assert.deepEqual(listar(esc.rutas.estado), ['clave-union', 'estado.json', 'sesiones.json']);
  });
});

test('compuerta: una foto que el validador rechaza no se entrega ni avanza el estado (31)', async () => {
  await conTemporal(async (d) => {
    const { esc, deps, visto, leidos } = await preparar(d, { validarFoto: () => ({ ok: false, codigo: 'CAMPO' }) });
    const r = await compuerta({ leidos, ahoraMs: esc.ahoraMs, deps });
    assert.deepEqual({ ...r }, FALLA(2, 'ESQUEMA', SALIDAS.ESQUEMA_RECHAZA));
    assert.deepEqual(pasos(visto), []);
    assert.deepEqual(listar(esc.rutas.entrega), []);
    assert.deepEqual(listar(esc.rutas.estado), ['clave-union']);
  });
});

test('compuerta: un validador que lanza o devuelve algo irreconocible es ESQUEMA 32 y no entrega', async () => {
  const malos = [() => { throw new Error('secreto-9'); }, () => undefined, () => null, () => ({ ok: 'yes' }), () => Promise.reject(new Error('x'))];
  for (const validarFoto of malos) {
    await conTemporal(async (d) => {
      const { esc, deps, visto, leidos } = await preparar(d, { validarFoto });
      const r = await compuerta({ leidos, ahoraMs: esc.ahoraMs, deps });
      assert.deepEqual({ ...r }, FALLA(2, 'ESQUEMA', SALIDAS.ESQUEMA_FALLA));
      assert.equal(JSON.stringify(r).includes('secreto'), false);
      assert.deepEqual(pasos(visto), []);
      assert.deepEqual(listar(esc.rutas.entrega), []);
    });
  }
});

test('compuerta: ya no se llama a ningun detector, aunque la dependencia exista y falle', async () => {
  await conTemporal(async (d) => {
    let llamados = 0;
    const detector = () => { llamados += 1; return { ok: false, cual: 'vivo' }; };
    const { esc, deps, leidos } = await preparar(d, { detectar: detector, verificarDetectores: detector });
    const r = await compuerta({ leidos, ahoraMs: esc.ahoraMs, deps });
    assert.equal(r.ok, true);
    assert.equal(llamados, 0);
  });
});

test('compuerta: el modulo no importa ni nombra detectores', () => {
  const texto = fs.readFileSync(path.join(AQUI, '../../recolector/compuerta.mjs'), 'utf8');
  for (const prohibido of [/detectores/i, /detectar/, /python/i, /DETECTOR_/]) assert.equal(prohibido.test(texto), false, String(prohibido));
});

test('compuerta: si la entrega falla es 51 y el estado no avanza; si el estado no se guarda es 52', async () => {
  await conTemporal(async (d) => {
    const { esc, deps, leidos } = await preparar(d, { entregar: async () => ({ ok: false, codigo: 'ENTREGA' }) });
    assert.deepEqual({ ...(await compuerta({ leidos, ahoraMs: esc.ahoraMs, deps })) }, FALLA(4, 'ENTREGA', SALIDAS.ENTREGA));
    assert.deepEqual(listar(esc.rutas.estado), ['clave-union']);
  });
  await conTemporal(async (d) => {
    const { esc, deps, leidos } = await preparar(d, { guardarEstado: async () => ({ ok: false, codigo: 'FUENTE' }) });
    assert.deepEqual({ ...(await compuerta({ leidos, ahoraMs: esc.ahoraMs, deps })) }, FALLA(4, 'ENTREGA', SALIDAS.ESTADO_GUARDAR));
    assert.deepEqual(listar(esc.rutas.entrega), ['foto.json']);
  });
});

test('compuerta: una excepcion no clasificada es CAIDA del paso donde ocurrio y no lleva su texto', async () => {
  const boom = () => { throw new Error('secreto-777 /ruta/real'); };
  await conTemporal(async (d) => {
    const { esc, deps, leidos } = await preparar(d, { entregar: boom });
    const r = await compuerta({ leidos, ahoraMs: esc.ahoraMs, deps });
    assert.deepEqual({ ...r }, FALLA(4, 'CAIDA', salidaCaida(4)));
    assert.equal(JSON.stringify(r).includes('secreto'), false);
    assert.ok(Object.isFrozen(r));
  });
  await conTemporal(async (d) => {
    const { esc, deps } = await preparar(d);
    const r = await compuerta({ leidos: {}, ahoraMs: esc.ahoraMs, deps });
    assert.deepEqual({ ...r }, FALLA(1, 'CAIDA', salidaCaida(1)));
  });
});

test('compuerta: no supone campos de la foto: valida y entrega lo que derivar produjo', async () => {
  await conTemporal(async (d) => {
    const { esc, deps, visto, leidos } = await preparar(d);
    const r = await compuerta({ leidos, ahoraMs: esc.ahoraMs, deps });
    assert.equal(r.ok, true);
    assert.deepEqual(JSON.parse(visto[0][1]), r.valor.foto);
    assert.equal(r.valor.siguiente.corteMs, esc.ahoraMs);
  });
});

test('compuerta: guarda el estado de las sesiones despues de entregar y antes del estado; si falla es 52 y no avanza el estado', async () => {
  await conTemporal(async (d) => {
    const { esc, deps, visto, leidos } = await preparar(d, { guardarSesiones: async (e) => { visto.push(['sesiones', e]); return { ok: true, valor: true }; } });
    assert.equal((await compuerta({ leidos, ahoraMs: esc.ahoraMs, deps })).ok, true);
    assert.deepEqual(pasos(visto), ['validar', 'entregar', 'sesiones', 'guardar']);
    assert.equal(visto[2][1], leidos.sesiones.estado);
  });
  await conTemporal(async (d) => {
    const { esc, deps, leidos } = await preparar(d, { guardarSesiones: async () => ({ ok: false, codigo: 'FUENTE' }) });
    assert.deepEqual({ ...(await compuerta({ leidos, ahoraMs: esc.ahoraMs, deps })) }, FALLA(4, 'ENTREGA', SALIDAS.ESTADO_GUARDAR));
    assert.deepEqual(listar(esc.rutas.estado), ['clave-union']);
  });
});
