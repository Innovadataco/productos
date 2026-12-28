// @ts-check
/**
 * monitor-5 · la caja de cada tarea programada (Auditoría, Parte diario) en Control de operación sale de `programadas` de monitor.json,
 * sin tocar la foto cerebro-2: «OK · última hh:mm» o «FALLA · última hh:mm» (hora de Bogotá; la fecha completa va en el texto completo) y
 * «sin dato» si no hay corrida, el nombre no cruza con UNA sola fila o el monitor no se leyó. Nunca «EN PAUSA» (el estado de la foto se ignora).
 * Datos inventados; los nombres de las tareas salen de la tabla cerrada `TAREAS_MONITOR` (un solo lugar para cambiarlos).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TAREAS_MONITOR, estadoTarea, normalizarNombre, crearAlmacenProgramadas } from '../../sitio/app/tareas-monitor.mjs';
import { armarGrafo } from '../../sitio/app/grafo-modelo.mjs';
import { armarVista } from '../../sitio/app/vista.mjs';
import { iniciarCiclo } from '../../sitio/app/ciclo.mjs';
import { iniciarTokens } from '../../sitio/app/tokens-app.mjs';
import { leerGenerada, MS_MINUTO } from '../../sitio/app/hora.mjs';
import { fotoGrafo, AHORA_MS } from './foto-grafo.mjs';
import { crearDocFalso } from './doc-falso.mjs';

const MONITOR = readFileSync(new URL('./fixtures/monitor-ejemplo.ficticio.json', import.meta.url), 'utf8');
const FOTO_PAGINA = readFileSync(new URL('./foto-pagina.ficticio.json', import.meta.url), 'utf8');
const [AUDITORIA, PARTE] = [TAREAS_MONITOR.auditoria[0], TAREAS_MONITOR.parte_diario[0]];
const ULTIMA = '2026-12-17T07:03:00-05:00';

/** Una fila de `programadas` como la lee la página (`leerMonitor`). @param {string} nombre @param {Record<string, unknown>} [extra] */
const fila = (nombre, extra = {}) => ({ nombre, cron: '3 7 * * 1-5', activa: true, ultima: ULTIMA, proxima: '2026-12-18T07:03:00-05:00', estado: 'OK', ...extra });
/** @param {Record<string, any>[] | null} programadas @param {(f: Record<string, any>) => void} [cambio] */
function grafo(programadas, cambio) {
  const foto = fotoGrafo(cambio);
  const gen = /** @type {any} */ (leerGenerada(foto.generada));
  return armarGrafo({ foto, ahoraMs: AHORA_MS, generadaMs: gen.epocaMs, programadas });
}
/** @param {ReturnType<typeof grafo>} g @param {string} id */
const caja = (g, id) => /** @type {any} */ (g.cajas.find((c) => c.id === id));

test('OK: «OK · última hh:mm» con la hora de Bogotá y la fecha completa en el texto completo', () => {
  const g = grafo([fila(PARTE)]);
  assert.equal(caja(g, 'parte_diario').linea2, 'OK · última 07:03');
  assert.equal(caja(g, 'parte_diario').estado.texto, 'OK');
  assert.equal(caja(g, 'parte_diario').completo, 'OK · última 2026-12-17 07:03');
});

test('la hora sale en America/Bogota aunque la última corrida venga en UTC, y el día también cambia con la zona', () => {
  assert.equal(caja(grafo([fila(AUDITORIA, { ultima: '2026-12-17T12:03:00Z' })]), 'auditoria').linea2, 'OK · última 07:03');
  const cruzaDia = caja(grafo([fila(AUDITORIA, { ultima: '2026-12-18T03:41:00Z' })]), 'auditoria');
  assert.equal(cruzaDia.linea2, 'OK · última 22:41');
  assert.equal(cruzaDia.completo, 'OK · última 2026-12-17 22:41');
});

test('FALLA: «FALLA · última hh:mm» en rojo cuando la fila de programadas está en FALLO', () => {
  const g = grafo([fila(AUDITORIA, { estado: 'FALLO', ultima: '2026-12-17T06:41:00-05:00' })]);
  assert.equal(caja(g, 'auditoria').linea2, 'FALLA · última 06:41');
  assert.deepEqual(caja(g, 'auditoria').estado, { texto: 'FALLA', color: 'c-rojo' });
  assert.equal(caja(g, 'parte_diario').linea2, 'sin dato', 'la otra tarea no se contagia');
});

test('sin corrida: la última vacía, ilegible o el estado SIN_DATO dan «sin dato» (no OK ni FALLA inventados)', () => {
  for (const ultima of ['', 'ayer', '2026-12-17T07:03', '2026-02-31T07:03:00-05:00']) {
    const c = caja(grafo([fila(PARTE, { ultima })]), 'parte_diario');
    assert.equal(c.linea2, 'sin dato', JSON.stringify(ultima));
    assert.equal(c.estado.texto, 'SIN DATO');
    assert.equal(c.estado.color, 'c-gris');
  }
  assert.equal(caja(grafo([fila(PARTE, { estado: 'SIN_DATO' })]), 'parte_diario').linea2, 'sin dato');
});

test('nombre duplicado o sin fila: más de una coincidencia o ninguna dan «sin dato»', () => {
  assert.equal(caja(grafo([fila(PARTE), fila(PARTE, { ultima: '2026-12-17T06:00:00-05:00' })]), 'parte_diario').linea2, 'sin dato');
  assert.equal(caja(grafo([fila('odin-sync'), fila('Respaldo de ejemplo')]), 'parte_diario').linea2, 'sin dato');
  assert.equal(caja(grafo([]), 'auditoria').linea2, 'sin dato');
  const dos = estadoTarea('parte_diario', [fila(PARTE), fila(PARTE.toUpperCase())]);
  assert.equal(dos.estado, 'SIN_DATO', 'mayúsculas distintas siguen siendo el mismo nombre');
});

test('el cruce es por nombre normalizado: tildes, mayúsculas, guiones y espacios de más no cambian la coincidencia', () => {
  assert.equal(normalizarNombre('  Parte-Diario   de FÁBRICA '), normalizarNombre('parte diario de fabrica'));
  assert.equal(normalizarNombre('Auditoría'), normalizarNombre('AUDITORIA'));
  assert.equal(normalizarNombre('parte_diario'), 'parte diario');
  assert.notEqual(normalizarNombre('parte diario'), normalizarNombre('parte diario 2'));
  assert.equal(estadoTarea('parte_diario', [fila(`  ${PARTE.toUpperCase()}  `)]).estado, 'OK');
  assert.equal(estadoTarea('parte_diario', [fila(`${PARTE} (copia)`)]).estado, 'SIN_DATO', 'un nombre parecido no cruza');
});

test('monitor caído o sin leer (null o ausente): «sin dato» en las dos cajas, y un id que no es tarea también', () => {
  for (const programadas of [null, undefined]) {
    const g = grafo(/** @type {any} */ (programadas));
    for (const id of ['auditoria', 'parte_diario']) {
      assert.equal(caja(g, id).linea2, 'sin dato', id);
      assert.equal(caja(g, id).completo, 'sin dato', id);
    }
  }
  assert.equal(estadoTarea('lider', [fila(PARTE)]).estado, 'SIN_DATO');
  assert.equal(estadoTarea('parte_diario', /** @type {any} */ ('texto')).estado, 'SIN_DATO');
  assert.equal(estadoTarea('parte_diario', /** @type {any} */ ([null, 7, 'x'])).estado, 'SIN_DATO');
});

test('la caja ignora el estado de la foto: con la tarea EN_PAUSA en cerebro-2 y OK en programadas dice OK; nunca «EN PAUSA»', () => {
  const g = grafo([fila(AUDITORIA), fila(PARTE)], (f) => {
    f.nodos.auditoria = { estado: 'EN_PAUSA', ultima_hora: null, ultima_texto: null, rol_deducido: false };
    f.nodos.parte_diario = { estado: 'EN_PAUSA', ultima_hora: '05:00', ultima_texto: 'texto de la foto', rol_deducido: false };
  });
  for (const id of ['auditoria', 'parte_diario']) {
    assert.equal(caja(g, id).linea2, 'OK · última 07:03', id);
    assert.equal(/EN PAUSA/i.test(JSON.stringify(caja(g, id))), false, id);
  }
  const caido = grafo(null);
  assert.equal(/EN PAUSA/i.test(JSON.stringify([caja(caido, 'auditoria'), caja(caido, 'parte_diario')])), false, 'monitor caído: tampoco');
});

test('el encendido de la caja no depende de la foto: una corrida de hace menos de 5 min la enciende; una vieja, no', () => {
  const reciente = new Date(AHORA_MS - 2 * MS_MINUTO - 17 * (MS_MINUTO / 60)).toISOString();
  assert.equal(caja(grafo([fila(PARTE, { ultima: reciente })]), 'parte_diario').activa, true);
  assert.equal(caja(grafo([fila(PARTE)]), 'parte_diario').activa, false);
});

test('armarVista recibe `programadas` como cuarto parámetro y lo lleva hasta la caja; sin él, «sin dato»', () => {
  const foto = JSON.parse(FOTO_PAGINA);
  const ahora = Date.UTC(2026, 11, 17, 15, 22, 0);
  const con = /** @type {any} */ (armarVista(foto, ahora, null, [fila(PARTE)]));
  assert.equal(con.ok, true);
  assert.equal(con.grafo.cajas.find((/** @type {any} */ c) => c.id === 'parte_diario').linea2, 'OK · última 07:03');
  const sin = /** @type {any} */ (armarVista(foto, ahora));
  assert.equal(sin.grafo.cajas.find((/** @type {any} */ c) => c.id === 'parte_diario').linea2, 'sin dato');
});

test('almacén en memoria: parte vacío (sin dato), guarda la última lista, y lo que no es lista vuelve a sin dato', () => {
  const a = crearAlmacenProgramadas();
  assert.equal(a.leer(), null);
  const lista = [fila(PARTE)];
  a.poner(lista);
  assert.deepEqual(a.leer(), lista);
  a.poner(null);
  assert.equal(a.leer(), null);
  a.poner(/** @type {any} */ ('no es lista'));
  assert.equal(a.leer(), null);
});

test('iniciarTokens avisa `alProgramadas` con la lista de cada lectura y con null si el monitor falla; sin la función sigue igual', async () => {
  const avisos = /** @type {any[]} */ ([]);
  const respuesta = (/** @type {boolean} */ ok, /** @type {string} */ cuerpo) => async () => ({ ok, status: ok ? 200 : 500, headers: { get: () => null }, text: async () => cuerpo });
  const entorno = (/** @type {() => Promise<any>} */ pedir) => ({ doc: crearDocFalso().doc, pedir, unaVez: () => () => {} });
  const bueno = iniciarTokens({ ...entorno(respuesta(true, MONITOR)), alProgramadas: (p) => avisos.push(p) });
  await bueno.ciclo.espera();
  assert.equal(avisos.length, 1);
  assert.equal(avisos[0].find((/** @type {any} */ p) => p.nombre === 'Parte diario de fábrica').estado, 'OK');
  const roto = iniciarTokens({ ...entorno(respuesta(false, '')), alProgramadas: (p) => avisos.push(p) });
  await roto.ciclo.espera();
  assert.equal(avisos.at(-1), null, 'monitor caído = sin dato');
  const mudo = iniciarTokens(entorno(respuesta(true, MONITOR)));
  await mudo.ciclo.espera();
  assert.equal(avisos.length, 2, 'sin alProgramadas no avisa a nadie y no lanza');
});

test('iniciarCiclo lee `programadas` en cada pintado: la caja de la página dice «OK · última hh:mm» y, sin la opción, «sin dato»', async () => {
  const ceder = () => new Promise((ok) => { setImmediate(ok); });
  const validar = (/** @type {string} */ t) => ({ ok: true, foto: JSON.parse(t) });
  const montar = async (/** @type {object} */ extra) => {
    const dom = crearDocFalso();
    const ciclo = iniciarCiclo({
      doc: dom.doc, pedir: async () => new Response(FOTO_PAGINA, { status: 200 }), validar, ahora: () => Date.UTC(2026, 11, 17, 15, 22, 0),
      programar: () => () => {}, unaVez: () => () => {}, ...extra,
    });
    for (let i = 0; i < 20; i += 1) await ceder();
    ciclo.detener();
    return dom.escrituras.join('\n');
  };
  assert.match(await montar({ programadas: () => [fila(PARTE)] }), /OK · última 07:03/);
  assert.equal(/OK · última/.test(await montar({})), false);
});
