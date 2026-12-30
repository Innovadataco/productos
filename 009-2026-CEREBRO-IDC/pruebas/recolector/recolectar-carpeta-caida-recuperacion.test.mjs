// Orden 30-12-D · F5 (integracion de RECUPERACION): una consulta de carpeta que falla omite el repo de codigo en esa lectura, y la lectura sana siguiente lo recupera UNA sola vez.
// Corridas consecutivas de `recolectar` (N con la falla, N+1 y N+2 sanas) sobre el MISMO estado en disco, con repos git temporales inventados y el git real, salvo la falla inyectada.
// Un commit nuevo toca [008] y [009] con un asunto con una MARCA unica (sin palabras reservadas), otro toca solo [002] y otro solo [010].
// Se exige: en N, ok, UN aviso fijo, la punta vieja intacta y ni la marca ni los commits omitidos en ningun archivo; en N+1, la punta avanza, cada commit sale UNA vez por proyecto
// (el de [009] y el de [008] sin texto) y la marca no esta en NINGUN archivo de entrega, de estado ni de historial; en N+2 nada se repite (idempotencia).
// Caso 1: solo falla la consulta de la carpeta de [008]. Caso 2: ademas esta activa la red A (la primera llamada de cabeceras con asunto de `codigo` falla: los commits salen sin asunto).
// Datos inventados, sin plutil ni rutas del Mac, sin reloj ni azar: el instante de cada corrida es un parametro.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { recolectar, dependenciasReales } from '../../recolector/recolectar.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { AVISO_COMMITS_EN_PARTE } from '../../recolector/fuente-commits.mjs';
import { CARPETA_PROYECTO_MONITOR, MINUTO_MS } from '../../recolector/constantes.mjs';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { validarMonitor } from '../../sitio/esquema/validar-monitor.mjs';
import { conTemporal } from './apoyo/temporal.mjs';
import { confirmar, entorno, fijarRefRemoto, revParse } from './apoyo/repo-git.mjs';
import { montarEscenario, AHORA } from './apoyo/escenario.mjs';
import './apoyo/sin-rss.mjs';

const [C002, , , C008, C009, C010] = Object.keys(CARPETA_PROYECTO_MONITOR);
const AVISO = 'aviso: commits leidos en parte';
const MARCA = 'brisa-ambarina-quimera';
const FRAGMENTO_MARCA = 'ambarina';
const ASUNTO_008_009 = `ajuste de tablas ${MARCA}`;
const ASUNTO_002 = 'cambio normal inventado de pi';
const ASUNTO_010 = 'cambio normal inventado de vigia';
const ASUNTO_PREVIO = 'cambio previo inventado de cerebro';

// Instantes de las corridas y de los commits, en minutos respecto de AHORA (10:00 en Bogota: todo cae en el mismo dia).
const CORRIDA = { cero: -153, n: 0, nMas1: 7, nMas2: 13 };
const HACE = { previo: 211, de008y009: 71, de002: 53, de010: 41 };
const hace = (min) => AHORA - min * MINUTO_MS;
const instante = (min) => AHORA + min * MINUTO_MS;
const minutosAtras = (ahoraMs, ms) => Math.floor((ahoraMs - ms) / MINUTO_MS);

const git = crearGit({ entorno: entorno(AHORA) });
const llevaAsunto = (args) => args.some((a) => a.includes('%<('));
const esDeCarpeta = (args, carpeta) => args.at(-1) === carpeta && args.at(-2) === '--';
const esDeCodigo = (repo) => path.basename(repo) === 'codigo';
const respuestaFallida = { ok: false, codigo: 'SALIDA' };

/** El git real con la consulta de pertenencia de [008] caida; cuenta cuantas veces se le pidio. */
function gitCarpetaCaida() {
  const traza = { carpetaPedida: 0 };
  return { traza, git: async (repo, args) => {
    if (esDeCodigo(repo) && esDeCarpeta(args, C008)) { traza.carpetaPedida += 1; return respuestaFallida; }
    return git(repo, args);
  } };
}

/** El git real con la red A activa (la PRIMERA llamada de cabeceras con asunto de `codigo` falla) y, ademas, la consulta de la carpeta de [008] caida. */
function gitRedAYCarpetaCaida() {
  const traza = { carpetaPedida: 0, cabecerasFallidas: 0, cabecerasSinAsunto: 0 };
  let primeraCaida = false;
  return { traza, git: async (repo, args) => {
    if (esDeCodigo(repo) && llevaAsunto(args) && !primeraCaida) { primeraCaida = true; traza.cabecerasFallidas += 1; return respuestaFallida; }
    if (esDeCodigo(repo) && esDeCarpeta(args, C008)) { traza.carpetaPedida += 1; return respuestaFallida; }
    if (esDeCodigo(repo) && args[0] === 'log' && args.some((a) => a.startsWith('--format=') && a.includes('%ct') && !a.includes('%<(') && !a.includes('%s'))) traza.cabecerasSinAsunto += 1;
    return git(repo, args);
  } };
}

/** Un repo `codigo` con un commit previo de 009, y el estado vacio en disco. */
function escenarioBase(d) {
  return montarEscenario(d, {
    ahoraMs: AHORA,
    commitsCodigo: [{ archivos: { [`${C009}/previo.txt`]: 'p' }, ms: hace(HACE.previo), mensaje: ASUNTO_PREVIO }],
  });
}

/** Los tres commits nuevos de `codigo` (008+009, solo 002, solo 010) y `origin/main` movido a la punta, como hace el fetch. */
function agregarNuevos(esc) {
  const repo = esc.rutas.codigo;
  confirmar(repo, { archivos: { [`${C008}/t.txt`]: 'a', [`${C009}/t.txt`]: 'a' }, mensaje: ASUNTO_008_009, ms: hace(HACE.de008y009) });
  confirmar(repo, { archivos: { [`${C002}/n.txt`]: 'n' }, mensaje: ASUNTO_002, ms: hace(HACE.de002) });
  confirmar(repo, { archivos: { [`${C010}/n.txt`]: 'n' }, mensaje: ASUNTO_010, ms: hace(HACE.de010) });
  fijarRefRemoto(repo, 'origin/main', revParse(repo, 'main'));
}

/** Todos los archivos regulares bajo `dir`, en bytes (el estado, el historial y la entrega se leen enteros). */
function archivosBajo(dir) {
  const salida = [];
  for (const nombre of fs.readdirSync(dir).sort()) {
    const ruta = path.join(dir, nombre);
    if (fs.lstatSync(ruta).isDirectory()) salida.push(...archivosBajo(ruta));
    else salida.push({ ruta, bytes: fs.readFileSync(ruta) });
  }
  return salida;
}

/** Los archivos de entrega y de estado (con el historial) que deja una corrida. */
const archivosDeSalida = (esc) => [...archivosBajo(esc.rutas.entrega), ...archivosBajo(esc.rutas.estado)];
const llevaEn = (esc, texto, incluir) => archivosDeSalida(esc).filter((a) => incluir(a.ruta) && a.bytes.includes(texto)).map((a) => path.relative(path.dirname(esc.rutas.estado), a.ruta));
const lleva = (esc, texto) => llevaEn(esc, texto, () => true);
/** Todos los archivos MENOS `estado/estado.json` (ver el hallazgo abierto en `recuperacion`). */
const llevaSalvoEstadoJson = (esc, texto) => llevaEn(esc, texto, (ruta) => ruta !== path.join(esc.rutas.estado, 'estado.json'));
const leerJson = (esc, ...partes) => JSON.parse(fs.readFileSync(path.join(...partes), 'utf8'));
const eventosDeHistorial = (esc) => {
  const carpeta = path.join(esc.rutas.estado, 'historial');
  return fs.existsSync(carpeta) ? fs.readdirSync(carpeta).sort().flatMap((n) => leerJson(esc, carpeta, n).eventos) : [];
};

/** Una corrida completa de `recolectar` en el instante dado, con deps nuevas (como un arranque) pero sobre el mismo disco. */
async function correr(esc, { minutos, gitUsado = git }) {
  const ahoraMs = instante(minutos);
  const lineas = [];
  const base = dependenciasReales({ config: esc.config, validarFoto, git: gitUsado, registrar: (l) => lineas.push(l) });
  const deps = {
    ...base,
    leerDespliegues: async () => ({ ok: true, valor: [] }),
    leerDespliegueActivo: async () => ({ ok: true, valor: { ms: ahoraMs - 90 * MINUTO_MS, producto: 'cerebro', sha12: '3c9e7a1d5b42' } }),
  };
  const resultado = await recolectar({ config: esc.config, ahoraMs, deps });
  const textoFoto = fs.readFileSync(path.join(esc.rutas.entrega, 'foto.json'), 'utf8');
  const textoMonitor = fs.readFileSync(path.join(esc.rutas.entrega, 'monitor.json'), 'utf8');
  return {
    ahoraMs, lineas, resultado, textoFoto, textoMonitor,
    monitor: JSON.parse(textoMonitor),
    estado: leerJson(esc, esc.rutas.estado, 'estado.json'),
    historial: eventosDeHistorial(esc),
  };
}

const avisosDe = (c) => c.lineas.filter((l) => l.startsWith('aviso: commits'));
const comitsDe = (c, proyecto) => c.monitor.eventos.filter((e) => e.tipo === 'COMMIT' && e.proyecto === proyecto);
const cuentaPorProyecto = (c) => Object.fromEntries(['002', '008', '009', '010'].map((p) => [p, comitsDe(c, p).length]));
const haceDe = (c, proyecto) => comitsDe(c, proyecto).map((e) => e.hace_min).sort((a, b) => a - b);
const commitsDeHistorial = (c, proyecto) => c.historial.filter((e) => e.tipo === 'COMMIT' && e.proyecto === proyecto);

function verificarValida(c, etiqueta) {
  assert.equal(c.resultado.ok, true, `${etiqueta}: ${JSON.stringify(c.resultado)}`);
  assert.equal(validarFoto(c.textoFoto).ok, true, `${etiqueta}: foto valida`);
  assert.equal(validarMonitor(c.textoMonitor).ok, true, `${etiqueta}: monitor valido`);
}

/**
 * HALLAZGO ABIERTO (no es de la recuperacion: pasa con git sano y sin ninguna falla). `estado.json` (carpeta de estado, modo 700, no se sirve) guarda el `texto` de los
 * eventos COMMIT de la foto (`derivar.mjs`, `eventosCommit`: el estado conserva «solo lo que ya llevaba la foto de eventos» antes de que `foto.mjs` lo ponga en `null`), y el evento
 * de un commit de [008] y [009] se agrupa por su PRIMERA carpeta (008, producto `inversiones`) con el asunto en claro. Esta funcion fija el hecho tal cual es: la marca solo esta en
 * `estado.json`, solo en el `texto` de UN evento de producto `inversiones` y en ningun evento de 009. Si Fabrica decide que ese asunto no se guarda, esta funcion se cambia por
 * `assert.deepEqual(lleva(esc, MARCA), [])` y la prueba exige la ausencia total.
 */
function verificarHallazgoEstadoJson(c) {
  const conMarca = c.estado.eventos.filter((e) => JSON.stringify(e).includes(MARCA));
  assert.equal(conMarca.length, 1, 'la marca esta en UN solo evento del estado');
  assert.equal(conMarca[0].producto, 'inversiones');
  assert.equal(conMarca[0].texto, ASUNTO_008_009);
  assert.equal(c.estado.eventos.filter((e) => e.producto === 'cerebro').some((e) => String(e.texto).includes(MARCA)), false, 'ningun evento de 009 lleva la marca');
}

/**
 * La recuperacion de punta a punta: corrida 0 sana (deja la punta), N con la falla (`gitFallado`), N+1 y N+2 sanas.
 * `verificarFalla` revisa que la falla inyectada de verdad se ejercio.
 */
async function recuperacion(d, { gitFallado, verificarFalla }) {
  const esc = await escenarioBase(d);

  // Corrida 0 (sana): fija la punta vieja y el evento del commit previo.
  const cero = await correr(esc, { minutos: CORRIDA.cero });
  verificarValida(cero, 'corrida 0');
  const puntaVieja = revParse(esc.rutas.codigo, 'origin/main');
  assert.equal(cero.estado.puntas.codigo, puntaVieja);
  assert.deepEqual(avisosDe(cero), []);
  assert.deepEqual(cuentaPorProyecto(cero), { '002': 0, '008': 0, '009': 1, '010': 0 });

  agregarNuevos(esc);
  const puntaNueva = revParse(esc.rutas.codigo, 'origin/main');
  assert.notEqual(puntaNueva, puntaVieja);

  // Corrida N: la consulta de la carpeta de [008] cae.
  const { git: gitDeN, traza } = gitFallado();
  const n = await correr(esc, { minutos: CORRIDA.n, gitUsado: gitDeN });
  verificarValida(n, 'corrida N');
  verificarFalla(traza);
  assert.deepEqual(avisosDe(n), [AVISO_COMMITS_EN_PARTE], 'N: UN solo aviso fijo');
  assert.equal(AVISO_COMMITS_EN_PARTE, AVISO);
  assert.deepEqual(n.lineas, [AVISO], 'N: el log no trae nada mas que la linea fija');
  assert.equal(n.estado.puntas.codigo, puntaVieja, 'N: la punta vieja de codigo se conserva');
  assert.equal(n.estado.puntas.gestion, cero.estado.puntas.gestion);
  assert.equal(n.estado.puntas.odin, cero.estado.puntas.odin);
  // El monitor se deriva de los commits LEIDOS en esa lectura: con el repo omitido no sale ningun COMMIT de codigo (tampoco el previo); el estado conserva los eventos de la foto.
  assert.deepEqual(cuentaPorProyecto(n), { '002': 0, '008': 0, '009': 0, '010': 0 }, 'N: ningun evento COMMIT de codigo en el monitor');
  assert.deepEqual(n.estado.eventos, cero.estado.eventos, 'N: el estado no gana eventos de commits');
  for (const marca of [MARCA, FRAGMENTO_MARCA, ASUNTO_002, ASUNTO_010]) assert.deepEqual(lleva(esc, marca), [], `N: "${marca}" no esta en ningun archivo`);

  // Corrida N+1 (git sano): lo omitido se recupera, una vez cada commit.
  const n1 = await correr(esc, { minutos: CORRIDA.nMas1 });
  verificarValida(n1, 'corrida N+1');
  assert.deepEqual(n1.lineas, [], 'N+1: sin avisos');
  assert.equal(n1.estado.puntas.codigo, puntaNueva, 'N+1: la punta avanza');
  assert.deepEqual(cuentaPorProyecto(n1), { '002': 1, '008': 1, '009': 2, '010': 1 }, 'N+1: un evento por proyecto y commit (009: el previo y el de 008+009)');
  const ms = (min) => minutosAtras(n1.ahoraMs, hace(min));
  assert.deepEqual(haceDe(n1, '009'), [ms(HACE.de008y009), ms(HACE.previo)].sort((a, b) => a - b));
  assert.deepEqual(haceDe(n1, '008'), [ms(HACE.de008y009)]);
  assert.deepEqual(haceDe(n1, '002'), [ms(HACE.de002)]);
  assert.deepEqual(haceDe(n1, '010'), [ms(HACE.de010)]);
  for (const e of [...comitsDe(n1, '008'), ...comitsDe(n1, '009'), ...comitsDe(n1, '010'), ...comitsDe(n1, '002')]) assert.equal(e.titulo, null, 'ningun evento COMMIT lleva titulo');
  for (const marca of [MARCA, FRAGMENTO_MARCA]) assert.deepEqual(llevaSalvoEstadoJson(esc, marca), [], `N+1: "${marca}" no esta en la entrega, el historial ni los demas archivos del estado`);
  verificarHallazgoEstadoJson(n1);
  assert.equal(commitsDeHistorial(n1, '008').length, 0, 'N+1: [008] no entra al historial');
  assert.equal(commitsDeHistorial(n1, '009').filter((e) => e.ms === hace(HACE.de008y009)).length, 1, 'N+1: el commit de 008+009 entra al historial UNA vez, como evento de 009');
  assert.equal(commitsDeHistorial(n1, '009').find((e) => e.ms === hace(HACE.de008y009)).titulo, null, 'N+1: ... sin titulo');
  assert.equal(commitsDeHistorial(n1, '002').filter((e) => e.ms === hace(HACE.de002)).length, 1);
  assert.equal(commitsDeHistorial(n1, '010').filter((e) => e.ms === hace(HACE.de010)).length, 1);

  // Corrida N+2 (git sano otra vez): idempotente.
  const n2 = await correr(esc, { minutos: CORRIDA.nMas2 });
  verificarValida(n2, 'corrida N+2');
  assert.deepEqual(n2.lineas, [], 'N+2: sin avisos');
  assert.equal(n2.estado.puntas.codigo, puntaNueva);
  assert.deepEqual(cuentaPorProyecto(n2), cuentaPorProyecto(n1), 'N+2: no se repiten los eventos');
  assert.deepEqual(n2.estado.eventos, n1.estado.eventos, 'N+2: el estado no cambia');
  assert.deepEqual(n2.historial, n1.historial, 'N+2: el historial no cambia (sin duplicados)');
  assert.deepEqual(n2.historial.map((e) => JSON.stringify(e)), [...new Set(n2.historial.map((e) => JSON.stringify(e)))], 'N+2: ningun evento repetido en el historial');
  for (const marca of [MARCA, FRAGMENTO_MARCA]) assert.deepEqual(llevaSalvoEstadoJson(esc, marca), [], `N+2: "${marca}" no esta en la entrega, el historial ni los demas archivos del estado`);
  verificarHallazgoEstadoJson(n2);
}

test('(F5-1) cae SOLO la consulta de la carpeta de [008] en la lectura N: el repo se omite con UN aviso y la punta vieja; la lectura sana siguiente trae cada commit omitido UNA vez, sin la marca, y la tercera no repite nada', async () => {
  await conTemporal((d) => recuperacion(d, {
    gitFallado: gitCarpetaCaida,
    verificarFalla: (traza) => assert.ok(traza.carpetaPedida > 0, 'la consulta de la carpeta de 008 se hizo y fallo'),
  }));
});

test('(F5-2) con la red A activa (la primera llamada de cabeceras con asunto falla: commits sin asunto) y ademas cae la consulta de [008]: el repo se omite igual, y la lectura sana siguiente recupera una sola vez, sin la marca', async () => {
  await conTemporal((d) => recuperacion(d, {
    gitFallado: gitRedAYCarpetaCaida,
    verificarFalla: (traza) => {
      assert.equal(traza.cabecerasFallidas, 1, 'la primera llamada de cabeceras con asunto de codigo fallo');
      assert.ok(traza.cabecerasSinAsunto > 0, 'la red A repitio las cabeceras SIN asunto');
      assert.ok(traza.carpetaPedida > 0, 'la consulta de la carpeta de 008 se hizo y fallo');
    },
  }));
});
