// De punta a punta (recolectar con las dependencias REALES y fuentes inventadas en temporales): con `--tablero`, la `fecha` de cada fila de `monitor.json` sale del blame de
// la rama main de ODIN; sin blame (o sin repo) queda la fecha de la celda; la corrida nunca se cae; una sola llamada a blame por punta aunque corran varias corridas con las mismas deps.
// Datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { recolectar, dependenciasReales } from '../../recolector/recolectar.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';
import { AVISO_FECHA_BLAME } from '../../recolector/fecha-tablero.mjs';
import { MINUTO_MS, DIA_MS, HORA_MS } from '../../recolector/constantes.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { entorno } from './apoyo/repo-git.mjs';
import { validarFoto } from './apoyo/validar-simulado.mjs';
import { montarEscenario, AHORA } from './apoyo/escenario.mjs';
import './apoyo/sin-rss.mjs';

const CABECERA = '| Área | Iniciativa | Estado | Próximo hito | Fecha | Bloqueo | Ficha |\n| --- | --- | --- | --- | --- | --- | --- |\n';
const FILA_009 = '| IDC | [009] Cerebro inventado | Fase B en construcción por Fulano · 02-01 08:00 | PR 3 de la fase B | — | — | x |';
const FILA_010 = '| IDC | [010] Vigía Social | Arranque · fase A en construcción | PR 1 de la fase A | — | — | x |';
const FILA_INV = '| INV | Ahorro inventado | En curso · 03-01 08:00 | — | — | — | x |';
const FILA_CGR = '| CGR | Tema inventado | En curso | — | — | — | x |';
const TABLERO = `# TABLERO inventado\n\n${CABECERA}${[FILA_009, FILA_010, FILA_INV, FILA_CGR].join('\n')}\n`;
const HACE_9_DIAS = AHORA - 9 * DIA_MS - 3 * HORA_MS;
const HACE_2_DIAS = AHORA - 2 * DIA_MS;
const diaBogota = (ms) => new Date(ms - 5 * HORA_MS).toISOString().slice(0, 10);
const SIN_DESPLIEGUES = async () => ({ ok: true, valor: [] });
const SIN_ACTIVO = async () => ({ ok: true, valor: null });

async function correr(d, { tablero = true, escribir = null, odinSinTablero = false, veces = 1, entornoGit = entorno(AHORA) } = {}) {
  const esc = await montarEscenario(d, {
    ahoraMs: AHORA,
    commitsOdin: odinSinTablero ? [] : [
      { archivos: { 'TABLERO.md': TABLERO.replace('PR 3', 'PR 2') }, ms: HACE_9_DIAS, mensaje: 'tablero inicial inventado' },
      { archivos: { 'TABLERO.md': TABLERO }, ms: HACE_2_DIAS, mensaje: 'cambia 009' },
    ],
  });
  const archivo = path.join(esc.rutas.odin, 'TABLERO.md');
  if (odinSinTablero) fs.writeFileSync(archivo, TABLERO);
  if (escribir !== null) escribir(archivo);
  const config = tablero ? { ...esc.config, tablero: archivo } : esc.config;
  const real = crearGit({ entorno: entornoGit });
  const llamadas = [];
  const git = async (repo, args) => { llamadas.push(args[0]); return real(repo, args); };
  const avisos = [];
  const deps = { ...dependenciasReales({ config, validarFoto, git, registrar: (l) => avisos.push(l) }), leerDespliegues: async () => SIN_DESPLIEGUES(), leerDespliegueActivo: async () => SIN_ACTIVO() };
  const resultados = [];
  for (let i = 0; i < veces; i += 1) resultados.push(await recolectar({ config, ahoraMs: AHORA + i * MINUTO_MS, deps }));
  const texto = fs.readFileSync(path.join(esc.rutas.entrega, 'monitor.json'), 'utf8');
  const validado = validarMonitor(texto);
  assert.equal(validado.ok, true, validado.codigo);
  return { monitor: validado.monitor, texto, avisos, llamadas, resultados, esc };
}
const fila = (m, id) => m.proyectos.find((p) => p.id === id);

test('con --tablero: la fecha de cada fila es la del ultimo cambio REAL en main (no la de la celda) y los tres campos nuevos salen cerrados', async () => {
  await conTemporal(async (d) => {
    const x = await correr(d);
    assert.equal(x.resultados[0].ok, true);
    assert.equal(x.monitor.esquema, 'monitor-6');
    assert.equal(fila(x.monitor, '009').fecha, diaBogota(HACE_2_DIAS), '009 cambio en el segundo commit; su celda decia 02-01');
    assert.equal(fila(x.monitor, '010').fecha, diaBogota(HACE_9_DIAS), '010 no cambio desde el primero');
    assert.equal(x.monitor.proyectos.find((p) => p.area === 'CGR').fecha, diaBogota(HACE_9_DIAS));
    assert.equal(fila(x.monitor, '009').fase, 'Fase B en construcción');
    assert.equal(fila(x.monitor, '009').dueno, 'Fábrica Cerebro');
    assert.equal(fila(x.monitor, '009').siguiente, 'PR 3 de la fase B');
    assert.deepEqual([fila(x.monitor, '010').fase, fila(x.monitor, '010').dueno, fila(x.monitor, '010').siguiente], ['Arranque · fase A en construcción', 'Fábrica Vigía', 'PR 1 de la fase A']);
    assert.equal(x.texto.includes('Fulano'), false);
    assert.deepEqual(x.avisos.filter((l) => l.includes('blame') || l === AVISO_FECHA_BLAME), []);
  });
});

test('las filas INV siguen sin fecha (B-5) aunque el blame las conozca', async () => {
  await conTemporal(async (d) => {
    const x = await correr(d);
    const inv = x.monitor.proyectos.filter((p) => p.area === 'INV');
    assert.equal(inv.length, 1);
    assert.deepEqual([inv[0].fecha, inv[0].hito], [null, null]);
  });
});

test('varias corridas con las mismas dependencias (el residente): UN solo blame mientras la punta de ODIN no cambia', async () => {
  await conTemporal(async (d) => {
    const x = await correr(d, { veces: 4 });
    assert.ok(x.resultados.every((r) => r.ok));
    assert.equal(x.llamadas.filter((s) => s === 'blame').length, 1);
  });
});

test('sin --tablero no se llama a blame ni se lee el TABLERO', async () => {
  await conTemporal(async (d) => {
    const x = await correr(d, { tablero: false });
    assert.equal(x.llamadas.includes('blame'), false);
    assert.deepEqual(x.monitor.proyectos.map((p) => p.id), ['002', '006', '007', '008', '009', '010']);
  });
});

test('una linea editada en disco y sin commit toma la fecha de modificacion del archivo', async () => {
  await conTemporal(async (d) => {
    const modificado = Date.parse('2027-01-14T09:30:00Z');
    const x = await correr(d, {
      escribir: (archivo) => {
        fs.writeFileSync(archivo, TABLERO.replace('PR 3 de la fase B', 'PR 4 de la fase B'));
        fs.utimesSync(archivo, new Date(modificado), new Date(modificado));
      },
    });
    assert.equal(fila(x.monitor, '009').fecha, diaBogota(modificado), 'la linea nueva: mtime');
    assert.equal(fila(x.monitor, '009').siguiente, 'PR 4 de la fase B');
    assert.equal(fila(x.monitor, '010').fecha, diaBogota(HACE_9_DIAS), 'la intacta: main');
  });
});

test('si blame no puede (main sin TABLERO.md): la corrida no se cae, queda la fecha de la celda y el log trae una sola linea fija, sin rutas ni textos', async () => {
  await conTemporal(async (d) => {
    const x = await correr(d, { odinSinTablero: true });
    assert.equal(x.resultados[0].ok, true);
    assert.equal(fila(x.monitor, '009').fecha, '2027-01-02', 'la celda decia 02-01');
    assert.deepEqual(x.avisos.filter((l) => /blame|fecha/.test(l)), [AVISO_FECHA_BLAME]);
    assert.equal(x.avisos.join('\n').includes(d), false);
    assert.equal(x.avisos.join('\n').includes('TABLERO'), false);
    assert.equal(fila(x.monitor, '009').fase, 'Fase B en construcción', 'lo demas del TABLERO sigue');
  });
});
