// FORMA v0.28 §9c(a): el CEO IDC es una sesion de Claude Code (carpeta de ODIN, linea `ROL <sid> ceo_idc`)
// y sale como nodo con los mismos campos y mascaras que los demas roles. Todo inventado, en temporales.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { estadoInicial, leerArchivos, contenidoDe } from '../../recolector/sesiones-incremental.mjs';
import { leerRolesSesion, listarRecientes } from '../../recolector/fuente-sesiones.mjs';
import { estadosRoles } from '../../recolector/derivar.mjs';
import { armarFoto } from '../../recolector/foto.mjs';
import { MINUTO_MS, VENTANA_TRANSCRIPCION_MS } from '../../recolector/constantes.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { entradaFicticia, AHORA } from './apoyo/foto-ficticia.mjs';
import { asistente, texto, herramienta } from './apoyo/transcripcion.mjs';

const CARPETA_ODIN = '-carpeta-inventada-ODIN';
const CARPETA_CEREBRO = '-carpeta-inventada-cerebro-productos';
const HEX_UUID = `aaaaaaaa-bbbb-4ccc-8ddd-${'e'.repeat(12)}`;
const CON_DATOS = `Reviso ${HEX_UUID} en uds:/tmp/cc-socks/${'7'.repeat(3)}.sock y local_${'z'.repeat(8)}`;

/** Monta `proyectos/<carpeta>/<sesion>.jsonl` y `sesiones.log`; devuelve el nodo de cada rol tras la tuberia real. */
async function correr(d, { sesiones, log }) {
  const proyectos = path.join(d, 'proyectos');
  fs.mkdirSync(proyectos, { recursive: true });
  for (const s of sesiones) {
    fs.mkdirSync(path.join(proyectos, s.carpeta), { recursive: true });
    fs.writeFileSync(path.join(proyectos, s.carpeta, `${s.id}.jsonl`), `${s.lineas.join('\n')}\n`);
  }
  const archivoLog = path.join(d, 'sesiones.log');
  fs.writeFileSync(archivoLog, log.map(([id, rol]) => `2026-12-17 10:00:00 ROL ${id} ${rol}`).join('\n') + (log.length ? '\n' : ''));
  const archivos = await listarRecientes({ proyectos, ahoraMs: AHORA, ventanaMs: VENTANA_TRANSCRIPCION_MS });
  const r = await leerArchivos({ estado: estadoInicial(), archivos, ahoraMs: AHORA, registrar: () => {} });
  const roles = new Map((await leerRolesSesion({ archivo: archivoLog })).valor.map((x) => [x.id, x.rol]));
  const c = contenidoDe(r.estado, { roles, ahoraMs: AHORA });
  const estados = estadosRoles({ actividad: c.actividad, abiertos: [], ahoraMs: AHORA });
  const nodos = armarFoto(entradaFicticia({ roles: estados, acciones: c.acciones, deducidos: c.deducidos })).nodos;
  // `acciones`: lo que guarda la capa interna (con texto enmascarado); la foto ya no lo lleva (se sirve sin login)
  return Object.defineProperty({ ...nodos }, 'acciones', { value: c.acciones, enumerable: false });
}

const hace = (min) => AHORA - min * MINUTO_MS;
const ceoViva = (carpeta = CARPETA_ODIN) => ({
  id: 's-ceo', carpeta, lineas: [asistente('s-ceo', hace(1), [texto('Reviso'), herramienta('Read', { file_path: '/Users/inventado/cosa.txt' })])],
});

test('ceo-idc: sesion viva con ROL ceo_idc en la carpeta de ODIN da el nodo con estado y ultima accion', async () => {
  await conTemporal(async (d) => {
    const nodos = await correr(d, { sesiones: [ceoViva()], log: [['s-ceo', 'ceo_idc']] });
    assert.equal(nodos.ceo_idc.estado, 'TRABAJANDO');
    assert.equal(nodos.ceo_idc.rol_deducido, false);
    assert.equal(nodos.acciones.ceo_idc.texto.startsWith('Read'), true, 'la capa interna conserva la accion');
    assert.equal(nodos.ceo_idc.ultima_texto, null, 'la foto no lleva el texto');
    assert.notEqual(nodos.ceo_idc.ultima_hora, null);
  });
});

test('ceo-idc: la ultima accion no sale a la foto (ni uuid, ni socket, ni id de sesion, ni texto alguno)', async () => {
  await conTemporal(async (d) => {
    const s = { id: 's-ceo', carpeta: CARPETA_ODIN, lineas: [asistente('s-ceo', hace(1), [texto(CON_DATOS)])] };
    const nodos = await correr(d, { sesiones: [s], log: [['s-ceo', 'ceo_idc']] });
    const t = nodos.acciones.ceo_idc.texto;
    assert.ok(t.length > 0);
    assert.match(t, /aaaaaaaa|eeeeeeee|cc-socks|local_/, 'la capa interna guarda el texto crudo (estado privado); el enmascarado ya no es del armador');
    assert.equal(nodos.ceo_idc.ultima_texto, null);
    assert.doesNotMatch(JSON.stringify(nodos), /aaaaaaaa|eeeeeeee|cc-socks|local_/);
  });
});

test('ceo-idc: sin sesion viva el nodo queda SIN_DATO y sin accion (nada inferido)', async () => {
  await conTemporal(async (d) => {
    const nodos = await correr(d, { sesiones: [], log: [['s-ceo', 'ceo_idc']] });
    assert.deepEqual([nodos.ceo_idc.estado, nodos.ceo_idc.ultima_texto, nodos.ceo_idc.ultima_hora], ['SIN_DATO', null, null]);
  });
});

test('ceo-idc: con items abiertos suyos en la BANDEJA y sin sesion sigue SIN_DATO (la BANDEJA no infiere estado)', () => {
  const abierto = { de: 'ceo_idc', para: 'lider' };
  assert.equal(estadosRoles({ actividad: {}, abiertos: [abierto], ahoraMs: AHORA }).ceo_idc, 'SIN_DATO');
});

test('ceo-idc: la linea ROL firme gana sobre la carpeta (una carpeta de cerebro con ROL ceo_idc es el CEO IDC)', async () => {
  await conTemporal(async (d) => {
    const nodos = await correr(d, { sesiones: [ceoViva(CARPETA_CEREBRO)], log: [['s-ceo', 'ceo_idc']] });
    assert.equal(nodos.ceo_idc.estado, 'TRABAJANDO');
    assert.equal(nodos.desarrollo_cerebro.ultima_texto, null);
  });
});

test('ceo-idc: una sesion de otro rol en la carpeta de ODIN no se convierte en ceo_idc', async () => {
  await conTemporal(async (d) => {
    const s = { ...ceoViva(), id: 's-otro', lineas: [asistente('s-otro', hace(1), [texto('Hago algo')])] };
    const nodos = await correr(d, { sesiones: [s], log: [['s-otro', 'lider']] });
    assert.equal(nodos.lider.estado, 'TRABAJANDO');
    assert.deepEqual([nodos.ceo_idc.estado, nodos.ceo_idc.ultima_texto], ['SIN_DATO', null]);
  });
});

test('ceo-idc: una sesion en la carpeta de ODIN sin linea ROL no se deduce como ningun rol', async () => {
  await conTemporal(async (d) => {
    const nodos = await correr(d, { sesiones: [ceoViva()], log: [] });
    assert.equal(nodos.ceo_idc.estado, 'SIN_DATO');
    for (const rol of ['lider', 'desarrollo_pi', 'desarrollo_inv', 'desarrollo_cerebro']) assert.equal(nodos[rol].ultima_texto, null, rol);
  });
});

test('ceo-idc: el CEO IDC y el Lider conviven y no se pisan', async () => {
  await conTemporal(async (d) => {
    const lider = { id: 's-lid', carpeta: CARPETA_ODIN, lineas: [asistente('s-lid', hace(1), [texto('Texto del lider')])] };
    const ceo = { id: 's-ceo', carpeta: CARPETA_ODIN, lineas: [asistente('s-ceo', hace(1), [texto('Texto del CEO')])] };
    const nodos = await correr(d, { sesiones: [lider, ceo], log: [['s-lid', 'lider'], ['s-ceo', 'ceo_idc']] });
    assert.equal(nodos.acciones.lider.texto, 'Texto del lider');
    assert.equal(nodos.acciones.ceo_idc.texto, 'Texto del CEO');
    assert.deepEqual([nodos.lider.ultima_texto, nodos.ceo_idc.ultima_texto], [null, null]);
    assert.notEqual(nodos.lider.ultima_hora, null);
    assert.equal(nodos.ceo_idc.estado, 'TRABAJANDO');
  });
});

test('ceo-idc: una sesion con actividad vieja y sin items abiertos sigue la regla de los demas roles (ACTIVO, luego EN_PAUSA)', () => {
  const con = (min) => estadosRoles({ actividad: { ceo_idc: hace(min), lider: hace(min) }, abiertos: [], ahoraMs: AHORA });
  const pasada = con(10);
  assert.deepEqual([pasada.ceo_idc, pasada.lider], ['ACTIVO', 'ACTIVO']);
  const vieja = con(70);
  assert.deepEqual([vieja.ceo_idc, vieja.lider], ['EN_PAUSA', 'EN_PAUSA']);
});
