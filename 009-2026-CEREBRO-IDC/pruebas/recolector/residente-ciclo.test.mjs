// Ciclo de vida del residente en el mismo proceso: señales, candado, tope de corrida, cierre y memoria de
// sesiones. Todo con reloj y temporizadores falsos, `fs.watch` falso y fuentes inventadas en un temporal.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { ejecutarPrograma } from '../../recolector/residente.mjs';
import { OPCIONES, SALIDAS } from '../../recolector/config.mjs';
import { estadoInicial } from '../../recolector/sesiones-incremental.mjs';
import { LATIDO_FOTO_MS, TOPE_CORRIDA_MS, HORA_MS, SEGUNDO_MS } from '../../recolector/constantes.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { montarEscenario } from './apoyo/escenario.mjs';
import { crearRelojFalso } from './apoyo/reloj-falso.mjs';
import { validarFoto } from './apoyo/validar-simulado.mjs';
import { T0, OK } from './apoyo/montaje-bucle.mjs';

const NOMBRE_OPCION = {
  '--odin': 'odin', '--bandeja': 'bandeja', '--sesiones-log': 'sesionesLog', '--proyectos': 'proyectos', '--vigia': 'vigia',
  '--repo-codigo': 'repoCodigo', '--repo-gestion': 'repoGestion', '--estado': 'estado', '--entrega': 'entrega',
  '--ejecutables': 'ejecutables', '--plist-web': 'plistWeb',
};
const argvDe = (config) => OPCIONES.flatMap((o) => [o, config[NOMBRE_OPCION[o]]]);
const SENALES = ['SIGTERM', 'SIGINT', 'SIGHUP'];
const AJENO = 4343;

/** Un `process` falso: emite señales a mano y apunta los `exit` sin salir de verdad. */
function procesoFalso(argv) {
  const p = new EventEmitter();
  p.argv = ['node', 'residente.mjs', ...argv];
  p.salidas = [];
  p.escrito = [];
  p.exit = (codigo) => { p.salidas.push(codigo); };
  p.stderr = { write: (t) => { p.escrito.push(String(t)); } };
  return p;
}

/** `fs.watch` falso que solo apunta lo abierto y lo cerrado. */
function observarFalso() {
  const abiertos = [];
  const observar = () => {
    const w = { cerrado: false, close() { w.cerrado = true; }, on() { return w; } };
    abiertos.push(w);
    return w;
  };
  return { observar, abiertos };
}

const hasta = async (cond, limiteMs = 3 * SEGUNDO_MS) => {
  const fin = Date.now() + limiteMs;
  while (!cond() && Date.now() < fin) await new Promise((r) => { setTimeout(r, 10); });
  return cond();
};

/** Monta el escenario y arranca el residente con todo inyectado. */
async function arrancar(d, { recolectar, argv, espera = {}, esc: propio, ...resto } = {}) {
  const esc = propio ?? await montarEscenario(d, { ahoraMs: T0 });
  const tiempo = crearRelojFalso(T0);
  const proceso = procesoFalso(argv ?? argvDe(esc.config));
  const vigilantes = observarFalso();
  const vivo = await ejecutarPrograma(proceso, {
    cargarValidador: async () => ({ validarFoto }),
    observar: vigilantes.observar,
    reloj: tiempo.reloj,
    programar: tiempo.programar,
    recolectar: recolectar ?? (async () => OK),
    pid: process.pid,
    ...espera,
    ...resto,
  });
  return { esc, tiempo, proceso, vigilantes, vivo, candado: path.join(esc.rutas.estado, 'recolector.candado') };
}

test('ciclo: una CONFIG invalida sale con 20 sin tomar el candado ni tocar nada', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d, { ahoraMs: T0 });
    for (const argv of [[], ['--odin', '/x'], ['--otra', '/x']]) {
      const m = await arrancar(d, { argv, esc });
      assert.deepEqual(m.proceso.salidas, [SALIDAS.CONFIG], JSON.stringify(argv));
      assert.deepEqual(fs.readdirSync(esc.rutas.estado), []);
      assert.equal(m.vigilantes.abiertos.length, 0);
    }
  });
});

test('ciclo: una carpeta de estado que no existe sale con 20', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d, { ahoraMs: T0 });
    const argv = argvDe({ ...esc.config, estado: path.join(d, 'no-existe') });
    const m = await arrancar(d, { argv, esc });
    assert.deepEqual(m.proceso.salidas, [SALIDAS.CONFIG]);
  });
});

test('ciclo: un validador que no se carga o no trae validarFoto sale con 32 sin tomar el candado', async () => {
  for (const cargarValidador of [async () => { throw new Error('x'); }, async () => ({}), async () => ({ validarFoto: 5 })]) {
    await conTemporal(async (d) => {
      const m = await arrancar(d, { cargarValidador });
      assert.deepEqual(m.proceso.salidas, [SALIDAS.ESQUEMA_FALLA]);
      assert.deepEqual(fs.readdirSync(m.esc.rutas.estado), []);
    });
  }
});

test('ciclo: arranca con candado, vigilancia y la primera corrida; sin salir', async () => {
  await conTemporal(async (d) => {
    let corridas = 0;
    const m = await arrancar(d, { recolectar: async () => { corridas += 1; return OK; } });
    await m.tiempo.avanzar(0);
    assert.deepEqual(m.proceso.salidas, []);
    assert.equal(corridas, 1);
    assert.equal(fs.readFileSync(path.join(m.candado, 'pid'), 'utf8').trim(), String(process.pid));
    assert.equal(m.vigilantes.abiertos.length, 5);
    await m.vivo.cerrar();
  });
});

for (const senal of SENALES) {
  test(`ciclo: ${senal} cierra los vigilantes y los temporizadores, libera el candado y sale con 0`, async () => {
    await conTemporal(async (d) => {
      const m = await arrancar(d);
      await m.tiempo.avanzar(0);
      m.proceso.emit(senal);
      assert.equal(await hasta(() => m.proceso.salidas.length > 0), true);
      assert.deepEqual(m.proceso.salidas, [0]);
      assert.equal(fs.existsSync(m.candado), false);
      assert.ok(m.vigilantes.abiertos.every((w) => w.cerrado));
      assert.equal(m.tiempo.activos(), 0, 'sin temporizadores vivos');
    });
  });
}

test('ciclo: una señal mientras la corrida sigue en curso la espera y recien despues sale', async () => {
  await conTemporal(async (d) => {
    let terminada = false;
    let soltar;
    const m = await arrancar(d, { recolectar: () => new Promise((resolver) => { soltar = () => { terminada = true; resolver(OK); }; }) });
    await m.tiempo.avanzar(0);
    m.proceso.emit('SIGTERM');
    await new Promise((r) => { setTimeout(r, 50); });
    assert.deepEqual(m.proceso.salidas, [], 'espera a la corrida');
    soltar();
    assert.equal(await hasta(() => m.proceso.salidas.length > 0), true);
    assert.equal(terminada, true);
    assert.deepEqual(m.proceso.salidas, [0]);
    assert.equal(fs.existsSync(m.candado), false);
  });
});

test('ciclo: la espera de cierre tiene tope (esperaCierreMs); pasado, sale 0 igual y libera el candado', async () => {
  await conTemporal(async (d) => {
    const m = await arrancar(d, { recolectar: () => new Promise(() => {}), espera: { esperaCierreMs: 40 } });
    await m.tiempo.avanzar(0);
    m.proceso.emit('SIGHUP');
    assert.equal(await hasta(() => m.proceso.salidas.length > 0), true);
    assert.deepEqual(m.proceso.salidas, [0]);
    assert.equal(fs.existsSync(m.candado), false);
  });
});

test('ciclo: una señal repetida mientras cierra no vuelve a cerrar ni sale dos veces', async () => {
  await conTemporal(async (d) => {
    const m = await arrancar(d);
    await m.tiempo.avanzar(0);
    m.proceso.emit('SIGTERM');
    m.proceso.emit('SIGINT');
    assert.equal(await hasta(() => m.proceso.salidas.length > 0), true);
    await new Promise((r) => { setTimeout(r, 30); });
    assert.deepEqual(m.proceso.salidas, [0]);
  });
});

test('ciclo: una señal mientras ESPERA el candado de otro sale con 0 sin tocar ese candado', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d, { ahoraMs: T0 });
    const candado = path.join(esc.rutas.estado, 'recolector.candado');
    fs.mkdirSync(candado);
    fs.writeFileSync(path.join(candado, 'pid'), `${process.pid}\n`);
    const proceso = procesoFalso(argvDe(esc.config));
    const vigilantes = observarFalso();
    let durmio = 0;
    ejecutarPrograma(proceso, {
      cargarValidador: async () => ({ validarFoto }), observar: vigilantes.observar, recolectar: async () => OK,
      pid: AJENO, dormir: () => { durmio += 1; return new Promise(() => {}); },
    });
    assert.equal(await hasta(() => durmio === 1), true, 'esta esperando el candado');
    proceso.emit('SIGTERM');
    assert.deepEqual(proceso.salidas, [0]);
    assert.equal(fs.readFileSync(path.join(candado, 'pid'), 'utf8').trim(), String(process.pid), 'el candado ajeno sigue en su sitio');
    assert.equal(vigilantes.abiertos.length, 0);
  });
});

test('ciclo: una excepcion no atrapada sale con 1 y libera su candado', async () => {
  await conTemporal(async (d) => {
    const m = await arrancar(d);
    await m.tiempo.avanzar(0);
    m.proceso.emit('uncaughtException', new Error('VALOR-SECRETO'));
    assert.deepEqual(m.proceso.salidas, [1]);
    assert.equal(fs.existsSync(m.candado), false);
    assert.equal(m.proceso.escrito.some((t) => t.includes('SECRETO')), false, 'ni el texto del error sale');
    await m.vivo.cerrar();
  });
});

test('ciclo: una corrida que pasa TOPE_CORRIDA_MS sale con 1; una que termina a tiempo no', async () => {
  await conTemporal(async (d) => {
    const m = await arrancar(d, { recolectar: () => new Promise(() => {}), espera: { esperaCierreMs: 20 } });
    await m.tiempo.avanzar(0);
    await m.tiempo.avanzar(TOPE_CORRIDA_MS - SEGUNDO_MS);
    assert.deepEqual(m.proceso.salidas, []);
    await m.tiempo.avanzar(SEGUNDO_MS);
    assert.deepEqual(m.proceso.salidas, [1]);
    await m.vivo.cerrar();
  });
  await conTemporal(async (d) => {
    const m = await arrancar(d);
    await m.tiempo.avanzar(0);
    await m.tiempo.avanzar(TOPE_CORRIDA_MS * 2);
    assert.deepEqual(m.proceso.salidas, [], 'el temporizador de tope se cancela al terminar la corrida');
    await m.vivo.cerrar();
  });
});

test('ciclo: renueva el candado (utimes) en cada latido', async () => {
  await conTemporal(async (d) => {
    const m = await arrancar(d);
    await m.tiempo.avanzar(0);
    const viejo = new Date(T0 - TOPE_CORRIDA_MS);
    fs.utimesSync(m.candado, viejo, viejo);
    await m.tiempo.avanzar(LATIDO_FOTO_MS);
    assert.ok(Math.abs(fs.statSync(m.candado).mtimeMs - (T0 + LATIDO_FOTO_MS)) < 2 * SEGUNDO_MS);
    await m.vivo.cerrar();
  });
});

test('ciclo: si le quitan el candado sale con 1 en el latido, sin borrar el del otro', async () => {
  await conTemporal(async (d) => {
    const m = await arrancar(d);
    await m.tiempo.avanzar(0);
    fs.writeFileSync(path.join(m.candado, 'pid'), `${AJENO}\n`);
    await m.tiempo.avanzar(LATIDO_FOTO_MS);
    assert.deepEqual(m.proceso.salidas, [1]);
    assert.equal(fs.readFileSync(path.join(m.candado, 'pid'), 'utf8').trim(), String(AJENO));
    assert.deepEqual(m.proceso.escrito.filter((t) => t.startsWith('aviso: candado perdido')).length, 1);
    await m.vivo.cerrar();
    assert.ok(fs.existsSync(m.candado), 'cerrar tampoco lo borra');
  });
});

test('ciclo: el estado de las sesiones vive en memoria, y al cerrar sin corrida a medias se escribe en disco (modo 600)', async () => {
  await conTemporal(async (d) => {
    const sesiones = path.join(d, 'estado', 'sesiones.json');
    const m = await arrancar(d, {
      recolectar: async ({ deps }) => {
        assert.deepEqual((await deps.leerEstadoSesiones()).sesiones, {}, 'se carga una vez del disco (vacio)');
        await deps.guardarSesiones(estadoInicial());
        return OK;
      },
    });
    await m.tiempo.avanzar(0);
    assert.equal(fs.existsSync(sesiones), false, 'sin entrega real no se escribe en cada corrida');
    await m.vivo.cerrar();
    assert.equal(fs.statSync(sesiones).mode & 0o777, 0o600);
    assert.equal(JSON.parse(fs.readFileSync(sesiones, 'utf8')).version, 2);
  });
});

test('ciclo: con una corrida a medias al cerrar, no se escribe el estado de las sesiones', async () => {
  await conTemporal(async (d) => {
    const sesiones = path.join(d, 'estado', 'sesiones.json');
    const m = await arrancar(d, {
      recolectar: async ({ deps }) => { await deps.guardarSesiones(estadoInicial()); return new Promise(() => {}); },
      espera: { esperaCierreMs: 20 },
    });
    await m.tiempo.avanzar(0);
    await m.vivo.cerrar();
    assert.equal(fs.existsSync(sesiones), false);
  });
});

test('ciclo: la cache del historial se vacia al cambiar el dia (Bogota) y no antes', async () => {
  await conTemporal(async (d) => {
    const vistas = [];
    const m = await arrancar(d, {
      recolectar: async ({ deps, ahoraMs }) => {
        vistas.push({ vista: deps.cacheHistorial.has('sha-inventado'), ahoraMs });
        deps.cacheHistorial.set('sha-inventado', []);
        return OK;
      },
    });
    await m.tiempo.avanzar(0);
    await m.tiempo.avanzar(10 * HORA_MS);
    await m.tiempo.avanzar(5 * HORA_MS);
    await m.vivo.cerrar();
    const medianoche = T0 + 14 * HORA_MS;
    const vacias = vistas.filter((v) => !v.vista);
    assert.equal(vacias.length, 2, 'vacia al arrancar y una vez al cambiar el dia');
    assert.equal(vacias[0].ahoraMs, T0);
    assert.ok(vacias[1].ahoraMs >= medianoche && vacias[1].ahoraMs < medianoche + LATIDO_FOTO_MS);
    assert.ok(vistas.filter((v) => v.ahoraMs < medianoche && v.ahoraMs > T0).every((v) => v.vista), 'mismo dia: se conserva');
  });
});

test('ciclo: la corrida recibe el registro con memoria, la config y las dependencias de siempre', async () => {
  await conTemporal(async (d) => {
    let visto;
    const m = await arrancar(d, { recolectar: async (datos) => { visto ??= datos; return OK; } });
    await m.tiempo.avanzar(0);
    await m.vivo.cerrar();
    assert.deepEqual(visto.registro.map((f) => f.nombre), ['estado', 'bandeja', 'historial', 'odin', 'sesiones', 'vigia', 'commits', 'despliegues']);
    assert.equal(visto.config.estado, m.esc.config.estado);
    for (const clave of ['git', 'leerCommits', 'validarFoto', 'cacheHistorial', 'leerDespliegues', 'leerEstadoSesiones', 'guardarSesiones', 'entregar', 'guardarEstado']) {
      assert.equal(clave in visto.deps, true, clave);
    }
    assert.equal(visto.ahoraMs, T0);
  });
});

test('ciclo: tras una corrida fallida se releen todas las fuentes (lo leido en una corrida que no se guardo no se sirve de la cache)', async () => {
  const FALLA = { ok: false, paso: 4, codigo: 'ENTREGA', salida: SALIDAS.ENTREGA };
  const LANZA = Symbol('lanza');
  const lecturas = [];
  for (const resultado of [FALLA, LANZA, OK]) {
    await conTemporal(async (d) => {
      const corrida = { bandeja: null, leida: false };
      const m = await arrancar(d, {
        recolectar: async ({ config, registro, ahoraMs }) => {
          corrida.bandeja = registro.find((f) => f.nombre === 'bandeja');
          await corrida.bandeja.leer(config, {}, ahoraMs, {});
          corrida.leida = true;
          if (resultado === LANZA) throw new Error('VALOR-SECRETO');
          return resultado;
        },
      });
      await m.tiempo.avanzar(0);
      assert.equal(await hasta(() => corrida.leida), true);
      await m.tiempo.avanzar(0);
      await m.tiempo.avanzar(0);
      fs.appendFileSync(m.esc.config.bandeja, '\n- [ ] **Para Líder de Fábrica · 2027-01-15 10:00** · Texto nuevo inventado\n');
      const despues = await corrida.bandeja.leer(m.esc.config, {}, T0 + SEGUNDO_MS, {});
      lecturas.push(JSON.stringify(despues.valor).includes('Texto nuevo inventado'));
      await m.vivo.cerrar();
    });
  }
  assert.deepEqual(lecturas, [true, true, false], 'fallida o que lanza: relee y ve lo nuevo; correcta: sirve la cache');
});
