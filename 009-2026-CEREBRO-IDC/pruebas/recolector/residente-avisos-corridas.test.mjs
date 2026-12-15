// El residente no repite sus lineas fijas de stderr en cada corrida: con un plist ausente y una transcripcion
// ilegible, N corridas dejan UNA linea de cada una, y vuelven a salir pasado AVISO_REPETIR_MS. La corrida es la
// REAL (`recolectar`), con fuentes inventadas en un temporal, reloj falso y vigilancia falsa.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { ejecutarPrograma } from '../../recolector/residente.mjs';
import { recolectar as recolectarReal } from '../../recolector/recolectar.mjs';
import { OPCIONES } from '../../recolector/config.mjs';
import { ANTIRREBOTE_MS, INTERVALO_MINIMO_MS, AVISO_REPETIR_MS, SEGUNDO_MS } from '../../recolector/constantes.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { montarEscenario } from './apoyo/escenario.mjs';
import { crearRelojFalso } from './apoyo/reloj-falso.mjs';
import { validarFoto } from './apoyo/validar-simulado.mjs';
import { asistente, texto } from './apoyo/transcripcion.mjs';
import { T0 } from './apoyo/montaje-bucle.mjs';

const NOMBRE_OPCION = {
  '--odin': 'odin', '--bandeja': 'bandeja', '--sesiones-log': 'sesionesLog', '--proyectos': 'proyectos', '--vigia': 'vigia',
  '--repo-codigo': 'repoCodigo', '--repo-gestion': 'repoGestion', '--estado': 'estado', '--entrega': 'entrega',
  '--ejecutables': 'ejecutables', '--plist-web': 'plistWeb',
};
const argvDe = (config) => OPCIONES.flatMap((o) => [o, config[NOMBRE_OPCION[o]]]);
const CORRIDAS = 5;
const LINEA_PLIST = 'despliegues: el plist de la web no se pudo leer, ninguno queda EN PRODUCCION';
const LINEA_ILEGIBLE = 'aviso: no se pudo leer una transcripcion de sesion';
const SENALES_DE_CORRIDA = [LINEA_PLIST, LINEA_ILEGIBLE];

function procesoFalso(argv) {
  const p = new EventEmitter();
  p.argv = ['node', 'residente.mjs', ...argv];
  p.salidas = [];
  p.escrito = [];
  p.exit = (codigo) => { p.salidas.push(codigo); };
  p.stderr = { write: (t) => { p.escrito.push(String(t).trimEnd()); } };
  return p;
}

/** `fs.watch` falso: guarda el escuchador de cada ruta para emitir eventos a mano. */
function observarFalso() {
  const escuchas = new Map();
  const observar = (ruta, _opciones, escuchar) => {
    escuchas.set(ruta, escuchar);
    return { close() {}, on() { return this; } };
  };
  return { observar, emitir: (ruta, nombre) => escuchas.get(ruta)('change', nombre) };
}

const hasta = async (cond, limiteMs = 10 * SEGUNDO_MS) => {
  const fin = Date.now() + limiteMs;
  while (!cond() && Date.now() < fin) await new Promise((r) => { setTimeout(r, 10); });
  return cond();
};

/** Escenario con una transcripcion legible y otra ilegible (permiso 000), el plist de la web ausente. */
async function escenarioConFallas(d) {
  const legible = ['s-uno', [asistente('s-uno', T0 - SEGUNDO_MS, [texto('hola inventado')])]];
  const ilegible = ['s-dos', [asistente('s-dos', T0 - SEGUNDO_MS, [texto('otro inventado')])]];
  const esc = await montarEscenario(d, { ahoraMs: T0, transcripciones: [legible, ilegible].map(([id, lineas]) => ({ id, lineas })) });
  fs.chmodSync(path.join(esc.rutas.proyectos, 'p1', 's-dos.jsonl'), 0);
  fs.rmSync(esc.rutas.plistWeb);
  return esc;
}

async function montar(d) {
  const esc = await escenarioConFallas(d);
  const tiempo = crearRelojFalso(T0);
  const proceso = procesoFalso(argvDe(esc.config));
  const vigilantes = observarFalso();
  const cuenta = { fin: 0, activas: 0 };
  const recolectar = async (datos) => {
    cuenta.activas += 1;
    try {
      return await recolectarReal(datos);
    } finally {
      cuenta.activas -= 1;
      cuenta.fin += 1;
    }
  };
  const vivo = await ejecutarPrograma(proceso, {
    cargarValidador: async () => ({ validarFoto }), observar: vigilantes.observar, reloj: tiempo.reloj,
    programar: tiempo.programar, recolectar, pid: process.pid,
  });
  const quieto = () => hasta(() => cuenta.activas === 0);
  /** Una corrida provocada por un cambio de transcripcion (marca sucias las sesiones) y espera a que termine. */
  const corrida = async () => {
    const antes = cuenta.fin;
    vigilantes.emitir(esc.rutas.proyectos, path.join('p1', 's-uno.jsonl'));
    await tiempo.avanzar(ANTIRREBOTE_MS + INTERVALO_MINIMO_MS);
    assert.equal(await hasta(() => cuenta.fin > antes), true, 'la corrida termino');
    await quieto();
  };
  const lineas = (linea) => proceso.escrito.filter((l) => l === linea).length;
  return { tiempo, proceso, vivo, cuenta, corrida, lineas, quieto };
}

test('residente: la misma condicion durante N corridas deja UNA linea, y vuelve a salir pasado AVISO_REPETIR_MS', async () => {
  await conTemporal(async (d) => {
    const m = await montar(d);
    await m.tiempo.avanzar(0);
    assert.equal(await hasta(() => m.cuenta.fin >= 1), true, 'primera corrida');
    await m.quieto();
    for (let i = 1; i < CORRIDAS; i += 1) await m.corrida();
    assert.ok(m.cuenta.fin >= CORRIDAS, `corridas: ${m.cuenta.fin}`);
    for (const linea of SENALES_DE_CORRIDA) assert.equal(m.lineas(linea), 1, linea);

    await m.tiempo.avanzar(AVISO_REPETIR_MS);
    await m.quieto();
    await m.corrida();
    for (const linea of SENALES_DE_CORRIDA) assert.equal(m.lineas(linea), 2, `${linea} (tras AVISO_REPETIR_MS)`);
    await m.vivo.cerrar();
  });
});
