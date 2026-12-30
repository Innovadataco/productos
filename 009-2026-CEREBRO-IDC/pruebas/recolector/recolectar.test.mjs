import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { recolectar, dependenciasReales } from '../../recolector/recolectar.mjs';
import { SALIDAS, salidaCaida } from '../../recolector/config.mjs';
import { leerDespliegues } from '../../recolector/despliegues.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { MINUTO_MS, HORA_MS } from '../../recolector/constantes.mjs';
import { horaBogota } from '../../recolector/tiempo.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { entorno, confirmar, fijarRefRemoto, revParse, escribirReflog } from './apoyo/repo-git.mjs';
import { validarFoto as simulado } from './apoyo/validar-simulado.mjs';
import { montarEscenario, listar, AHORA } from './apoyo/escenario.mjs';

const git = crearGit({ entorno: entorno(AHORA) });
const item = (cab, titulo = 'titulo inventado') => `- [ ] **${cab}** ${titulo}`;
const bandeja = (...l) => `# BANDEJA\n\n${l.join('\n')}\n`;
const leerFoto = (esc) => fs.readFileSync(path.join(esc.rutas.entrega, 'foto.json'), 'utf8');

/** Dependencias reales con espias que cuentan cuantas veces se llamo a cada paso. */
function conEspias(esc, cambios = {}) {
  const base = dependenciasReales({ config: esc.config, validarFoto: simulado, git });
  const llamadas = { validar: [], entregar: [] };
  const deps = {
    ...base,
    validarFoto: (t) => { llamadas.validar.push(t); return base.validarFoto(t); },
    entregar: (b) => { llamadas.entregar.push(b); return base.entregar(b); },
    ...cambios,
  };
  return { deps, llamadas };
}

const correr = (esc, deps, ahoraMs = esc.ahoraMs) => recolectar({ config: esc.config, ahoraMs, deps });
const FALLA = (paso, codigo, salida) => ({ ok: false, paso, codigo, salida });

test('recolectar: con todas las fuentes en orden entrega foto.json y avanza el estado', async () => {
  await conTemporal(async (d) => {
    // Con un nombre configurado (inventado): sin limpieza, `dependenciasReales` avisa y la foto NOMINAL pasa a ATENCION.
    const base = await montarEscenario(d);
    const esc = { ...base, config: { ...base.config, nombreDueno: 'Zeltrion' } };
    const { deps } = conEspias(esc);
    const r = await correr(esc, deps);
    assert.deepEqual({ ...r }, { ok: true, valor: true });
    assert.deepEqual(listar(esc.rutas.entrega), ['foto.json', 'monitor.json']);
    assert.deepEqual(listar(esc.rutas.estado), ['clave-union', 'estado.json', 'historial', 'sesiones.json']);
    const foto = JSON.parse(leerFoto(esc));
    assert.equal(foto.esquema, 'cerebro-2');
    assert.equal(foto.generada, '2027-01-15T10:00-05:00');
    assert.equal(foto.cabecera.estado_general, 'NOMINAL');
    assert.equal(foto.nodos.produccion.estado, 'SANO');
    assert.equal(JSON.parse(fs.readFileSync(path.join(esc.rutas.estado, 'estado.json'), 'utf8')).corteMs, AHORA);
  });
});

test('recolectar: la misma secuencia de bytes se valida y se entrega, sin detectores', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d);
    const { deps, llamadas } = conEspias(esc);
    assert.equal((await correr(esc, deps)).ok, true);
    const entregada = fs.readFileSync(path.join(esc.rutas.entrega, 'foto.json'));
    assert.equal(llamadas.validar.length, 1);
    assert.equal(llamadas.validar[0], entregada.toString('utf8'));
    assert.equal(deps.detectar, undefined);
    assert.ok(llamadas.entregar[0].equals(entregada));
    assert.equal(fs.existsSync(path.join(esc.rutas.entrega, 'foto.sha256')), false);
    assert.equal(fs.existsSync(esc.rutas.falsos ?? '/no/existe'), false);
  });
});

const ROTURAS = {
  bandeja: [SALIDAS.BANDEJA, (e) => fs.rmSync(e.config.bandeja)],
  historial: [SALIDAS.HISTORIAL, (e) => fs.rmSync(path.join(e.rutas.odin, '.git'), { recursive: true })],
  odin: [SALIDAS.ODIN, (e) => fs.rmSync(path.join(e.rutas.odin, '.git', 'refs', 'remotes'), { recursive: true })],
  sesiones: [SALIDAS.SESIONES, (e) => fs.rmSync(e.rutas.sesionesLog)],
  vigia: [SALIDAS.VIGIA, (e) => fs.rmSync(path.join(e.rutas.vigia, 'piweb'))],
  commits: [SALIDAS.COMMITS, (e) => fs.rmSync(e.rutas.gestion, { recursive: true })],
  estado: [SALIDAS.ESTADO, (e) => fs.writeFileSync(path.join(e.rutas.estado, 'estado.json'), 'corrupto', { mode: 0o600 })],
};

test('recolectar: una fuente que falla corta los pasos siguientes, no entrega y el estado no avanza', async () => {
  for (const [nombre, [salida, romper]] of Object.entries(ROTURAS)) {
    await conTemporal(async (d) => {
      const esc = await montarEscenario(d);
      romper(esc);
      const { deps, llamadas } = conEspias(esc);
      const r = await correr(esc, deps);
      assert.deepEqual({ ...r }, FALLA(1, 'FUENTE', salida), nombre);
      assert.deepEqual([llamadas.validar.length, llamadas.entregar.length], [0, 0], nombre);
      assert.deepEqual(listar(esc.rutas.entrega), [], nombre);
      assert.equal(fs.existsSync(path.join(esc.rutas.estado, 'estado.json')), nombre === 'estado', nombre);
      if (nombre === 'estado') assert.equal(fs.readFileSync(path.join(esc.rutas.estado, 'estado.json'), 'utf8'), 'corrupto');
    });
  }
});

test('recolectar: un validador que rechaza es paso 2 ESQUEMA (31) y no sigue', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d);
    const { deps, llamadas } = conEspias(esc, { validarFoto: () => ({ ok: false, codigo: 'CAMPO' }) });
    assert.deepEqual({ ...(await correr(esc, deps)) }, FALLA(2, 'ESQUEMA', SALIDAS.ESQUEMA_RECHAZA));
    assert.deepEqual([llamadas.entregar.length], [0]);
    assert.deepEqual(listar(esc.rutas.entrega), []);
    assert.deepEqual(listar(esc.rutas.estado), ['clave-union']);
  });
});

test('recolectar: un validador que lanza o devuelve algo irreconocible es paso 2 ESQUEMA (32)', async () => {
  const malos = [
    () => { throw new Error('texto de la foto secreto-9'); }, () => undefined, () => null, () => 'ok', () => ({}),
    () => ({ ok: 'yes' }), () => ({ ok: 1 }), () => Promise.reject(new Error('x')),
  ];
  for (const validarFoto of malos) {
    await conTemporal(async (d) => {
      const esc = await montarEscenario(d);
      const { deps, llamadas } = conEspias(esc, { validarFoto });
      const r = await correr(esc, deps);
      assert.deepEqual({ ...r }, FALLA(2, 'ESQUEMA', SALIDAS.ESQUEMA_FALLA));
      assert.equal(JSON.stringify(r).includes('secreto'), false);
      assert.deepEqual([llamadas.entregar.length], [0]);
    });
  }
});

test('recolectar: si la entrega falla es paso 4 ENTREGA (51) y el estado no avanza', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d);
    fs.rmSync(esc.rutas.entrega, { recursive: true });
    const { deps } = conEspias(esc);
    assert.deepEqual({ ...(await correr(esc, deps)) }, FALLA(4, 'ENTREGA', SALIDAS.ENTREGA));
    assert.deepEqual(listar(esc.rutas.estado), ['clave-union']);
  });
});

test('recolectar: si no se puede guardar el estado despues de entregar es paso 4 ENTREGA (52)', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d);
    const { deps } = conEspias(esc, { guardarEstado: async () => ({ ok: false, codigo: 'FUENTE' }) });
    assert.deepEqual({ ...(await correr(esc, deps)) }, FALLA(4, 'ENTREGA', SALIDAS.ESTADO_GUARDAR));
    assert.deepEqual(listar(esc.rutas.entrega), ['foto.json']);
  });
});

test('recolectar: una excepcion no clasificada es CAIDA en el paso donde ocurrio y nunca lanza ni lleva su texto', async () => {
  const casos = [[1, 'leerCommits'], [4, 'entregar']];
  for (const [paso, dep] of casos) {
    await conTemporal(async (d) => {
      const esc = await montarEscenario(d);
      const { deps } = conEspias(esc, { [dep]: () => { throw new Error('secreto-777 /ruta/real'); } });
      const r = await correr(esc, deps);
      assert.deepEqual({ ...r }, FALLA(paso, 'CAIDA', salidaCaida(paso)), dep);
      assert.equal(JSON.stringify(r).includes('secreto'), false);
      assert.ok(Object.isFrozen(r));
    });
  }
});

test('recolectar: una promesa rechazada en una fuente tambien es CAIDA del paso 1', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d);
    const { deps } = conEspias(esc, { leerCommits: () => Promise.reject(new Error('x')) });
    assert.deepEqual({ ...(await correr(esc, deps)) }, FALLA(1, 'CAIDA', salidaCaida(1)));
  });
});

test('recolectar: la primera foto trae los COMMIT de las ultimas 24 h (los de hace 25 h quedan fuera) y commits_hoy', async () => {
  await conTemporal(async (d) => {
    const pi = '002-2026-PROTECCION-INFANTIL';
    const esc = await montarEscenario(d, {
      commitsCodigo: [
        { archivos: { [`${pi}/a.txt`]: '1' }, ms: AHORA - 25 * HORA_MS },
        { archivos: { [`${pi}/b.txt`]: '1' }, ms: AHORA - 5 * HORA_MS },
        { archivos: { [`${pi}/c.txt`]: '1' }, ms: AHORA - 2 * HORA_MS },
      ],
    });
    const { deps } = conEspias(esc);
    assert.equal((await correr(esc, deps)).ok, true);
    const foto = JSON.parse(leerFoto(esc));
    const commits = foto.eventos.filter((e) => e.tipo === 'COMMIT');
    assert.equal(commits.length, 1);
    assert.deepEqual(commits[0], { hora: horaBogota(AHORA - 2 * HORA_MS), tipo: 'COMMIT', de: 'desarrollo_pi', para: 'github', repo: 'codigo', producto: 'pi', cantidad: 2, texto: null, detalle: null, para_nombre: null, herramienta: null, objetivo: null });
    assert.equal(foto.nodos.github.commits_hoy, 2);
  });
});

test('recolectar: la segunda corrida solo trae los commits nuevos y conserva los anteriores 24 h desde el estado', async () => {
  await conTemporal(async (d) => {
    const pi = '002-2026-PROTECCION-INFANTIL';
    const esc = await montarEscenario(d, { commitsCodigo: [{ archivos: { [`${pi}/a.txt`]: '1' }, ms: AHORA - 20 * MINUTO_MS }] });
    const { deps } = conEspias(esc);
    await correr(esc, deps);
    const segundo = AHORA + 15 * MINUTO_MS;
    confirmar(esc.rutas.codigo, { archivos: { [`${pi}/b.txt`]: '1' }, mensaje: 'x', ms: AHORA + 5 * MINUTO_MS });
    fijarRefRemoto(esc.rutas.codigo, 'origin/main', revParse(esc.rutas.codigo, 'HEAD'));
    assert.equal((await correr(esc, deps, segundo)).ok, true);
    const foto = JSON.parse(leerFoto(esc));
    assert.deepEqual(foto.eventos.filter((e) => e.tipo === 'COMMIT').map((e) => [e.hora, e.cantidad]), [[horaBogota(AHORA + 5 * MINUTO_MS), 1], [horaBogota(AHORA - 20 * MINUTO_MS), 1]]);
  });
});

test('recolectar: CAIDA al llegar a 2, un 1 no recupera, y RECUPERA al volver a 0 (el estado vive en disco)', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d);
    const { deps } = conEspias(esc);
    const poner = (n) => fs.writeFileSync(path.join(esc.rutas.vigia, 'BI'), `${n}\n`);
    const tipos = async (ahoraMs) => {
      assert.equal((await correr(esc, deps, ahoraMs)).ok, true);
      return JSON.parse(leerFoto(esc)).eventos.filter((e) => e.producto === 'bi').map((e) => e.tipo);
    };
    assert.deepEqual(await tipos(AHORA), []);
    poner(2);
    assert.deepEqual(await tipos(AHORA + 15 * MINUTO_MS), ['CAIDA']);
    poner(1);
    assert.deepEqual(await tipos(AHORA + 30 * MINUTO_MS), ['CAIDA']);
    poner(0);
    assert.deepEqual(await tipos(AHORA + 45 * MINUTO_MS), ['RECUPERA', 'CAIDA']);
    const foto = JSON.parse(leerFoto(esc));
    assert.equal(foto.nodos.produccion.estado, 'SANO');
  });
});

test('recolectar: Produccion sale coherente con el vigia (3 de 4 es DEGRADADO y el general ATENCION)', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d, { vigia: { piweb: '3\n' } });
    const { deps } = conEspias(esc);
    assert.equal((await correr(esc, deps)).ok, true);
    const foto = JSON.parse(leerFoto(esc));
    assert.deepEqual(foto.nodos.produccion, { estado: 'DEGRADADO', arriba: 3, total: 4 });
    assert.equal(foto.cabecera.estado_general, 'ATENCION');
  });
});

// ---------- punta de cada repo (ronda 3, punto 10) ----------

const leerEstadoGuardado = (esc) => JSON.parse(fs.readFileSync(path.join(esc.rutas.estado, 'estado.json'), 'utf8'));

test('recolectar: el estado guarda la punta de cada repo y el sha no sale en foto.json', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d, { commitsCodigo: [{ archivos: { '002-2026-PROTECCION-INFANTIL/a.txt': '1' }, ms: AHORA - HORA_MS }] });
    assert.equal((await correr(esc, conEspias(esc).deps)).ok, true);
    const puntas = leerEstadoGuardado(esc).puntas;
    assert.deepEqual(puntas, {
      codigo: revParse(esc.rutas.codigo, 'origin/main'), gestion: revParse(esc.rutas.gestion, 'origin/main'), odin: revParse(esc.rutas.odin, 'main'),
    });
    const foto = leerFoto(esc);
    for (const sha of Object.values(puntas)) assert.equal(foto.includes(sha.slice(0, 7)), false);
    assert.equal(/[0-9a-f]{40}/.test(foto), false);
  });
});

test('recolectar: un commit con hora anterior a la corrida que llega al clon despues genera COMMIT en la corrida siguiente', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d, { commitsCodigo: [{ archivos: { '002-2026-PROTECCION-INFANTIL/a.txt': '1' }, ms: AHORA - HORA_MS }] });
    assert.equal((await correr(esc, conEspias(esc).deps)).ok, true);
    const llegado = confirmar(esc.rutas.codigo, { archivos: { '006-2026-BI-INTELIGENCIA-NEGOCIO/b.txt': '1' }, mensaje: 'tarde', ms: AHORA - 2 * HORA_MS });
    fijarRefRemoto(esc.rutas.codigo, 'origin/main', llegado);
    const siguiente = AHORA + 15 * MINUTO_MS;
    assert.equal((await correr(esc, conEspias(esc).deps, siguiente)).ok, true);
    const commits = JSON.parse(leerFoto(esc)).eventos.filter((e) => e.tipo === 'COMMIT' && e.repo === 'codigo');
    assert.deepEqual(commits.map((e) => [e.producto, e.cantidad]).sort(), [['bi', 1], ['pi', 1]]);
    assert.equal(leerEstadoGuardado(esc).puntas.codigo, llegado);
  });
});

test('recolectar: si una corrida falla, la punta guardada no avanza y el commit se cuenta en la siguiente', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d);
    assert.equal((await correr(esc, conEspias(esc).deps)).ok, true);
    const antes = leerEstadoGuardado(esc).puntas;
    const llegado = confirmar(esc.rutas.codigo, { archivos: { '006-2026-BI-INTELIGENCIA-NEGOCIO/b.txt': '1' }, mensaje: 'tarde', ms: AHORA - 2 * HORA_MS });
    fijarRefRemoto(esc.rutas.codigo, 'origin/main', llegado);
    const mala = conEspias(esc, { entregar: async () => ({ ok: false, codigo: 'ENTREGA' }) });
    assert.equal((await correr(esc, mala.deps, AHORA + 15 * MINUTO_MS)).ok, false);
    assert.deepEqual(leerEstadoGuardado(esc).puntas, antes);
    assert.equal((await correr(esc, conEspias(esc).deps, AHORA + 30 * MINUTO_MS)).ok, true);
    assert.equal(JSON.parse(leerFoto(esc)).eventos.filter((e) => e.tipo === 'COMMIT' && e.repo === 'codigo').length, 1);
  });
});

// ---------- sesiones.log ausente o vacio (ronda 3, punto 12) ----------

test('recolectar: sesiones.log ausente es FUENTE del paso 1 (salida 24), no una foto con roles en pausa', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d);
    fs.rmSync(esc.rutas.sesionesLog);
    const { deps, llamadas } = conEspias(esc);
    assert.deepEqual({ ...(await correr(esc, deps)) }, FALLA(1, 'FUENTE', SALIDAS.SESIONES));
    assert.equal(llamadas.entregar.length, 0);
    assert.deepEqual(listar(esc.rutas.entrega), []);
  });
});

test('recolectar: sesiones.log existente y vacio deja a los roles sin linea ROL en EN_PAUSA y entrega', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d);
    fs.writeFileSync(esc.rutas.sesionesLog, '');
    assert.equal((await correr(esc, conEspias(esc).deps)).ok, true);
    const nodos = JSON.parse(leerFoto(esc)).nodos;
    const roles = ['lider', 'fabrica_pi', 'fabrica_inv', 'fabrica_cerebro', 'desarrollo_pi', 'desarrollo_inv', 'desarrollo_cerebro'];
    for (const rol of roles.filter((r) => nodos[r] !== undefined)) assert.equal(nodos[rol].estado, 'EN_PAUSA', rol);
    assert.ok(roles.filter((r) => nodos[r] !== undefined).length > 0);
  });
});

// ---------- fechas fuera de rango (ronda 3, punto 9) ----------

test('recolectar: un reloj fuera del rango de Date es FUENTE del paso 1, no CAIDA, y no entrega', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d);
    for (const ahoraMs of [1e16, -1e16, Infinity, NaN]) {
      const { deps, llamadas } = conEspias(esc);
      const r = await correr(esc, deps, ahoraMs);
      assert.equal(r.ok, false, String(ahoraMs));
      assert.equal(r.codigo, 'FUENTE', String(ahoraMs));
      assert.equal(r.paso, 1, String(ahoraMs));
      assert.equal(llamadas.entregar.length, 0);
    }
    assert.deepEqual(listar(esc.rutas.entrega), []);
  });
});

// ---------- referencia de cada repo (la Fabrica, 13-12): codigo origin/main, gestion main, odin main ----------

test('recolectar: lee gestion de main (no de origin/main), codigo de origin/main (no de main) y odin de main', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d);
    // gestion: main local adelantada de origin/main -> se cuenta; codigo: main local adelantada -> NO se cuenta.
    confirmar(esc.rutas.gestion, { archivos: { 'g.txt': '1' }, mensaje: 'solo en main', ms: AHORA - HORA_MS });
    confirmar(esc.rutas.codigo, { archivos: { '009-2026-CEREBRO-IDC/c.txt': '1' }, mensaje: 'solo local', ms: AHORA - HORA_MS });
    assert.notEqual(revParse(esc.rutas.gestion, 'main'), revParse(esc.rutas.gestion, 'origin/main'));
    assert.notEqual(revParse(esc.rutas.codigo, 'main'), revParse(esc.rutas.codigo, 'origin/main'));
    assert.equal((await correr(esc, conEspias(esc).deps)).ok, true);
    const commits = JSON.parse(leerFoto(esc)).eventos.filter((e) => e.tipo === 'COMMIT');
    assert.deepEqual(commits.map((e) => e.repo), ['gestion']);
    const puntas = JSON.parse(fs.readFileSync(path.join(esc.rutas.estado, 'estado.json'), 'utf8')).puntas;
    assert.equal(puntas.gestion, revParse(esc.rutas.gestion, 'main'));
    assert.equal(puntas.codigo, revParse(esc.rutas.codigo, 'origin/main'));
    assert.equal(puntas.odin, revParse(esc.rutas.odin, 'main'));
  });
});

// ---------- ODIN_SYNC por el reflog de origin/main (ESPECIFICACION v0.12) ----------

test('recolectar: cada movimiento del reflog de origin/main es un ODIN_SYNC y odin_ultima_sync es el mas reciente; un auto-sync no cuenta como COMMIT pero si en commits_hoy', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d, { commitsOdin: [{ archivos: { 'a.txt': '1' }, ms: AHORA - 3 * HORA_MS, mensaje: 'auto-sync 12:00' }] });
    escribirReflog(esc.rutas.odin, 'origin/main', [AHORA - 30 * HORA_MS, AHORA - 2 * HORA_MS, AHORA - 20 * MINUTO_MS]);
    assert.equal((await correr(esc, conEspias(esc).deps)).ok, true);
    const foto = JSON.parse(leerFoto(esc));
    assert.equal(foto.cabecera.odin_ultima_sync, horaBogota(AHORA - 20 * MINUTO_MS));
    assert.deepEqual(foto.eventos.filter((e) => e.tipo === 'ODIN_SYNC').map((e) => e.hora), [horaBogota(AHORA - 20 * MINUTO_MS), horaBogota(AHORA - 2 * HORA_MS)]);
    assert.equal(foto.eventos.filter((e) => e.tipo === 'COMMIT' && e.repo === 'odin').length, 0);
    assert.ok(foto.nodos.github.commits_hoy >= 1);
  });
});

test('recolectar: dependenciasReales ya no trae detectores y la compuerta nunca llama a uno', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d);
    const base = dependenciasReales({ config: esc.config, validarFoto: simulado, git });
    assert.deepEqual(Object.keys(base).sort(), ['avisoSinNombre', 'cacheHistorial', 'entregar', 'entregarMonitor', 'git', 'guardarEstado', 'guardarHistorial', 'guardarSesiones', 'leerCommits', 'leerDespliegueActivo', 'leerDespliegues', 'leerEstadoSesiones', 'leerProgramadas', 'leerTablero', 'leerUltimosCommits', 'leerVersion008', 'limpiaNombre', 'marcaDecide', 'validarFoto']);
    let llamado = 0;
    const deps = { ...base, detectar: () => { llamado += 1; return { ok: false }; } };
    assert.equal((await correr(esc, deps)).ok, true);
    assert.equal(llamado, 0);
  });
});

// ---------- sesiones incrementales y cache del historial (MOTOR, segunda parte) ----------

const lineaSesion = (id, ms, texto) => JSON.stringify({
  type: 'assistant', timestamp: new Date(ms).toISOString(), sessionId: id, message: { role: 'assistant', content: [{ type: 'text', text: texto }] },
});
const conSesion = (d, lineas) => montarEscenario(d, {
  sesionesLog: ['2027-01-15 09:00:00 ROL sesion-inventada-uno lider'],
  transcripciones: [{ id: 'sesion-inventada-uno', lineas, edadMin: 1 }],
});

test('recolectar: el estado de las sesiones se guarda en --estado (sesiones.json, modo 600) y no avanza si la corrida falla', async () => {
  await conTemporal(async (d) => {
    const esc = await conSesion(d, [lineaSesion('sesion-inventada-uno', AHORA - MINUTO_MS, 'primera accion')]);
    const mala = conEspias(esc, { entregar: async () => ({ ok: false, codigo: 'ENTREGA' }) });
    assert.equal((await correr(esc, mala.deps)).ok, false);
    assert.deepEqual(listar(esc.rutas.estado), ['clave-union']);
    assert.equal((await correr(esc, conEspias(esc).deps)).ok, true);
    const archivo = path.join(esc.rutas.estado, 'sesiones.json');
    assert.equal(fs.statSync(archivo).mode & 0o777, 0o600);
    const guardado = JSON.parse(fs.readFileSync(archivo, 'utf8'));
    assert.equal(Object.keys(guardado.archivos).length, 1);
  });
});

test('recolectar: la segunda corrida lee solo los bytes nuevos de la transcripcion y no duplica los eventos', async () => {
  await conTemporal(async (d) => {
    const esc = await conSesion(d, [lineaSesion('sesion-inventada-uno', AHORA - 2 * MINUTO_MS, 'accion uno')]);
    assert.equal((await correr(esc, conEspias(esc).deps)).ok, true);
    const archivo = path.join(esc.rutas.proyectos, 'p1', 'sesion-inventada-uno.jsonl');
    const antes = fs.statSync(archivo).size;
    fs.appendFileSync(archivo, `${lineaSesion('sesion-inventada-uno', AHORA - MINUTO_MS, 'accion dos')}\n`);
    const fecha = new Date(AHORA - MINUTO_MS);
    fs.utimesSync(archivo, fecha, fecha);
    const guardado = JSON.parse(fs.readFileSync(path.join(esc.rutas.estado, 'sesiones.json'), 'utf8'));
    assert.equal(guardado.archivos[archivo].desplazamiento, antes);
    assert.equal((await correr(esc, conEspias(esc).deps, AHORA + MINUTO_MS)).ok, true);
    const foto = JSON.parse(leerFoto(esc));
    assert.equal(foto.nodos.lider.ultima_texto, null, 'el texto de la accion no sale');
    assert.equal(foto.nodos.lider.ultima_hora, horaBogota(AHORA - MINUTO_MS), 'pero la hora de la accion nueva si');
    assert.equal(foto.eventos.filter((e) => e.tipo === 'SESION' && e.de === 'lider').length, 1);
    const despues = JSON.parse(fs.readFileSync(path.join(esc.rutas.estado, 'sesiones.json'), 'utf8'));
    assert.equal(despues.archivos[archivo].desplazamiento, fs.statSync(archivo).size);
  });
});

test('recolectar: un sesiones.json corrupto se descarta (es cache) y la corrida entrega igual', async () => {
  await conTemporal(async (d) => {
    const esc = await conSesion(d, [lineaSesion('sesion-inventada-uno', AHORA - MINUTO_MS, 'accion uno')]);
    fs.writeFileSync(path.join(esc.rutas.estado, 'sesiones.json'), '{no es json', { mode: 0o600 });
    assert.equal((await correr(esc, conEspias(esc).deps)).ok, true);
    assert.equal(JSON.parse(leerFoto(esc)).nodos.lider.ultima_texto, null);
    assert.equal(JSON.parse(leerFoto(esc)).nodos.lider.ultima_hora, horaBogota(AHORA - MINUTO_MS));
    assert.doesNotThrow(() => JSON.parse(fs.readFileSync(path.join(esc.rutas.estado, 'sesiones.json'), 'utf8')));
  });
});

test('recolectar: dependenciasReales trae un cache de sha para el historial y se llena al leerlo', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d, {
      historial: [{ texto: bandeja(item('Para CEO IDC · 13-12')), ms: AHORA - HORA_MS }],
    });
    const { deps } = conEspias(esc);
    assert.ok(deps.cacheHistorial instanceof Map);
    assert.equal(deps.cacheHistorial.size, 0);
    assert.equal((await correr(esc, deps)).ok, true);
    assert.ok(deps.cacheHistorial.size >= 1);
  });
});

// ---------- despliegues de Cerebro ----------

/** Ejecutable falso de plutil: exige `-convert json -o - <plist>` y, si coincide, imprime el JSON del sha de produccion. */
function crearPlutilFalso(dir, plist, sha) {
  const salida = path.join(dir, 'salida-falsa.json');
  fs.writeFileSync(salida, JSON.stringify({ Label: 'com.inventado.web', ProgramArguments: ['/usr/bin/node', `/inventado/ejecutable/${sha}/servidor.mjs`] }));
  const falso = path.join(dir, 'plutil-falso');
  fs.writeFileSync(falso, `#!/bin/sh\n[ "$#" -eq 5 ] && [ "$1" = "-convert" ] && [ "$2" = "json" ] && [ "$3" = "-o" ] && [ "$4" = "-" ] && [ "$5" = "${plist}" ] || exit 1\ncat "${salida}"\n`, { mode: 0o700 });
  fs.chmodSync(falso, 0o700);
  return falso;
}

test('recolectar: las carpetas de ejecutables son eventos DESPLIEGUE y la del plist queda EN PRODUCCION (con un ejecutable falso de plutil)', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d, { despliegues: ['a1b2c3d4e5f6', '0123456789ab', 'no-es-un-sha'], shaProduccion: '0123456789ab' });
    fs.writeFileSync(path.join(esc.rutas.ejecutables, '0123456789ab.md5'), 'x');
    const falso = crearPlutilFalso(d, esc.config.plistWeb, '0123456789ab');
    const { deps } = conEspias(esc, {
      leerDespliegues: () => leerDespliegues({ ejecutables: esc.config.ejecutables, plistWeb: esc.config.plistWeb, registrar: () => {}, rutaPlutil: falso }),
    });
    const antes = Date.now();
    assert.equal((await correr(esc, deps, antes)).ok, true);
    const foto = JSON.parse(leerFoto(esc));
    const despliegues = foto.eventos.filter((e) => e.tipo === 'DESPLIEGUE');
    assert.deepEqual(despliegues.map((e) => e.texto).sort(), ['0123456789ab · EN PRODUCCIÓN', 'a1b2c3d4e5f6']);
    for (const e of despliegues) {
      assert.deepEqual([e.repo, e.producto, e.de, e.para, e.cantidad, e.detalle], ['cerebro', 'cerebro', null, null, null, null]);
      assert.match(e.hora, /^[0-2][0-9]:[0-5][0-9]$/);
    }
    const real = await import('../../sitio/esquema/validar.mjs');
    const v = real.validarFoto(leerFoto(esc));
    assert.equal(v.ok, true, v.codigo);
  });
});

test('recolectar: sin la carpeta de ejecutables ni el plist la corrida entrega igual y no hay eventos DESPLIEGUE', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d);
    fs.rmSync(esc.rutas.ejecutables, { recursive: true });
    fs.rmSync(esc.config.plistWeb);
    assert.equal((await correr(esc, conEspias(esc).deps)).ok, true);
    assert.equal(JSON.parse(leerFoto(esc)).eventos.filter((e) => e.tipo === 'DESPLIEGUE').length, 0);
  });
});

test('recolectar: las llamadas a integraciones y el nombre de las sesiones sobreviven en sesiones.json y salen en la foto aunque el archivo no cambie', async () => {
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d, {
      sesionesLog: ['2027-01-15 09:00:00 ROL sesion-inventada-uno lider'],
      transcripciones: [{
        id: 'sesion-inventada-uno', edadMin: 1,
        lineas: [JSON.stringify({
          type: 'assistant', timestamp: new Date(AHORA - MINUTO_MS).toISOString(), sessionId: 'sesion-inventada-uno',
          message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: { command: 'gh pr view 42 --repo org-inventada/repo' } }] },
        })],
      }],
    });
    assert.equal((await correr(esc, conEspias(esc).deps)).ok, true);
    const guardado = JSON.parse(fs.readFileSync(path.join(esc.rutas.estado, 'sesiones.json'), 'utf8'));
    assert.equal(guardado.llamadas.length, 1);
    assert.equal(JSON.stringify(guardado).includes('org-inventada'), false, 'con --integracion-detalle no el comando completo no se guarda');
    assert.equal((await correr(esc, conEspias(esc).deps, AHORA + 30 * 1000)).ok, true);
    const foto = JSON.parse(leerFoto(esc));
    const e = foto.eventos.find((x) => x.tipo === 'INTEGRACION');
    assert.deepEqual([e.de, e.para, e.herramienta, e.objetivo, e.detalle], ['lider', 'github', 'gh pr view', '42', null]);
    assert.equal(foto.nodos.github.estado, 'USADA');
    assert.deepEqual([foto.nodos.github.ultima_texto, foto.nodos.lider.ultima_texto], [null, null]);
    assert.notEqual(foto.nodos.github.ultima_hora, null);
    assert.notEqual(foto.nodos.lider.ultima_hora, null);
  });
});
