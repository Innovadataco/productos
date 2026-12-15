// Vigilancia del residente: `fs.watch` recursivo INYECTADO (nada de FSEvents aqui). Cada evento marca
// sucia SU fuente en la memoria y dispara el bucle. Rutas y archivos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import { crearVigilancia, avisoSinVigilancia } from '../../recolector/vigilancia.mjs';

const CONFIG = Object.freeze({
  odin: '/inv/odin',
  bandeja: '/inv/odin/BANDEJA.md',
  sesionesLog: '/inv/claude/sesiones.log',
  proyectos: '/inv/claude/proyectos',
  vigia: '/inv/vigia',
  repoCodigo: '/inv/codigo',
  repoGestion: '/inv/gestion',
  estado: '/inv/estado',
  entrega: '/inv/entrega',
  ejecutables: '/inv/ejecutables',
  plistWeb: '/inv/web.plist',
});

/** `observar` falso: registra lo abierto y deja emitir eventos a mano. Las rutas que se pidan en `fallan` lanzan. */
function observarFalso({ fallan = [] } = {}) {
  const abiertos = [];
  const peticiones = [];
  const fallos = new Set(fallan);
  const observar = (ruta, opciones, escuchar) => {
    peticiones.push(`${ruta}|${opciones.recursive === true}`);
    if (fallos.has(ruta)) throw new Error('RUTA-REAL-SECRETA /otra/ruta');
    const manejadores = {};
    const w = {
      ruta, recursivo: opciones.recursive === true, cerrado: false,
      close() { w.cerrado = true; },
      on(evento, fn) { manejadores[evento] = fn; return w; },
      emitir: (nombre, tipo = 'change') => escuchar(tipo, nombre),
      error: () => manejadores.error?.(new Error('VALOR-SECRETO')),
    };
    abiertos.push(w);
    return w;
  };
  return { observar, abiertos, peticiones, fallos };
}

function montar({ config = CONFIG, fallan = [], marcarSucia } = {}) {
  const falso = observarFalso({ fallan });
  const marcadas = [];
  const avisos = [];
  const registro = { disparos: 0 };
  const memoria = { marcarSucia: marcarSucia ?? ((n) => { marcadas.push(n); return { ok: true, valor: true }; }) };
  const bucle = { disparar: () => { registro.disparos += 1; } };
  const v = crearVigilancia({ config, memoria, bucle, observar: falso.observar, avisar: (l) => avisos.push(l) });
  const de = (ruta, recursivo) => falso.abiertos.find((w) => w.ruta === ruta && w.recursivo === recursivo);
  return { v, falso, marcadas, avisos, registro, de };
}

test('vigilancia: iniciar abre exactamente cinco vigilancias (BANDEJA, ODIN recursivo, sesiones.log, transcripciones recursivo, vigia)', () => {
  const m = montar();
  m.v.iniciar();
  assert.deepEqual(
    m.falso.peticiones.sort(),
    ['/inv/claude|false', '/inv/claude/proyectos|true', '/inv/odin|false', '/inv/odin|true', '/inv/vigia|false'].sort(),
  );
});

test('vigilancia: commits y despliegues no se vigilan (ni los repos de codigo y gestion, ni los ejecutables, ni el plist)', () => {
  const m = montar();
  m.v.iniciar();
  const rutas = m.falso.abiertos.map((w) => w.ruta);
  for (const ruta of [CONFIG.repoCodigo, CONFIG.repoGestion, CONFIG.ejecutables, CONFIG.plistWeb]) {
    assert.equal(rutas.some((r) => r === ruta || r.startsWith(`${ruta}/`)), false, ruta);
  }
});

test('vigilancia: un cambio en BANDEJA.md marca bandeja y dispara una vez; otro archivo de su carpeta, nada', () => {
  const m = montar();
  m.v.iniciar();
  m.de('/inv/odin', false).emitir('BANDEJA.md');
  assert.deepEqual(m.marcadas, ['bandeja']);
  assert.equal(m.registro.disparos, 1);
  m.de('/inv/odin', false).emitir('INICIO.md');
  assert.deepEqual(m.marcadas, ['bandeja']);
  assert.equal(m.registro.disparos, 1);
});

test('vigilancia: en ODIN, .git marca odin e historial; el arbol de trabajo solo odin; .git/objects se filtra', () => {
  const m = montar();
  m.v.iniciar();
  const odin = m.de('/inv/odin', true);
  odin.emitir('.git/refs/heads/main');
  assert.deepEqual(m.marcadas, ['odin', 'historial']);
  m.marcadas.length = 0;
  odin.emitir('notas/ficha.md');
  assert.deepEqual(m.marcadas, ['odin']);
  m.marcadas.length = 0;
  const disparos = m.registro.disparos;
  odin.emitir('.git/objects/ab/cdef0123');
  odin.emitir('.git/objects');
  assert.deepEqual(m.marcadas, []);
  assert.equal(m.registro.disparos, disparos);
});

test('vigilancia: sesiones.log y las transcripciones .jsonl marcan sesiones; otros archivos no', () => {
  const m = montar();
  m.v.iniciar();
  m.de('/inv/claude', false).emitir('sesiones.log');
  assert.deepEqual(m.marcadas, ['sesiones']);
  m.de('/inv/claude', false).emitir('otra-cosa.log');
  assert.deepEqual(m.marcadas, ['sesiones']);
  m.de('/inv/claude/proyectos', true).emitir('p1/uno.jsonl');
  assert.deepEqual(m.marcadas, ['sesiones', 'sesiones']);
  m.de('/inv/claude/proyectos', true).emitir('p1/uno.txt');
  m.de('/inv/claude/proyectos', true).emitir('p1');
  assert.equal(m.marcadas.length, 2);
  assert.equal(m.registro.disparos, 2);
});

test('vigilancia: cualquier cambio en la carpeta del vigia marca vigia', () => {
  const m = montar();
  m.v.iniciar();
  m.de('/inv/vigia', false).emitir('PI');
  m.de('/inv/vigia', false).emitir('Inversiones', 'rename');
  assert.deepEqual(m.marcadas, ['vigia', 'vigia']);
  assert.equal(m.registro.disparos, 2);
});

test('vigilancia: los eventos que vienen de la carpeta de estado o de la de entrega se ignoran', () => {
  const config = { ...CONFIG, estado: '/inv/vigia/estado', entrega: '/inv/claude/proyectos/entrega' };
  const m = montar({ config });
  m.v.iniciar();
  m.de('/inv/vigia', false).emitir('estado');
  m.de('/inv/claude/proyectos', true).emitir('entrega/foto.json');
  m.de('/inv/claude/proyectos', true).emitir('entrega/.foto.json.tmp-123.jsonl');
  assert.deepEqual(m.marcadas, []);
  assert.equal(m.registro.disparos, 0);
  m.de('/inv/vigia', false).emitir('PI');
  assert.deepEqual(m.marcadas, ['vigia'], 'lo que no es de esas carpetas si cuenta');
});

test('vigilancia: un evento sin nombre de archivo marca todas las fuentes de esa vigilancia', () => {
  const m = montar();
  m.v.iniciar();
  m.de('/inv/odin', true).emitir(null);
  assert.deepEqual(m.marcadas.sort(), ['historial', 'odin']);
  m.marcadas.length = 0;
  m.de('/inv/vigia', false).emitir(null);
  assert.deepEqual(m.marcadas, ['vigia']);
});

test('vigilancia: un fs.watch que lanza deja esa fuente sin vigilancia con un aviso fijo, sin la ruta ni el error', () => {
  const m = montar({ fallan: ['/inv/claude/proyectos'] });
  assert.doesNotThrow(() => m.v.iniciar());
  assert.deepEqual(m.avisos, ['aviso: vigilancia no disponible (sesiones)']);
  assert.equal(avisoSinVigilancia('sesiones'), m.avisos[0]);
  for (const linea of m.avisos) assert.equal(/SECRETA|\/inv|\/otra/.test(linea), false);
  assert.deepEqual(m.v.estado().sinVigilancia, ['proyectos']);
  assert.equal(m.falso.abiertos.length, 4, 'las demas siguen vigiladas');
  m.de('/inv/vigia', false).emitir('PI');
  assert.deepEqual(m.marcadas, ['vigia']);
});

test('vigilancia: reintentar abre solo la que falto, no repite el aviso mientras siga fallando y queda vigilada al volver', () => {
  const m = montar({ fallan: ['/inv/claude/proyectos'] });
  m.v.iniciar();
  const antes = m.falso.peticiones.length;
  m.v.reintentar();
  assert.equal(m.falso.peticiones.length, antes + 1, 'un intento solo, de la que fallo');
  assert.deepEqual(m.avisos, ['aviso: vigilancia no disponible (sesiones)'], 'sin aviso repetido');
  m.falso.fallos.clear();
  m.v.reintentar();
  assert.deepEqual(m.v.estado().sinVigilancia, []);
  assert.equal(m.falso.abiertos.length, 5);
  m.de('/inv/claude/proyectos', true).emitir('p1/uno.jsonl');
  assert.deepEqual(m.marcadas, ['sesiones']);
  m.v.reintentar();
  assert.equal(m.falso.abiertos.length, 5, 'las sanas no se vuelven a abrir');
});

test('vigilancia: si una vigilancia falla de nuevo despues de recuperarse, avisa otra vez', () => {
  const m = montar({ fallan: ['/inv/vigia'] });
  m.v.iniciar();
  m.falso.fallos.clear();
  m.v.reintentar();
  m.falso.fallos.add('/inv/vigia');
  m.de('/inv/vigia', false).error();
  assert.deepEqual(m.avisos, ['aviso: vigilancia no disponible (vigia)', 'aviso: vigilancia no disponible (vigia)']);
});

test('vigilancia: un error del vigilante lo cierra, marca sus fuentes sucias, dispara y lo deja sin vigilancia', () => {
  const m = montar();
  m.v.iniciar();
  const odin = m.de('/inv/odin', true);
  assert.doesNotThrow(() => odin.error());
  assert.equal(odin.cerrado, true);
  assert.deepEqual(m.marcadas.sort(), ['historial', 'odin']);
  assert.equal(m.registro.disparos, 1);
  assert.deepEqual(m.avisos, ['aviso: vigilancia no disponible (odin)']);
  assert.deepEqual(m.v.estado().sinVigilancia, ['odin']);
  for (const linea of m.avisos) assert.equal(/SECRETO/.test(linea), false);
});

test('vigilancia: detener cierra todos los vigilantes, ignora lo que llegue despues y no abre mas', () => {
  const m = montar({ fallan: ['/inv/vigia'] });
  m.v.iniciar();
  m.v.detener();
  assert.ok(m.falso.abiertos.every((w) => w.cerrado));
  assert.equal(m.falso.abiertos.length, 4);
  m.de('/inv/odin', false).emitir('BANDEJA.md');
  assert.deepEqual(m.marcadas, []);
  assert.equal(m.registro.disparos, 0);
  m.falso.fallos.clear();
  m.v.reintentar();
  m.v.iniciar();
  assert.equal(m.falso.abiertos.length, 4);
  assert.doesNotThrow(() => m.v.detener());
});

test('vigilancia: un cierre que lanza no impide cerrar los demas', () => {
  const m = montar();
  m.v.iniciar();
  m.falso.abiertos[0].close = () => { throw new Error('cierre'); };
  assert.doesNotThrow(() => m.v.detener());
  assert.ok(m.falso.abiertos.slice(1).every((w) => w.cerrado));
});

test('vigilancia: el escuchador nunca lanza, ni con una memoria que falla ni con un nombre raro', () => {
  const m = montar({ marcarSucia: () => { throw new Error('memoria'); } });
  m.v.iniciar();
  assert.doesNotThrow(() => m.de('/inv/vigia', false).emitir('PI'));
  assert.doesNotThrow(() => m.de('/inv/vigia', false).emitir(Buffer.from('PI')));
  assert.doesNotThrow(() => m.de('/inv/odin', true).emitir('../../fuera'));
});
