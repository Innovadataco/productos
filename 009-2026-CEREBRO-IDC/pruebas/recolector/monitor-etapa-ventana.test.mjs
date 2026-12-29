// LIMITE CONOCIDO (revision de code, ALTO abierto y declarado; lo decide el Lider antes de desplegar): el recolector solo lee los commits de las
// ultimas 24 h (VENTANA_EVENTOS_MS) mas los nuevos desde la punta guardada. La etapa «INTEGRA» = commit en main posterior al ultimo despliegue solo ve
// esa ventana: un commit sin desplegar de mas de 24 h se ve como DESPLIEGUE. Esta prueba FIJA el limite tal como es hoy con el recolector real
// (git y entrega reales sobre fuentes inventadas, en una carpeta temporal); si se amplia la lectura de commits, esta prueba debe cambiar a proposito.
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

/** Corre el recolector real con un commit de [009] de la edad dada y un despliegue viejo; devuelve la etapa publicada de [009]. */
async function etapaDe009(minCommit) {
  let etapa = null;
  await conTemporal(async (d) => {
    const esc = await montarEscenario(d, {
      ahoraMs: AHORA, sesionesLog: [], transcripciones: [],
      commitsCodigo: [{ archivos: { '009-2026-CEREBRO-IDC/x.txt': 'x' }, ms: hace(minCommit), mensaje: 'cambio inventado' }],
    });
    const base = dependenciasReales({ config: esc.config, validarFoto, git, registrar: () => {} });
    const despliegue = { tipo: 'DESPLIEGUE', ms: hace(HACE_DESPLIEGUE), de: null, para: null, repo: 'cerebro', producto: 'cerebro', cantidad: null, texto: SHA12_INVENTADO, detalle: null };
    const deps = { ...base, leerDespliegues: async () => ({ ok: true, valor: [despliegue] }), leerVersion008: async () => null };
    const r = await recolectar({ config: esc.config, ahoraMs: AHORA, deps });
    assert.equal(r.ok, true);
    const monitor = JSON.parse(fs.readFileSync(path.join(esc.rutas.entrega, 'monitor.json'), 'utf8'));
    etapa = monitor.proyectos.find((p) => p.id === '009').etapa;
  });
  return etapa;
}

test('LIMITE CONOCIDO: un commit de unas 23 h sin desplegar da INTEGRA (con su antiguedad)', async () => {
  const etapa = await etapaDe009(HACE_DENTRO_DE_LA_VENTANA);
  assert.deepEqual(etapa, { valor: 'INTEGRA', origen: 'dato', hace_min: HACE_DENTRO_DE_LA_VENTANA });
});

test('LIMITE CONOCIDO: el mismo commit de unas 25 h sin desplegar se ve como DESPLIEGUE (esta fuera de la ventana de 24 h)', async () => {
  const etapa = await etapaDe009(HACE_FUERA_DE_LA_VENTANA);
  assert.deepEqual(etapa, { valor: 'DESPLIEGUE', origen: 'dato', hace_min: HACE_DESPLIEGUE });
});
