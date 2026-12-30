// Etapa por ULTIMO commit en main, SIN ventana de 24 h (corrige el limite que esta prueba fijaba antes: un commit sin desplegar de mas de 24 h se veia como
// DESPLIEGUE). Con el recolector real (git y entrega reales sobre fuentes inventadas, en una carpeta temporal): el commit de 23 h y el de 25 h (posteriores al despliegue activo) dan INTEGRA
// con su antiguedad, y la lectura del ultimo commit alimenta SOLO la etapa (la foto, los eventos y `en_revision` salen igual que sin ella).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { recolectar, dependenciasReales } from '../../recolector/recolectar.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { MINUTO_MS } from '../../recolector/constantes.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { entorno } from './apoyo/repo-git.mjs';
import { montarEscenario, AHORA } from './apoyo/escenario.mjs';
import './apoyo/sin-rss.mjs';

const git = crearGit({ entorno: entorno(AHORA) });
const hace = (min) => AHORA - min * MINUTO_MS;
const HACE_DENTRO_DE_LA_VENTANA = 1373; // unas 23 h: dentro de las 24 h que se leen
const HACE_FUERA_DE_LA_VENTANA = 1507; // unas 25 h: fuera
const HACE_DESPLIEGUE = 4310; // unos 3 dias: mas viejo que los dos commits
const SHA12_INVENTADO = '7f3a9c1d52be';

/**
 * Corre el recolector real con un commit de [009] de la edad dada y un despliegue viejo; devuelve el monitor y la foto publicados.
 * `sinUltimoCommit` quita la lectura del ultimo commit: es el recolector de antes, con la ventana de 24 h.
 */
async function correr009(minCommit, { sinUltimoCommit = false } = {}) {
  let salida = null;
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d, {
      ahoraMs: AHORA, sesionesLog: [], transcripciones: [],
      commitsCodigo: [{ archivos: { '009-2026-CEREBRO-IDC/x.txt': 'x' }, ms: hace(minCommit), mensaje: 'cambio inventado' }],
    });
    const base = dependenciasReales({ config: esc.config, validarFoto, git, registrar: () => {} });
    const despliegue = { tipo: 'DESPLIEGUE', ms: hace(HACE_DESPLIEGUE), de: null, para: null, repo: 'cerebro', producto: 'cerebro', cantidad: null, texto: SHA12_INVENTADO, detalle: null };
    const deps = { ...base, leerDespliegues: async () => ({ ok: true, valor: [despliegue] }), leerDespliegueActivo: async () => ({ ok: true, valor: { ms: hace(HACE_DESPLIEGUE), producto: 'cerebro', sha12: SHA12_INVENTADO } }), leerVersion008: async () => null, ...(sinUltimoCommit ? { leerUltimosCommits: undefined } : {}) };
    const r = await recolectar({ config: esc.config, ahoraMs: AHORA, deps });
    assert.equal(r.ok, true);
    const leer = (nombre) => fs.readFileSync(path.join(esc.rutas.entrega, nombre), 'utf8');
    salida = { monitor: JSON.parse(leer('monitor.json')), foto: leer('foto.json') };
  });
  return salida;
}

const etapaDe009 = async (minCommit, opciones) => (await correr009(minCommit, opciones)).monitor.proyectos.find((p) => p.id === '009').etapa;
const sinEtapa = (m) => ({ ...m, generado: null, proyectos: m.proyectos.map(({ etapa: _etapa, ...resto }) => resto) });

test('un commit de unas 23 h sin desplegar da INTEGRA (con su antiguedad)', async () => {
  const etapa = await etapaDe009(HACE_DENTRO_DE_LA_VENTANA);
  assert.deepEqual(etapa, { valor: 'INTEGRA', origen: 'dato', hace_min: HACE_DENTRO_DE_LA_VENTANA });
});

test('el mismo commit de unas 25 h sin desplegar TAMBIEN da INTEGRA (el ultimo commit de main se lee sin ventana de 24 h)', async () => {
  const etapa = await etapaDe009(HACE_FUERA_DE_LA_VENTANA);
  assert.deepEqual(etapa, { valor: 'INTEGRA', origen: 'dato', hace_min: HACE_FUERA_DE_LA_VENTANA });
});

test('sin la lectura del ultimo commit el recolector queda como antes (25 h = DESPLIEGUE): la prueba de arriba la ejerce de verdad', async () => {
  const etapa = await etapaDe009(HACE_FUERA_DE_LA_VENTANA, { sinUltimoCommit: true });
  assert.deepEqual(etapa, { valor: 'DESPLIEGUE', origen: 'dato', hace_min: HACE_DESPLIEGUE });
});

test('el ultimo commit alimenta SOLO la etapa: la foto sale con los mismos bytes y el monitor igual salvo la etapa de 009', async () => {
  const con = await correr009(HACE_FUERA_DE_LA_VENTANA);
  const sin = await correr009(HACE_FUERA_DE_LA_VENTANA, { sinUltimoCommit: true });
  assert.equal(con.foto, sin.foto);
  assert.deepEqual(sinEtapa(con.monitor), sinEtapa(sin.monitor));
  assert.notDeepEqual(con.monitor.proyectos.find((p) => p.id === '009').etapa, sin.monitor.proyectos.find((p) => p.id === '009').etapa);
  assert.equal(con.monitor.eventos.some((e) => e.tipo === 'COMMIT'), false, 'el commit de 25 h no entra a los eventos de 24 h');
});
