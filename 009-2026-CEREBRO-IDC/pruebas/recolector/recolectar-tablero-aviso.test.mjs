// Cableado del aviso del parser del TABLERO en la corrida: si un tope recorta el TABLERO, `recolectar` deja en el log UNA linea fija (`AVISO_TABLERO_TOPE`, sin textos del
// TABLERO); con un TABLERO normal, ninguna. Corrida real del recolector con repos git temporales y datos inventados; el log se captura por `registrar`.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { recolectar, dependenciasReales } from '../../recolector/recolectar.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { AVISO_TABLERO_TOPE } from '../../recolector/fuente-tablero.mjs';
import { TOPE_CELDA_CHARS, TOPE_COLUMNAS } from '../../recolector/tablero-topes.mjs';
import { MINUTO_MS, TOPE_BANDEJA_BYTES } from '../../recolector/constantes.mjs';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { entorno } from './apoyo/repo-git.mjs';
import { montarEscenario, AHORA } from './apoyo/escenario.mjs';
import './apoyo/sin-rss.mjs';

const git = crearGit({ entorno: entorno(AHORA) });
const AVISO_NO_DISPONIBLE = 'aviso: tablero no disponible';
const MARCA_HOSTIL = 'TEXTO-HOSTIL-INVENTADO-QUE-NO-DEBE-SALIR';
const CABECERA = '| Área | Iniciativa | Estado | Próximo hito | Fecha | Bloqueo | Ficha |\n| --- | --- | --- | --- | --- | --- | --- |\n';
const FILA_NORMAL = '| IDC | [009] Cerebro inventado | Arranque · fase B | PR 4 de la fase B | 05-ene | — | x |\n';
const EXCESO = 311;

/** Una corrida con el TABLERO dado; devuelve las lineas de log y el resultado. */
async function correr(d, tablero) {
  const esc = await montarEscenario(d, { ahoraMs: AHORA });
  const archivo = path.join(d, 'TABLERO.md');
  fs.writeFileSync(archivo, tablero);
  const config = { ...esc.config, tablero: archivo };
  const lineas = [];
  const deps = {
    ...dependenciasReales({ config, validarFoto, git, registrar: (l) => lineas.push(l) }),
    leerDespliegues: async () => ({ ok: true, valor: [] }),
    leerDespliegueActivo: async () => ({ ok: true, valor: { ms: AHORA - 90 * MINUTO_MS, producto: 'cerebro', sha12: '3c9e7a1d5b42' } }),
  };
  const r = await recolectar({ config, ahoraMs: AHORA, deps });
  assert.equal(r.ok, true, JSON.stringify(r));
  return lineas;
}
const cuantas = (lineas, linea) => lineas.filter((l) => l === linea).length;

test('un TABLERO normal no deja ninguna linea de tope en el log', async () => {
  await conTemporal(async (d) => {
    const lineas = await correr(d, `${CABECERA}${FILA_NORMAL}`);
    assert.equal(cuantas(lineas, AVISO_TABLERO_TOPE), 0);
    assert.equal(cuantas(lineas, AVISO_NO_DISPONIBLE), 0);
  });
});

test('una celda por encima del tope de celda deja EXACTAMENTE una linea fija en el log, sin textos del TABLERO', async () => {
  await conTemporal(async (d) => {
    const celda = `${MARCA_HOSTIL} ${'x'.repeat(TOPE_CELDA_CHARS + EXCESO)}`;
    const lineas = await correr(d, `${CABECERA}| IDC | [009] ${celda} | Arranque · fase B | PR 4 | 05-ene | — | x |\n`);
    assert.equal(cuantas(lineas, AVISO_TABLERO_TOPE), 1);
    assert.equal(lineas.some((l) => l.includes(MARCA_HOSTIL) || l.includes('xxxx')), false, 'ni un trozo del TABLERO en el log');
    assert.equal(cuantas(lineas, AVISO_NO_DISPONIBLE), 0);
  });
});

test('una fila con mas columnas que el tope deja la misma linea fija, una sola vez', async () => {
  await conTemporal(async (d) => {
    const celdas = Array.from({ length: TOPE_COLUMNAS + 7 }, (_, i) => ` c${i} `).join('|');
    const lineas = await correr(d, `${CABECERA}| IDC | [009] Cerebro inventado | Arranque · fase B | PR 4 | 05-ene | — | x |${celdas}|\n`);
    assert.equal(cuantas(lineas, AVISO_TABLERO_TOPE), 1);
  });
});

test('un TABLERO por encima del tope del archivo NO es un recorte: deja el aviso de siempre «no disponible» y nada del tope', async () => {
  await conTemporal(async (d) => {
    const lineas = await correr(d, `${CABECERA}${FILA_NORMAL}${'y'.repeat(TOPE_BANDEJA_BYTES + EXCESO)}\n`);
    assert.equal(cuantas(lineas, AVISO_NO_DISPONIBLE), 1);
    assert.equal(cuantas(lineas, AVISO_TABLERO_TOPE), 0);
  });
});
