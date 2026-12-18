// Vigilancia del TABLERO opcional (`--tablero`): `fs.watch` inyectado, rutas inventadas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { crearVigilancia } from '../../recolector/vigilancia.mjs';

const CONFIG = Object.freeze({
  odin: '/inv/odin', bandeja: '/inv/odin/BANDEJA.md', sesionesLog: '/inv/claude/sesiones.log', proyectos: '/inv/claude/proyectos', vigia: '/inv/vigia',
  repoCodigo: '/inv/codigo', repoGestion: '/inv/gestion', estado: '/inv/estado', entrega: '/inv/entrega', ejecutables: '/inv/ejecutables', plistWeb: '/inv/web.plist',
});

function montar(config) {
  const abiertos = [];
  const disparos = { n: 0 };
  const observar = (ruta, opciones, escuchar) => {
    const w = { ruta, cerrado: false, close() { w.cerrado = true; }, on() { return w; }, emitir: (nombre) => escuchar('change', nombre) };
    abiertos.push(w);
    return w;
  };
  const v = crearVigilancia({ config, memoria: { marcarSucia: () => ({ ok: false, codigo: 'FUENTE' }) }, bucle: { disparar: () => { disparos.n += 1; } }, observar });
  v.iniciar();
  return { v, abiertos, disparos };
}

test('sin --tablero se vigilan las cinco carpetas de siempre', () => {
  assert.equal(montar(CONFIG).abiertos.length, 5);
});

test('con --tablero fuera de ODIN se vigila su carpeta y solo su nombre dispara la corrida', () => {
  const m = montar({ ...CONFIG, tablero: '/inv/otra/TABLERO.md' });
  assert.equal(m.abiertos.length, 6);
  const w = m.abiertos.find((a) => a.ruta === '/inv/otra');
  w.emitir('otro-archivo.md');
  assert.equal(m.disparos.n, 0);
  w.emitir('TABLERO.md');
  assert.equal(m.disparos.n, 1);
  w.emitir(null);
  assert.equal(m.disparos.n, 2);
  m.v.detener();
  assert.ok(m.abiertos.every((a) => a.cerrado));
});

test('con --tablero dentro de ODIN no se abre otro vigilante: ODIN ya se vigila entero', () => {
  assert.equal(montar({ ...CONFIG, tablero: '/inv/odin/TABLERO.md' }).abiertos.length, 5);
});
