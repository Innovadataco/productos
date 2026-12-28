// Monitor 5 · la linea base de la version de 008 toma su hora de despliegue de la fila [008] del TABLERO («en produccion `<hex>`» + primera
// `dd-mm hh:mm`) SOLO si ese hex es prefijo de la version de 12 hex que dio la salud. Datos inventados. Ese dato es interno: no llega al monitor.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { crearVersion008, ARCHIVO_VERSION_008, FORMATO_VERSION_008 } from '../../recolector/version-008.mjs';
import { parsearTablero } from '../../recolector/fuente-tablero.mjs';
import { derivarMonitor } from '../../recolector/monitor.mjs';
import { compuertaMonitor } from '../../recolector/compuerta-monitor.mjs';
import { instanteBogota } from '../../recolector/tiempo.mjs';
import { MINUTO_MS } from '../../recolector/constantes.mjs';
import { congelar } from '../../recolector/resultado.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';

const AHORA = instanteBogota({ anio: 2026, mes: 12, dia: 28, hora: 9, minuto: 14 });
const DESPLIEGUE = instanteBogota({ anio: 2026, mes: 12, dia: 28, hora: 7, minuto: 44 });
const HEX = '7f3a9c1d';
const VERSION = `${HEX}9a1b`;
const OTRA = 'ffe0d1c2b3a4';
const CABECERA = '| Área | Iniciativa | Estado | Próximo hito | Fecha | Bloqueo | Ficha |\n| --- | --- | --- | --- | --- | --- | --- |';
const FRASE_INTERNA = 'frase interna del tablero que no debe salir';
const estado008 = (hex, cuando) => `**Máxima prioridad de la Dirección** · ${cuando}: en producción \`${hex}\` ${FRASE_INTERNA}`;
const tablero = (estado) => ['# TABLERO ficticio', '', CABECERA, `| IDC | [008] Inversiones de ejemplo | ${estado} | Hito | 10-12 | — | x |`].join('\n');
const filas = (estado, ahoraMs = AHORA) => parsearTablero(tablero(estado), { ahoraMs });
const saludCon = (version) => ({ leer: async () => ({ ok: true, valor: { version } }) });
/** La confirmacion que la compuerta saca del TABLERO para [008]. */
const confirmacionDe = (estado, ahoraMs = AHORA) => filas(estado, ahoraMs).find((f) => f.codigo === '[008]')?.produccion ?? null;
const leer = (dir, version, estado, ahoraMs = AHORA) => crearVersion008({ dir, salud: saludCon(version) }).leer(ahoraMs, confirmacionDe(estado, ahoraMs));

test('linea base con el hex del TABLERO como prefijo de la version: desplegadoMs es la primera dd-mm hh:mm de la celda (Bogota), y se guarda', async () => {
  await conTemporal(async (dir) => {
    const r = await leer(dir, VERSION, estado008(HEX, '28-12 07:44'));
    assert.deepEqual({ ...r }, { version: VERSION, desplegadoMs: DESPLIEGUE });
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, ARCHIVO_VERSION_008), 'utf8')), { formato: FORMATO_VERSION_008, version: VERSION, desde_ms: DESPLIEGUE });
  });
});

test('hex que no es prefijo, sin hora o con hora futura: queda null como hoy', async () => {
  const casos = [estado008('abcdef12', '28-12 07:44'), estado008(HEX, '28-12'), estado008(HEX, '28-12 23:59'), estado008(HEX, '29-12 07:44'), `sin hex ${FRASE_INTERNA} 28-12 07:44`];
  for (const estado of casos) {
    await conTemporal(async (dir) => {
      const r = await leer(dir, VERSION, estado);
      assert.deepEqual({ ...r }, { version: VERSION, desplegadoMs: null }, estado);
    });
  }
});

test('archivo previo con la MISMA version y desde_ms null: toma la hora del TABLERO; con hora ya guardada no se pisa', async () => {
  await conTemporal(async (dir) => {
    await leer(dir, VERSION, `sin dato ${FRASE_INTERNA}`);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, ARCHIVO_VERSION_008), 'utf8')).desde_ms, null);
    const r = await leer(dir, VERSION, estado008(HEX, '28-12 07:44'), AHORA + 3 * MINUTO_MS);
    assert.equal(r.desplegadoMs, DESPLIEGUE);
    const otra = await leer(dir, VERSION, estado008(HEX, '28-12 08:01'), AHORA + 5 * MINUTO_MS);
    assert.equal(otra.desplegadoMs, DESPLIEGUE, 'la hora guardada manda');
  });
});

test('archivo previo con OTRA version (cambio real): manda la hora de la corrida, no la del TABLERO', async () => {
  await conTemporal(async (dir) => {
    fs.writeFileSync(path.join(dir, ARCHIVO_VERSION_008), `${JSON.stringify({ formato: FORMATO_VERSION_008, version: OTRA, desde_ms: null })}\n`, { mode: 0o600 });
    const r = await leer(dir, VERSION, estado008(HEX, '28-12 07:44'));
    assert.equal(r.desplegadoMs, AHORA);
  });
});

test('de punta a punta: con TABLERO + version + derivarMonitor la etapa de [008] es DESPLIEGUE con hace_min coherente, y el dato interno no llega al monitor', async () => {
  await conTemporal(async (dir) => {
    const estado = estado008(HEX, '28-12 07:44');
    const leidos = congelar({ bandeja: [], historial: [], commits: { commits: [] }, despliegues: [], sesiones: { registros: [], mensajes: [], actividad: {} } });
    const version = crearVersion008({ dir, salud: saludCon(VERSION) });
    let entregado = null;
    const r = await compuertaMonitor({
      leidos, ahoraMs: AHORA,
      deps: {
        entregarMonitor: async (b) => { entregado = b.toString('utf8'); return { ok: true }; },
        validarMonitor, derivarMonitor,
        leerTablero: async () => ({ ok: true, valor: filas(estado) }),
        leerVersion008: (ms, confirmacion) => version.leer(ms, confirmacion),
      },
    });
    assert.equal(r.ok, true);
    const m = JSON.parse(entregado);
    const f008 = m.proyectos.find((p) => p.id === '008');
    assert.deepEqual(f008.etapa, { valor: 'DESPLIEGUE', origen: 'dato', hace_min: (AHORA - DESPLIEGUE) / MINUTO_MS });
    assert.equal(f008.version, VERSION);
    // El hex corto es prefijo de la version PUBLICA de 12 hex: solo puede aparecer dentro de ella (misma cuenta que la version).
    assert.equal(entregado.split(HEX).length, entregado.split(VERSION).length, 'el hex del TABLERO no aparece fuera de la version');
    for (const interno of [FRASE_INTERNA, 'produccion', 'producción', 'desdeMs', 'hex']) assert.equal(entregado.includes(interno), false, interno);
    assert.equal(fs.readFileSync(path.join(dir, ARCHIVO_VERSION_008), 'utf8').includes(FRASE_INTERNA), false);
  });
});

// ---- la hora de produccion se ata al hex (decision de Fabrica tras la revision delta 2) ----
const desde = (estado) => confirmacionDe(estado)?.desdeMs ?? null;
const HORA_PRUEBA_1 = instanteBogota({ anio: 2026, mes: 12, dia: 27, hora: 10, minuto: 30 });

test('la hora es la primera dd-mm hh:mm DESPUES de «en produccion <hex>»; si no hay, la que lo precede', () => {
  assert.equal(desde(`bloqueo 20-12 09:00 aviso. en producción \`${HEX}\` 27-12 10:30`), HORA_PRUEBA_1, 'la de despues del hex, no la de 20-12');
  assert.equal(desde(`**Prioridad** · 28-12 07:44: en producción \`${HEX}\` y detalle`), DESPLIEGUE, 'la que va antes y pegada al hex');
});

test('la hora que precede y esta pegada al hex manda sobre una fecha con hora que aparece mas tarde en la celda', () => {
  assert.equal(desde(`**Prioridad** · 28-12 07:44: en producción \`${HEX}\`; antes 27-12 18:00 otra cosa`), DESPLIEGUE);
});

test('una hora que precede al hex pero en otro segmento (« · ») no se toma', () => {
  assert.equal(desde(`28-12 07:44 aviso suelto · en producción \`${HEX}\` sin hora propia`), null);
});

test('solo la fila [008] de area IDC lleva `produccion`: una fila CGR con el mismo texto no la lleva', () => {
  const t = ['# TABLERO ficticio', '', CABECERA, `| CGR | [008] Inversiones de ejemplo | ${estado008(HEX, '28-12 07:44')} | Hito | 10-12 | — | x |`].join('\n');
  const f = parsearTablero(t, { ahoraMs: AHORA }).find((x) => x.codigo === '[008]');
  assert.equal(f?.produccion, undefined);
});
