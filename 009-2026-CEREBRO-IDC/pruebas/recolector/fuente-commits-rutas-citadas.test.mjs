// Rutas que git CITA entre comillas (tabulador, comilla, barra invertida, CR o salto de linea en el nombre del archivo): `core.quotepath=false` solo evita citar los bytes altos.
// Si la PRIMERA ruta de un commit venia citada, la carpeta salia con una comilla inicial (`"010-2026-VIGIA-SOCIAL`) y el commit dejaba de contar para el proyecto (eventos y etapa).
// El lector entrega la carpeta real, y una carpeta que de verdad empieza con comilla (o termina con ella) NO se confunde con la de un proyecto. Repos git temporales con datos inventados.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { crearLectorGit } from '../../recolector/fuente-commits.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { derivarMonitor } from '../../recolector/monitor.mjs';
import { CARPETA_PROYECTO_MONITOR, HORA_MS, MINUTO_MS, SEGUNDO_MS } from '../../recolector/constantes.mjs';
import { congelar } from '../../recolector/resultado.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { crearRepo, confirmar, entorno } from './apoyo/repo-git.mjs';

const AHORA = 1_800_004_127 * SEGUNDO_MS;
const VENTANA = 24 * HORA_MS;
const HACE = 2 * HORA_MS + 13 * MINUTO_MS;
const C002 = '002-2026-PROTECCION-INFANTIL';
const C009 = '009-2026-CEREBRO-IDC';
const C010 = '010-2026-VIGIA-SOCIAL';
const PUNTA = '9c2e4a6b8d0f1357a9c2e4a6b8d0f1357a9c2e4a';
const git = crearGit({ entorno: entorno(AHORA) });
const NOMBRES_CITADOS = [['tabulador', 'f\tt.txt'], ['comilla', 'e"q.txt'], ['barra invertida', 'g\\h.txt'], ['CR', 'i\rj.txt'], ['salto de linea', 'c\nd.txt'], ['mezcla', 'm\t"\\\r\nn.txt'], ['comilla inicial', '"entre-comillas".txt']];

async function conRepos(fn) {
  return conTemporal(async (d) => {
    const rutas = {};
    for (const nombre of ['codigo', 'gestion', 'odin']) {
      rutas[nombre] = crearRepo(path.join(d, nombre));
      confirmar(rutas[nombre], { archivos: { 'base.txt': 'b' }, mensaje: 'base', ms: AHORA - 100 * HORA_MS });
    }
    const repos = Object.fromEntries(Object.entries(rutas).map(([n, ruta]) => [n, { ruta, ref: 'main' }]));
    return fn({ rutas, lector: crearLectorGit({ git, repos }) });
  });
}
const leerCodigo = async (lector) => (await lector({ desdeMs: AHORA - VENTANA, hastaMs: AHORA })).valor.filter((c) => c.repo === 'codigo');
const leidos = (commits) => congelar({ bandeja: [], historial: [], commits: { commits, puntas: { codigo: PUNTA } }, despliegues: [], sesiones: { registros: [], mensajes: [], actividad: {} } });
const derivar = (commits, extra = {}) => derivarMonitor({ leidos: leidos(commits), tablero: [], ahoraMs: AHORA, ...extra });

for (const [nombre, archivo] of NOMBRES_CITADOS) {
  test(`primer archivo con ${nombre} en el nombre: la carpeta es la real (010, 009 y 002) y el commit cuenta como evento COMMIT del proyecto`, async () => {
    await conRepos(async ({ rutas, lector }) => {
      let min = HACE;
      for (const carpeta of [C010, C009, C002]) {
        confirmar(rutas.codigo, { archivos: { [`${carpeta}/${archivo}`]: 'x' }, mensaje: `cambio inventado ${carpeta}`, ms: AHORA - min });
        min -= MINUTO_MS;
      }
      const commits = await leerCodigo(lector);
      assert.deepEqual(commits.map((c) => c.carpeta).sort(), [C002, C009, C010].sort());
      const { monitor } = derivar(commits);
      assert.deepEqual(monitor.eventos.map((e) => [e.tipo, e.proyecto]).sort(), [['COMMIT', '002'], ['COMMIT', '009'], ['COMMIT', '010']]);
    });
  });
}

test('con el primer archivo de nombre citado, la etapa de [010] es INTEGRA y la de [009] tambien (con despliegue activo anterior)', async () => {
  await conRepos(async ({ rutas, lector }) => {
    confirmar(rutas.codigo, { archivos: { [`${C010}/a\tb.txt`]: 'x' }, mensaje: 'uno', ms: AHORA - HACE });
    confirmar(rutas.codigo, { archivos: { [`${C009}/c"d.txt`]: 'x' }, mensaje: 'dos', ms: AHORA - HACE + MINUTO_MS });
    const commits = await leerCodigo(lector);
    const { monitor } = derivar(commits, { despliegueActivo: { ms: AHORA - 5 * HORA_MS } });
    const etapa = (id) => monitor.proyectos.find((p) => p.id === id).etapa.valor;
    assert.deepEqual([etapa('010'), etapa('009')], ['INTEGRA', 'INTEGRA']);
  });
});

test('un commit con dos carpetas las lleva las dos (carpeta es la primera en el orden de los proyectos) aunque su archivo venga citado', async () => {
  await conRepos(async ({ rutas, lector }) => {
    confirmar(rutas.codigo, { archivos: { [`${C009}/a\tb.txt`]: 'x', [`${C010}/z.txt`]: 'x' }, mensaje: 'dos carpetas', ms: AHORA - HACE });
    assert.deepEqual((await leerCodigo(lector)).map((c) => [c.carpeta, c.carpetas]), [[C009, [C009, C010]]]);
  });
});

test('un byte alto en el nombre (git no lo cita) sigue dando la carpeta real; y una ruta normal no cambia', async () => {
  await conRepos(async ({ rutas, lector }) => {
    confirmar(rutas.codigo, { archivos: { [`${C010}/ñandú-é.txt`]: 'x' }, mensaje: 'alto', ms: AHORA - HACE });
    confirmar(rutas.codigo, { archivos: { [`${C009}/normal.txt`]: 'x' }, mensaje: 'normal', ms: AHORA - HACE + MINUTO_MS });
    assert.deepEqual((await leerCodigo(lector)).map((c) => c.carpeta).sort(), [C009, C010].sort());
  });
});

test('una carpeta que EMPIEZA o TERMINA con comilla (o con la del proyecto dentro de la cita) no se confunde con la de un proyecto: ni carpeta de proyecto ni evento', async () => {
  await conRepos(async ({ rutas, lector }) => {
    const falsas = [`"${C010}`, `${C010}"`, `\\"${C010}`, `"${C009}"`, `${C010}\t`, `\n${C009}`];
    let min = HACE;
    for (const carpeta of falsas) {
      confirmar(rutas.codigo, { archivos: { [`${carpeta}/a.txt`]: 'x' }, mensaje: 'falsa', ms: AHORA - min });
      min -= MINUTO_MS;
    }
    const commits = await leerCodigo(lector);
    assert.equal(commits.length, falsas.length);
    for (const c of commits) assert.equal(Object.hasOwn(CARPETA_PROYECTO_MONITOR, c.carpeta), false, JSON.stringify(c.carpeta));
    assert.deepEqual(derivar(commits).monitor.eventos, []);
  });
});
