/**
 * Fuentes FICTICIAS para medir el recolector (D9: solo datos inventados, en una carpeta temporal fuera del repo).
 * `crearFuentes` arma: un ODIN git con BANDEJA y su historia de 24 h, dos repos git mas (codigo y gestion), `sesiones.log`,
 * N transcripciones jsonl inventadas (mtime reciente), la carpeta del vigia, la de ejecutables y un plist ficticio, y
 * devuelve las opciones de linea de comandos de `residente.mjs`/`principal.mjs`. `aplicarCambio` es el cambio unitario
 * (una linea a una transcripcion, un item en la BANDEJA, un commit; y `mensaje`, un SendMessage y la marca como ultima frase del agente, para el punta a punta) y el modo `cambios` es el «script de cambios»
 * idéntico para recolectar.sh y para el residente:
 *   node fuentes-ficticias.mjs cambios --raiz <carpeta> [--transcripcion-cada-s 2] [--bandeja-cada-s 300]
 *     [--commit-cada-s 600] [--duracion-s <n>]        (una tasa en 0 la apaga; sin duracion corre hasta SIGTERM)
 */
import fs from 'node:fs';
import path from 'node:path';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { OPCIONES } from '../../recolector/config.mjs';
import { ROLES, SEGUNDO_MS, MINUTO_MS, HORA_MS } from '../../recolector/constantes.mjs';
import { confirmar, fijarRefRemoto, revParse } from '../../pruebas/recolector/apoyo/repo-git.mjs';
import { contenidoDeTranscripcion, lineaDeTexto, lineaDeMensaje } from './lineas-ficticias.mjs';
import { crearRepoConHistoria } from './repos-ficticios.mjs';

const MIB = 1024 * 1024;
const MANIFIESTO = 'manifiesto.json';
const NOMBRE_ESCENARIO = /^[a-z0-9-]{1,40}$/;
const CARPETA_CODIGO = '002-2026-PROTECCION-INFANTIL';
const MARGEN_FINAL_MS = 5 * MINUTO_MS;
const ANTIGUEDAD_BASE_MS = 30 * HORA_MS;
const VENTANA_HISTORIA_MS = 23 * HORA_MS + 30 * MINUTO_MS;
const ITEMS_ABIERTOS_MAXIMOS = 40;
const ITEMS_ABIERTOS_INICIALES = 8;
const TIPOS = Object.freeze(['transcripcion', 'mensaje', 'bandeja', 'commit']);

export const PARAMETROS_POR_OMISION = Object.freeze({
  transcripciones: 100, bytesPorTranscripcion: 15 * MIB, commits: 300, commitsBandeja: 100, commitsRepos: 30,
});

const fallar = (mensaje) => { throw new Error(mensaje); };
const entero = (v, minimo) => Number.isInteger(v) && v >= minimo;

function validar({ raiz, transcripciones, bytesPorTranscripcion, commits, commitsBandeja, commitsRepos }) {
  if (typeof raiz !== 'string' || !path.isAbsolute(raiz) || !fs.existsSync(raiz)) fallar('raiz: debe ser una carpeta absoluta que exista');
  if (!entero(transcripciones, 1)) fallar('transcripciones: entero de 1 o mas');
  if (!entero(bytesPorTranscripcion, MIB / 1024)) fallar('bytesPorTranscripcion: entero de 1 KiB o mas');
  if (!entero(commits, 1)) fallar('commits: entero de 1 o mas');
  if (!entero(commitsBandeja, 0) || commitsBandeja > commits) fallar('commitsBandeja: entero entre 0 y commits');
  if (!entero(commitsRepos, 1)) fallar('commitsRepos: entero de 1 o mas');
}

const dosCifras = (n) => String(n).padStart(2, '0');
const fechaHora = (ms) => { const f = new Date(ms).toISOString(); return `${f.slice(0, 10)} ${f.slice(11, 16)}`; };

/** Un item abierto de la BANDEJA, con el formato que lee el recolector. */
const itemDeBandeja = (n, ms) => `- [ ] **Para Líder de Fábrica · ${fechaHora(ms)}** · Item inventado ${n} de la medicion\n  Cuerpo inventado del item ${n}.\n`;

/** Texto de la BANDEJA tras `n` items: se cierra el mas viejo cuando hay mas de `ITEMS_ABIERTOS_INICIALES` abiertos. */
function bandejaConItems(lista) {
  const abiertos = lista.length;
  const cerrar = Math.max(0, abiertos - ITEMS_ABIERTOS_INICIALES);
  return `# BANDEJA\n\n${lista.map((item, i) => (i < cerrar ? item.replace('- [ ]', '- [x]') : item)).join('')}`;
}

/** Los commits de ODIN: `commits` repartidos en 24 h, de los cuales `commitsBandeja` tocan BANDEJA.md. */
function commitsDeOdin({ commits, commitsBandeja, ahoraMs }) {
  const paso = Math.floor(VENTANA_HISTORIA_MS / commits);
  const cadaBandeja = commitsBandeja === 0 ? Infinity : commits / commitsBandeja;
  const lista = [{ ms: ahoraMs - ANTIGUEDAD_BASE_MS, mensaje: 'base', archivos: { 'BANDEJA.md': '# BANDEJA\n\n' } }];
  const items = [];
  let siguienteBandeja = 0;
  for (let i = 0; i < commits; i += 1) {
    const ms = ahoraMs - VENTANA_HISTORIA_MS - MARGEN_FINAL_MS + (i + 1) * paso;
    if (i >= siguienteBandeja) {
      siguienteBandeja += cadaBandeja;
      items.push(itemDeBandeja(items.length + 1, ms));
      lista.push({ ms, mensaje: `bandeja ${i}`, archivos: { 'BANDEJA.md': bandejaConItems(items) } });
    } else {
      lista.push({ ms, mensaje: `auto-sync ${i}`, archivos: { [`fichas/ficha-${i % 7}.md`]: `Ficha inventada ${i}\n` } });
    }
  }
  return lista;
}

/** Los commits de un repo de codigo o gestion: `n` repartidos en 24 h. */
function commitsDeRepo({ n, ahoraMs, carpeta }) {
  const paso = Math.floor(VENTANA_HISTORIA_MS / n);
  const base = { ms: ahoraMs - ANTIGUEDAD_BASE_MS, mensaje: 'base', archivos: { 'base.txt': 'base\n' } };
  const cambios = Array.from({ length: n }, (_, i) => ({
    ms: ahoraMs - VENTANA_HISTORIA_MS - MARGEN_FINAL_MS + (i + 1) * paso,
    mensaje: `cambio inventado ${i}`,
    archivos: { [`${carpeta === null ? '' : `${carpeta}/`}archivo-${i % 9}.txt`]: `Contenido inventado ${i}\n` },
  }));
  return [base, ...cambios];
}

const PLIST = (destino) => `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict><key>Label</key><string>com.inventado.web</string><key>ProgramArguments</key><array><string>/usr/bin/node</string><string>${destino}</string></array></dict></plist>\n`;

function escribirTranscripciones({ proyectos, n, bytes, ahoraMs }) {
  const carpeta = path.join(proyectos, 'p1');
  fs.mkdirSync(carpeta, { recursive: true });
  return Array.from({ length: n }, (_, i) => {
    const id = `sesion-ficticia-${String(i).padStart(3, '0')}`;
    const archivo = path.join(carpeta, `${id}.jsonl`);
    fs.writeFileSync(archivo, contenidoDeTranscripcion({ id, semilla: i + 1, hastaMs: ahoraMs, bytes }));
    const fecha = new Date(ahoraMs - MINUTO_MS);
    fs.utimesSync(archivo, fecha, fecha);
    return archivo;
  });
}

function escribirSesionesLog({ ruta, transcripciones, ahoraMs }) {
  const f = new Date(ahoraMs);
  const sello = `${f.getUTCFullYear()}-${dosCifras(f.getUTCMonth() + 1)}-${dosCifras(f.getUTCDate())} ${dosCifras(f.getUTCHours())}:00:00`;
  const lineas = transcripciones.slice(0, ROLES.length).map((t, i) => `${sello} ROL ${path.basename(t, '.jsonl')} ${ROLES[i]}`);
  fs.writeFileSync(ruta, `${lineas.join('\n')}\n`);
}

/** Lo que no cambia de un escenario a otro: las fuentes y las opciones de CLI sin `--estado` ni `--entrega`. */
function armarFuentes(raiz, config, transcripciones) {
  const nombres = Object.fromEntries(OPCIONES.map((o) => [o, null]));
  const porOpcion = {
    '--odin': config.odin, '--bandeja': config.bandeja, '--sesiones-log': config.sesionesLog, '--proyectos': config.proyectos,
    '--vigia': config.vigia, '--repo-codigo': config.repoCodigo, '--repo-gestion': config.repoGestion,
    '--ejecutables': config.ejecutables, '--plist-web': config.plistWeb,
  };
  const { '--estado': _e, '--entrega': _n, ...opciones } = { ...nombres, ...porOpcion };
  return { raiz, config: Object.freeze({ ...config }), transcripciones: Object.freeze([...transcripciones]), opciones: Object.freeze(opciones), contadores: { transcripcion: 0, bandeja: 0, commit: 0 } };
}

/**
 * @param {{raiz: string, transcripciones?: number, bytesPorTranscripcion?: number, commits?: number, commitsBandeja?: number, commitsRepos?: number, ahoraMs?: number}} datos
 * @returns {{raiz: string, config: Record<string, string>, transcripciones: string[], opciones: Record<string, string>, contadores: object}}
 */
export function crearFuentes({ ahoraMs = Date.now(), ...parametros }) {
  const p = { ...PARAMETROS_POR_OMISION, ...parametros };
  validar(p);
  const { raiz } = p;
  const ruta = (...partes) => path.join(raiz, 'fuentes', ...partes);
  fs.mkdirSync(ruta(), { recursive: true });
  const config = {
    odin: ruta('odin'), bandeja: ruta('odin', 'BANDEJA.md'), sesionesLog: ruta('sesiones.log'), proyectos: ruta('proyectos'), vigia: ruta('vigia'),
    repoCodigo: ruta('codigo'), repoGestion: ruta('gestion'), ejecutables: ruta('ejecutables'), plistWeb: ruta('web.plist'),
  };
  crearRepoConHistoria(config.odin, commitsDeOdin({ commits: p.commits, commitsBandeja: p.commitsBandeja, ahoraMs }));
  crearRepoConHistoria(config.repoCodigo, commitsDeRepo({ n: p.commitsRepos, ahoraMs, carpeta: CARPETA_CODIGO }));
  crearRepoConHistoria(config.repoGestion, commitsDeRepo({ n: p.commitsRepos, ahoraMs, carpeta: null }));
  const transcripciones = escribirTranscripciones({ proyectos: config.proyectos, n: p.transcripciones, bytes: p.bytesPorTranscripcion, ahoraMs });
  escribirSesionesLog({ ruta: config.sesionesLog, transcripciones, ahoraMs });
  fs.mkdirSync(config.vigia);
  for (const nombre of ['PI', 'BI', 'piweb', 'Inversiones']) fs.writeFileSync(path.join(config.vigia, nombre), '0\n');
  fs.writeFileSync(path.join(config.vigia, 'Pruebas-Inversiones'), 'no se lee\n');
  fs.mkdirSync(config.ejecutables);
  fs.writeFileSync(config.plistWeb, PLIST('/inventado/servidor.mjs'));
  fs.writeFileSync(path.join(raiz, MANIFIESTO), JSON.stringify({ version: 1, config, transcripciones }));
  return Object.freeze(armarFuentes(raiz, config, transcripciones));
}

/** Reconstruye las fuentes que dejo `crearFuentes` en `raiz` (para el modo `cambios`, que corre en otro proceso). */
export function abrirFuentes(raiz) {
  if (typeof raiz !== 'string' || !path.isAbsolute(raiz)) fallar('raiz: debe ser una carpeta absoluta');
  let m;
  try {
    m = JSON.parse(fs.readFileSync(path.join(raiz, MANIFIESTO), 'utf8'));
  } catch {
    fallar('manifiesto: no se pudo leer');
  }
  const dentro = (r) => typeof r === 'string' && r.startsWith(`${raiz}${path.sep}`);
  if (m?.version !== 1 || !Array.isArray(m.transcripciones) || m.transcripciones.length === 0 || !dentro(m.config?.odin) || !m.transcripciones.every(dentro)) fallar('manifiesto: forma invalida');
  return Object.freeze(armarFuentes(raiz, m.config, m.transcripciones));
}

/**
 * Una carpeta de estado y una de entrega NUEVAS para un escenario de la medicion, dentro de la raiz.
 * @returns {{nombre: string, estado: string, entrega: string, argv: string[]}} `argv` son todas las opciones de CLI
 */
export function escenario(fuentes, nombre) {
  if (typeof nombre !== 'string' || !NOMBRE_ESCENARIO.test(nombre)) fallar('nombre del escenario: a-z, 0-9 y guion, de 1 a 40');
  const base = path.join(fuentes.raiz, 'escenarios', nombre);
  const estado = path.join(base, 'estado');
  const entrega = path.join(base, 'entrega');
  fs.mkdirSync(estado, { recursive: true, mode: 0o700 });
  fs.chmodSync(estado, 0o700);
  fs.mkdirSync(entrega, { recursive: true, mode: 0o750 });
  const valores = { ...fuentes.opciones, '--estado': estado, '--entrega': entrega };
  return Object.freeze({ nombre, estado, entrega, argv: OPCIONES.flatMap((o) => [o, valores[o]]) });
}

// ---------- cambios ----------

function cambioDeTranscripcion({ fuentes, indice, texto, ahoraMs }) {
  if (!Number.isInteger(indice) || indice < 0 || indice >= fuentes.transcripciones.length) fallar('indice: fuera de las transcripciones');
  const archivo = fuentes.transcripciones[indice];
  const id = path.basename(archivo, '.jsonl');
  fuentes.contadores.transcripcion += 1;
  const contenido = texto ?? `Cambio inventado ${fuentes.contadores.transcripcion} de la medicion`;
  fs.appendFileSync(archivo, `${lineaDeTexto({ id, ms: ahoraMs, texto: contenido })}\n`);
}

function cambioDeMensaje({ fuentes, indice, texto, ahoraMs }) {
  if (typeof texto !== 'string' || texto === '') fallar('texto: un mensaje necesita su texto');
  if (!Number.isInteger(indice) || indice < 0 || indice >= fuentes.transcripciones.length) fallar('indice: fuera de las transcripciones');
  const archivo = fuentes.transcripciones[indice];
  fs.appendFileSync(archivo, `${lineaDeMensaje({ id: path.basename(archivo, '.jsonl'), ms: ahoraMs, texto })}\n`);
}

function cambioDeBandeja({ fuentes, ahoraMs }) {
  fuentes.contadores.bandeja += 1;
  const actual = fs.readFileSync(fuentes.config.bandeja, 'utf8');
  const abiertos = actual.split('\n').filter((l) => l.startsWith('- [ ] **')).length;
  const base = abiertos >= ITEMS_ABIERTOS_MAXIMOS ? actual.replace('- [ ]', '- [x]') : actual;
  fs.writeFileSync(fuentes.config.bandeja, `${base}${itemDeBandeja(1000 + fuentes.contadores.bandeja, ahoraMs)}`);
}

function cambioDeCommit({ fuentes, ahoraMs }) {
  const repos = [[fuentes.config.repoCodigo, `${CARPETA_CODIGO}/cambio-medicion.txt`], [fuentes.config.repoGestion, 'cambio-medicion.txt'], [fuentes.config.odin, 'cambio-medicion.txt']];
  const [repo, archivo] = repos[fuentes.contadores.commit % repos.length];
  fuentes.contadores.commit += 1;
  confirmar(repo, { archivos: { [archivo]: `Cambio inventado ${fuentes.contadores.commit} ${ahoraMs}\n` }, mensaje: `cambio inventado ${fuentes.contadores.commit}`, ms: ahoraMs });
  fijarRefRemoto(repo, 'origin/main', revParse(repo, 'HEAD'));
}

/**
 * Un cambio unitario sobre las fuentes ficticias. `transcripcion` anade una linea a la transcripcion `indice` (con el
 * `texto` dado, o uno numerado); `mensaje` anade un SendMessage y `texto` como ultima frase del agente (obligatorio); `bandeja` anade un item abierto sin commitear; `commit` hace un commit en un repo y
 * adelanta su `origin/main` (rota entre codigo, gestion y ODIN).
 * @returns {{tipo: string}}
 */
export function aplicarCambio({ fuentes, tipo, indice = 0, texto, ahoraMs = Date.now() }) {
  if (fuentes === null || typeof fuentes !== 'object' || !Array.isArray(fuentes.transcripciones)) fallar('fuentes: se esperaban las fuentes ficticias');
  if (!TIPOS.includes(tipo)) fallar(`tipo: debe ser uno de ${TIPOS.join(', ')}`);
  if (tipo === 'transcripcion') cambioDeTranscripcion({ fuentes, indice, texto, ahoraMs });
  else if (tipo === 'mensaje') cambioDeMensaje({ fuentes, indice, texto, ahoraMs });
  else if (tipo === 'bandeja') cambioDeBandeja({ fuentes, ahoraMs });
  else cambioDeCommit({ fuentes, ahoraMs });
  return { tipo };
}

/**
 * Corre los cambios a sus tasas (segundos entre cambios; 0 apaga) hasta `duracionS` o hasta que `signal` se aborte.
 * Un cambio que falla no detiene la corrida: se cuenta.
 * @returns {Promise<{errores: number}>}
 */
export function ejecutarCambios({ fuentes, tasas, duracionS = null, signal }) {
  return new Promise((resolver) => {
    const timers = [];
    const cuenta = { errores: 0 };
    const intentar = (fn) => () => { try { fn(); } catch { cuenta.errores += 1; } };
    const cada = (segundos, fn) => { if (segundos > 0) timers.push(setInterval(intentar(fn), segundos * SEGUNDO_MS)); };
    const parar = () => { timers.forEach((t) => clearInterval(t)); resolver({ errores: cuenta.errores }); };
    cada(tasas.transcripcionS, () => fuentes.transcripciones.forEach((_, indice) => aplicarCambio({ fuentes, tipo: 'transcripcion', indice })));
    cada(tasas.bandejaS, () => aplicarCambio({ fuentes, tipo: 'bandeja' }));
    cada(tasas.commitS, () => aplicarCambio({ fuentes, tipo: 'commit' }));
    if (duracionS !== null) timers.push(setTimeout(parar, duracionS * SEGUNDO_MS));
    if (signal?.aborted) parar();
    else signal?.addEventListener('abort', parar, { once: true });
  });
}

// ---------- linea de comandos ----------

const OPCIONES_CAMBIOS = Object.freeze({
  '--raiz': 'raiz', '--transcripcion-cada-s': 'transcripcionS', '--bandeja-cada-s': 'bandejaS', '--commit-cada-s': 'commitS', '--duracion-s': 'duracionS',
});
const TASAS_POR_OMISION = Object.freeze({ transcripcionS: 2, bandejaS: 5 * 60, commitS: 10 * 60 });

/** @returns {{raiz: string, transcripcionS: number, bandejaS: number, commitS: number, duracionS: number|null}|null} `null` si no sirve */
export function leerOpcionesDeCambios(argv) {
  if (argv.length % 2 !== 0) return null;
  const valores = { ...TASAS_POR_OMISION, duracionS: null, raiz: null };
  const vistas = new Set();
  for (let i = 0; i < argv.length; i += 2) {
    const nombre = OPCIONES_CAMBIOS[argv[i]];
    if (nombre === undefined || vistas.has(nombre)) return null;
    vistas.add(nombre);
    const valor = nombre === 'raiz' ? argv[i + 1] : Number(argv[i + 1]);
    if (nombre !== 'raiz' && !(Number.isFinite(valor) && valor >= 0 && argv[i + 1].trim() !== '')) return null;
    valores[nombre] = valor;
  }
  return valores.raiz === null || !path.isAbsolute(valores.raiz) ? null : valores;
}

async function principal(argv) {
  const opciones = argv[0] === 'cambios' ? leerOpcionesDeCambios(argv.slice(1)) : null;
  if (opciones === null) {
    process.stderr.write('uso: node fuentes-ficticias.mjs cambios --raiz <carpeta> [--transcripcion-cada-s n] [--bandeja-cada-s n] [--commit-cada-s n] [--duracion-s n]\n');
    process.exit(2);
  }
  const control = new AbortController();
  for (const senal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(senal, () => control.abort());
  const { errores } = await ejecutarCambios({ fuentes: abrirFuentes(opciones.raiz), tasas: opciones, duracionS: opciones.duracionS, signal: control.signal });
  if (errores > 0) process.stderr.write(`aviso: ${errores} cambio(s) fallaron\n`);
  process.exit(0);
}

function esElPrograma() {
  try {
    return process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (esElPrograma()) principal(process.argv.slice(2));
