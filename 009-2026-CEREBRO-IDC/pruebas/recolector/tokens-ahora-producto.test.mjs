// Prueba de producto de «Ahora» por rol: el `monitor.json` lo arma el recolector real (recolectar + monitor.mjs + validador),
// no un fixture, desde transcripciones inventadas de roles distintos en carpetas temporales.
// Contrato monitor-4: la suma de `tokens.por_rol.ahora` es igual a `tokens.ahora_por_minuto`, con la tolerancia de un
// redondeo por rol. Mutantes que la ponen en rojo (probados en una copia):
//  - `VENTANA_AHORA_MIN` de `recolector/tokens-por-rol.mjs` distinta de la de `tokens-agregado.mjs` (y al revés): las tres pruebas fallan;
//  - `cuadraAhora` de `sitio/esquema/validar-por-rol.mjs` siempre verdadera, o con una tolerancia muy suelta: falla la tercera.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { recolectar, dependenciasReales } from '../../recolector/recolectar.mjs';
import { crearContadorTokens } from '../../recolector/tokens.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';
import { MINUTO_MS } from '../../recolector/constantes.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { entorno } from './apoyo/repo-git.mjs';
import { validarFoto } from './apoyo/validar-simulado.mjs';
import { montarEscenario, AHORA } from './apoyo/escenario.mjs';
import { linea, lineaTitulo, montar } from './apoyo/transcripciones-tokens.mjs';
import { SIN_RSS } from './apoyo/sin-rss.mjs';

const git = crearGit({ entorno: entorno(AHORA) });
const SIN_DESPLIEGUES = async () => ({ ok: true, valor: [] });
const ANTES_DE_LA_VENTANA = 7; // minutos: fuera de los últimos 5
const PASO_ESQUEMA = 2;

const salida = (conv, minutosAntes, n, id) => linea({ ms: AHORA - minutosAntes * MINUTO_MS, id: `msg_${conv}_${id}`, req: `req_${conv}_${id}`, sesion: conv, uso: [n, 0, 0, 0] });
const todos = (...tipos) => tipos;
const SUMA = (xs) => xs.reduce((a, b) => a + b, 0);

/** Tres roles y «otras»; cada uno con cifras que NO caen justas en el promedio de 5 minutos (el redondeo por rol difiere del total). */
function conversaciones() {
  return [
    { carpeta: 'proyecto-a', conv: 'conv-a', lineas: [lineaTitulo('conv-a', 'Desarrollo PI'), salida('conv-a', 1, 7, 1), salida('conv-a', ANTES_DE_LA_VENTANA, 600, 2)] },
    { carpeta: 'proyecto-b', conv: 'conv-b', lineas: [lineaTitulo('conv-b', 'Líder de Fábrica'), salida('conv-b', 2, 7, 1), salida('conv-b', ANTES_DE_LA_VENTANA, 600, 2)] },
    { carpeta: 'proyecto-c', conv: 'conv-c', lineas: [salida('conv-c', 3, 7, 1)] },
  ];
}

/** El recolector real sobre fuentes inventadas: devuelve el `monitor.json` leído de la entrega y las piezas para repetir la compuerta. */
async function monitorReal(d) {
  const esc = await montarEscenario(d, { ahoraMs: AHORA });
  montar(esc.config.proyectos, conversaciones(), AHORA);
  const avisos = [];
  const contador = crearContadorTokens({ rss: SIN_RSS, proyectos: esc.config.proyectos, reloj: () => AHORA, registrar: () => {} });
  await contador.esperarPrimeraPasada();
  const deps = { ...dependenciasReales({ config: esc.config, validarFoto, git, registrar: (l) => avisos.push(l), leerTokens: (ms, ctx) => contador.leer(ms, ctx) }), leerDespliegues: SIN_DESPLIEGUES };
  const r = await recolectar({ config: esc.config, ahoraMs: AHORA, deps });
  assert.equal(r.ok, true, JSON.stringify(r));
  const texto = fs.readFileSync(path.join(esc.rutas.entrega, 'monitor.json'), 'utf8');
  return { esc, deps, avisos, texto, monitor: JSON.parse(texto), cerrar: () => contador.detener() };
}

test('producto: en el monitor.json del recolector real, la suma de «Ahora» por rol cuadra con ahora_por_minuto y el monitor valida', async () => {
  await conTemporal(async (d) => {
    const { texto, monitor, cerrar } = await monitorReal(d);
    cerrar();
    const { ahora, ...resto } = monitor.tokens.por_rol;
    assert.ok(resto.dias.length === 60);
    assert.deepEqual(Object.keys(ahora).sort(), ['desarrollo_pi', 'lider', 'otras'], 'tres conversaciones, tres roles');
    assert.deepEqual(todos(ahora.desarrollo_pi, ahora.lider, ahora.otras), [1, 1, 1], '7 tokens en 5 minutos: 1 por minuto en cada rol');
    assert.equal(monitor.tokens.ahora_por_minuto, 4, '21 tokens en 5 minutos: 4 por minuto en total (y 3 por la suma de los roles)');
    const suma = SUMA(Object.values(ahora));
    assert.notEqual(suma, monitor.tokens.ahora_por_minuto, 'el caso ejerce la tolerancia: cada rol redondea por su lado');
    assert.ok(Math.abs(suma - monitor.tokens.ahora_por_minuto) <= Object.keys(ahora).length, 'dentro de un redondeo por rol');
    const v = validarMonitor(texto);
    assert.equal(v.ok, true, v.codigo);
  });
});

test('producto: lo anterior a la ventana de 5 minutos no entra en «Ahora» de ningún rol ni en ahora_por_minuto (las dos cifras, la misma ventana)', async () => {
  await conTemporal(async (d) => {
    const { monitor, cerrar } = await monitorReal(d);
    cerrar();
    const mayor = Math.max(...Object.values(monitor.tokens.por_rol.ahora));
    assert.ok(mayor < 2, `con 600 tokens fuera de la ventana, ningún rol pasa de 1 por minuto (salió ${mayor})`);
    assert.ok(monitor.tokens.ahora_por_minuto < 5);
  });
});

test('compuerta: un monitor armado a mano donde «Ahora» por rol NO cuadra con ahora_por_minuto se rechaza en el paso del esquema y no se entrega', async () => {
  await conTemporal(async (d) => {
    const { esc, deps, monitor, avisos, cerrar } = await monitorReal(d);
    cerrar();
    assert.deepEqual(avisos, [], 'el monitor bueno no deja avisos');
    const entrega = path.join(esc.rutas.entrega, 'monitor.json');
    fs.rmSync(entrega);
    const aMano = structuredClone(monitor.tokens);
    aMano.por_rol.ahora.lider += 50; // 51 por minuto en un rol y 4 en total
    const r = await recolectar({ config: esc.config, ahoraMs: AHORA, deps: { ...deps, leerTokens: async () => aMano } });
    assert.equal(r.ok, true, 'la foto no se toca');
    assert.deepEqual(avisos, [`aviso: monitor no entregado · paso ${PASO_ESQUEMA} · ESQUEMA`]);
    assert.equal(fs.existsSync(entrega), false, 'lo que no cuadra no llega a monitor.json');
    const directo = validarMonitor(JSON.stringify({ ...monitor, tokens: aMano }));
    assert.equal(directo.ok, false);
    // y con la tolerancia exacta (un redondeo por rol) sí pasa: el rechazo es por la distancia, no por tocar el dato
    const dentro = structuredClone(monitor.tokens);
    dentro.por_rol.ahora.lider += 1;
    assert.equal(validarMonitor(JSON.stringify({ ...monitor, tokens: dentro })).ok, true);
  });
});
