/**
 * NO-FUGA de punta a punta del nombre del dueno (plan §7-F5), con CONTROL POSITIVO y MUTACION incorporada.
 *
 * El recolector COMPLETO (`leerConfig` + `dependenciasReales` + `recolectar`, con el `validarFoto` y el `validarMonitor`
 * REALES) corre sobre fuentes inventadas en carpetas temporales (`nofuga-*`, fuera del repo) que llevan el nombre
 * inventado «Zeltrion» (llano, mayusculas, tilde, NFD, ancho completo, negrita matematica, cero-ancho, dentro de una
 * palabra mayor, diminutivo) sembrado en cada campo que mide el Lider. Despues un recorrido GENERICO (sin lista fija de
 * campos) mira todos los textos y todas las CLAVES de lo que se sirve: foto.json, monitor.json, los archivos del
 * historial y el primer evento `foto` de `/eventos` (servidor real, solo 127.0.0.1, puerto efimero), con un oraculo
 * PROPIO de esta prueba (NFKC, sin caracteres de formato, minusculas, sin tildes) que NO usa el pliegue del modulo.
 *
 * Que prueba cada parte:
 *   (a) con `--nombre-dueno`: 0 apariciones en cada origen y, en cada campo sembrado, «Direccion»/«DIRECCION» presente
 *       (control positivo: el campo llego y se limpio, no desaparecio);
 *   (b) MUTACION: el MISMO escenario sin la opcion da >0 en foto, monitor, historial, `/eventos` y en cada campo
 *       sembrado (el fixture llega a todas partes y, sin limpieza, esta prueba se pone roja);
 *   (c) `estado_general`: con la opcion el natural (NOMINAL); sin ella, ATENCION;
 *   (d) `estado.json` y `sesiones.json` quedan CRUDOS por diseno (plan §1) y no se sirven: NO se afirma 0 alli; se
 *       afirma que la opcion no agrega nada (mismo conteo con y sin ella) y que el literal no esta en log, resultado ni deps;
 *   (e) idempotencia: la segunda corrida da los mismos bytes y la misma huella, y el historial no se reescribe;
 *   (f) estres: textos de 292 a 304 caracteres que terminan en el nombre se entregan, validan y no dejan ni el nombre
 *       ni un fragmento («Zel…») al final.
 * Limite declarado: un archivo de historial de un dia ANTERIOR queda con el nombre hasta la poda (no se sirve; F4).
 */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import util from 'node:util';
import { recolectar, dependenciasReales } from '../../recolector/recolectar.mjs';
import { leerConfig } from '../../recolector/config.mjs';
import { crearGit } from '../../recolector/git.mjs';
import { huellaDeFoto } from '../../recolector/contenido.mjs';
import { generada, inicioDiaBogota } from '../../recolector/tiempo.mjs';
import { MINUTO_MS, HORA_MS } from '../../recolector/constantes.mjs';
import { validarFoto } from '../../sitio/esquema/validar.mjs';
import { validarMonitor, validarHistorial } from '../../sitio/esquema/validar-monitor.mjs';
import { arrancar, cerrar } from '../../servidor/servidor.mjs';
import { crearArchivoAcceso } from '../servidor/ayuda.mjs';
import { VIGILANTE_QUIETO, abrirFlujo } from '../servidor/ayuda-eventos.mjs';
import { crearTemporal, borrar } from './apoyo/temporal.mjs';
import { entorno } from './apoyo/repo-git.mjs';
import { montarEscenario, AHORA } from './apoyo/escenario.mjs';
import { asistente, herramienta, texto as bloqueTexto } from './apoyo/transcripcion.mjs';

// ---------------------------------------------------------------- el oraculo propio

const NOMBRE = 'Zeltrion';
const MINUS = 'Direcci\u00f3n';
const MAYUS = 'DIRECCI\u00d3N';
const TOPE_TITULO = 300;
const TOPE_TEXTO = 4000;
const SALTO_ANCHO_COMPLETO = 0xfee0;
const BASE_NEGRITA_MAYUS = 0x1d400;
const BASE_NEGRITA_MINUS = 0x1d41a;
const CODIGO_A_MAYUS = 65;
const CODIGO_A_MINUS = 97;

const CF = /\p{Cf}/gu;
const MARCAS = /\p{M}/gu;
/** NFKC, sin caracteres de formato (cero-ancho, guion suave), minusculas, NFD y sin marcas (tildes). */
const plegar = (t) => t.normalize('NFKC').replace(CF, '').toLowerCase().normalize('NFD').replace(MARCAS, '');
const CLAVE = plegar(NOMBRE);
const contar = (t) => (typeof t === 'string' ? plegar(t).split(CLAVE).length - 1 : 0);
const PREFIJOS = Array.from({ length: CLAVE.length - 3 }, (_, i) => CLAVE.slice(0, i + 3));
/** El texto acaba en un trozo del nombre de 3 letras o mas («Zel…», «Zeltr»): una fuga parcial. */
const terminaEnFragmento = (t) => {
  const p = plegar(t).replace(/[.\u2026]+$/u, '').trimEnd();
  return PREFIJOS.some((x) => p.endsWith(x));
};

const aMayus = (c) => String.fromCodePoint(BASE_NEGRITA_MAYUS + c.codePointAt(0) - CODIGO_A_MAYUS);
const aMinus = (c) => String.fromCodePoint(BASE_NEGRITA_MINUS + c.codePointAt(0) - CODIGO_A_MINUS);
const V = Object.freeze({
  llano: NOMBRE,
  mayus: NOMBRE.toUpperCase(),
  minus: NOMBRE.toLowerCase(),
  tilde: 'Z\u00e9ltrion',
  nfd: 'Ze\u0301ltrion',
  ancho: [...NOMBRE].map((c) => String.fromCodePoint(c.codePointAt(0) + SALTO_ANCHO_COMPLETO)).join(''),
  negrita: [...NOMBRE].map((c) => (c === c.toUpperCase() ? aMayus(c) : aMinus(c))).join(''),
  cero: 'Zel\u200btrion',
  dentro: `decide${NOMBRE}`,
  diminutivo: `${NOMBRE}cito`,
});

/** Recorrido generico: cada texto Y cada clave, con su ruta. */
function* recorrer(valor, ruta = '') {
  if (typeof valor === 'string') {
    yield { ruta, tipo: 'valor', texto: valor };
  } else if (Array.isArray(valor)) {
    for (let i = 0; i < valor.length; i += 1) yield* recorrer(valor[i], `${ruta}/${i}`);
  } else if (valor !== null && typeof valor === 'object') {
    for (const [k, v] of Object.entries(valor)) {
      yield { ruta: `${ruta}/${k}`, tipo: 'clave', texto: k };
      yield* recorrer(v, `${ruta}/${k}`);
    }
  }
}

const rutasDe = (json) => [...recorrer(json)].map((e) => `${e.tipo}:${e.ruta}`);

/** @returns {Array<{origen: string, ruta: string, tipo: string, n: number}>} lo que lleva el nombre, por origen */
function apariciones(fuentes) {
  const hallazgos = [];
  for (const f of fuentes) {
    for (const e of recorrer(f.json)) {
      const n = contar(e.texto);
      if (n > 0) hallazgos.push({ origen: f.origen, ruta: e.ruta, tipo: e.tipo, n });
    }
    const crudo = contar(f.texto);
    if (crudo > 0) hallazgos.push({ origen: f.origen, ruta: '(texto crudo)', tipo: 'archivo', n: crudo });
  }
  return hallazgos;
}

const base = (origen) => origen.split(':')[0];
const total = (hallazgos, origenBase) => hallazgos.filter((h) => base(h.origen) === origenBase).reduce((s, h) => s + h.n, 0);
const resumen = (hallazgos) => hallazgos.map((h) => `${h.origen}${h.ruta} (${h.tipo} x${h.n})`).join('\n');

/** Los textos (no claves) de las fuentes de ese origen que llevan la marca, con su ruta. */
function hallar(fuentes, origenBase, marca) {
  return fuentes.filter((f) => base(f.origen) === origenBase)
    .flatMap((f) => [...recorrer(f.json)].filter((e) => e.tipo === 'valor' && e.texto.includes(marca)).map((e) => ({ ...e, origen: f.origen })));
}

// ---------------------------------------------------------------- los campos sembrados

/**
 * Cada campo que mide el Lider lleva una marca propia (sin relacion con el nombre) para encontrarlo en lo servido y
 * una o mas variantes. `origenes`: donde la marca DEBE aparecer. `minus`/`mayus`: que reemplazo debe llevar el campo limpio.
 */
/**
 * Lo que se siembra y adonde llega HOY: foto.json, monitor.json y /eventos se sirven sin login y ya no llevan texto de sesion, BANDEJA ni commit,
 * asi que esos campos solo llegan al historial privado (estado) o, el TABLERO y las programadas, al monitor. `origenes: []` = no llega a ninguna
 * fuente: la prueba afirma que la marca no aparece en foto, monitor ni /eventos (con o sin la opcion).
 */
const SEMBRADOS = Object.freeze([
  { campo: 'BANDEJA titulo', marca: 'mkbt', origenes: ['historial'], minus: true, mayus: true },
  { campo: 'BANDEJA cuerpo', marca: 'mkbc', origenes: [], minus: true, mayus: false },
  { campo: 'asunto de commit de 009', marca: 'mkcm', origenes: ['historial'], minus: true, mayus: false },
  { campo: 'texto del asistente (lider)', marca: 'mkus', origenes: [], minus: true, mayus: true },
  { campo: 'file_path de un Edit', marca: 'mkfp', origenes: [], minus: true, mayus: false },
  { campo: 'herramienta MCP', marca: 'mkhe', origenes: [], minus: true, mayus: false },
  { campo: 'Bash con detalle', marca: 'mkdt', origenes: [], minus: true, mayus: false },
  { campo: 'objetivo de ssh', marca: 'mkss', origenes: [], minus: true, mayus: false },
  { campo: 'objetivo de correo (y ahora.objetivo)', marca: 'mkgm', origenes: [], minus: true, mayus: false },
  { campo: 'fila del TABLERO', marca: 'mktb', origenes: ['monitor'], minus: true, mayus: false },
  { campo: 'displayName de una programada', marca: 'mkpr', origenes: ['monitor'], minus: true, mayus: false },
  { campo: 'historial del monitor sembrado', marca: 'mkhs', origenes: ['historial'], minus: true, mayus: true },
]);
const PUBLICOS = Object.freeze(['foto', 'monitor', 'sse']);


const cabeceraBandeja = (hhmm) => `- [ ] **Para L\u00edder de F\u00e1brica \u00b7 15-01 ${hhmm}**`;
const fechaLog = new Date(AHORA - 6 * HORA_MS).toISOString().slice(0, 19).replace('T', ' ');
const rol = (sesion, nombre) => `${fechaLog} ROL ${sesion} ${nombre}`;

/** La BANDEJA, el repo de codigo, las sesiones, el TABLERO, las programadas y un historial ya escrito, todo con el nombre. */
async function escenaPrincipal(d) {
  const item = `${cabeceraBandeja('09:30')} mkbt ${V.llano} y ${V.mayus} \u00b7 DECIDE ${V.mayus}\n  mkbc ${V.tilde} y ${V.ancho} y ${V.nfd}`;
  const esc = await montarEscenario(d, {
    historial: [{ texto: `# BANDEJA\n\n${item}\n`, ms: AHORA - 20 * MINUTO_MS }],
    sesionesLog: [rol('s-lid', 'lider'), rol('s-dev', 'desarrollo_cerebro'), rol('s-fab', 'fabrica_cerebro'), rol('s-pi', 'desarrollo_pi')],
    transcripciones: [
      { id: 's-lid', edadMin: 0, lineas: [asistente('s-lid', AHORA - MINUTO_MS / 2, [bloqueTexto(`haciendo mkus ${V.diminutivo} y ${V.mayus} y ${V.negrita}`)])] },
      { id: 's-dev', edadMin: 1, lineas: [asistente('s-dev', AHORA - 2 * MINUTO_MS, [herramienta('Edit', { file_path: `/x/009-2026-CEREBRO-IDC/recolector/${V.minus}-mkfp.mjs` })])] },
      { id: 's-pi', edadMin: 1, lineas: [asistente('s-pi', AHORA - MINUTO_MS, [herramienta(`mcp__${V.minus}-mkhe__ver`, { x: 1 })])] },
      {
        id: 's-fab',
        edadMin: 2,
        lineas: [
          asistente('s-fab', AHORA - 4 * MINUTO_MS, [herramienta('Bash', { command: `gh pr create --title "mkdt ${V.llano}" --body "x"` })]),
          asistente('s-fab', AHORA - 3 * MINUTO_MS, [herramienta('Bash', { command: `ssh ${V.minus}-mkss.example.invalid` })]),
          asistente('s-fab', AHORA - MINUTO_MS / 3, [herramienta('mcp__conector-gmail__enviar_correo', { to: `${V.minus}-mkgm@example.invalid` })]),
        ],
      },
    ],
    commitsCodigo: [{ archivos: { '009-2026-CEREBRO-IDC/x.txt': 'x' }, ms: AHORA - 10 * MINUTO_MS, mensaje: `mkcm ${V.cero} y ${V.dentro}` }],
  });
  const tablero = path.join(d, 'TABLERO-ficticio.md');
  fs.writeFileSync(tablero, `| \u00c1rea | Iniciativa | Estado | Pr\u00f3ximo hito | Fecha | Bloqueo | Ficha |\n| --- | --- | --- | --- | --- | --- | --- |\n| IDC | Negocio ${V.llano} mktb | Negocio cerrado | \u2014 | 5-ene | \u2014 | x |\n`);
  const programadas = path.join(d, 'tareas-ficticias.json');
  fs.writeFileSync(programadas, JSON.stringify({
    scheduledTasks: [{ displayName: `Parte ${V.llano} mkpr`, cronExpression: '0 7 * * 1-5', enabled: true, lastRunAt: new Date(AHORA - 8 * HORA_MS).toISOString() }],
  }));
  sembrarHistorial(esc.config.estado, `viejo mkhs ${V.mayus} y ${V.nfd}`);
  return { esc, extra: ['--integracion-detalle', 'si', '--tablero', tablero, '--programadas', programadas] };
}

/** Un archivo de historial del dia que YA trae el nombre (el que dejo una version anterior del recolector). */
function sembrarHistorial(estado, titulo) {
  const carpeta = path.join(estado, 'historial');
  fs.mkdirSync(carpeta, { mode: 0o700 });
  fs.chmodSync(carpeta, 0o700);
  const evento = { ms: inicioDiaBogota(AHORA) + MINUTO_MS, proyecto: '009', tipo: 'COMMIT', etapa: 'INTEGRA', rol: 'desarrollo_cerebro', titulo };
  const archivo = path.join(carpeta, `${generada(AHORA).slice(0, 10)}.json`);
  fs.writeFileSync(archivo, JSON.stringify({ version: 1, eventos: [evento] }), { mode: 0o600 });
}

/** Entradas de 292 a 304 caracteres que terminan en el nombre: el reemplazo (+1) cruza el tope de 300 y el corte puede partirlo. */
const LARGOS_ESTRES = Object.freeze(Array.from({ length: 13 }, (_, i) => 292 + i));
const relleno = (n, i) => `${String.fromCharCode(97 + i)}bcd `.repeat(Math.ceil(n / 5)).slice(0, n).replace(/ $/, 'x');
const conCola = (largo, i) => `${relleno(largo - NOMBRE.length - 1, i)} ${NOMBRE}`;

async function escenaEstres(d) {
  const items = LARGOS_ESTRES.map((largo, i) => `${cabeceraBandeja(`09:${String(30 + i)}`)} ${conCola(largo, i)}${i === 0 ? `\n  ${conCola(TOPE_TEXTO, i)}` : ''}`);
  const esc = await montarEscenario(d, {
    historial: [{ texto: `# BANDEJA\n\n${items.join('\n')}\n`, ms: AHORA - 20 * MINUTO_MS }],
    sesionesLog: [rol('s-lid', 'lider')],
    transcripciones: [{ id: 's-lid', edadMin: 0, lineas: [asistente('s-lid', AHORA - MINUTO_MS / 2, [bloqueTexto(conCola(TOPE_TITULO, 3))])] }],
    commitsCodigo: [{ archivos: { '009-2026-CEREBRO-IDC/x.txt': 'x' }, ms: AHORA - 10 * MINUTO_MS, mensaje: conCola(TOPE_TITULO, 5) }],
  });
  return { esc, extra: [] };
}

// ---------------------------------------------------------------- correr el recolector y juntar lo servido

const git = crearGit({ entorno: entorno(AHORA) });
const leer = (...partes) => fs.readFileSync(path.join(...partes), 'utf8');
const SIN_DESPLIEGUES = async () => ({ ok: true, valor: [] });

function argvDe(esc, extra) {
  const c = esc.config;
  return [
    '--odin', c.odin, '--bandeja', c.bandeja, '--sesiones-log', c.sesionesLog, '--proyectos', c.proyectos, '--vigia', c.vigia,
    '--repo-codigo', c.repoCodigo, '--repo-gestion', c.repoGestion, '--estado', c.estado, '--entrega', c.entrega,
    '--ejecutables', c.ejecutables, '--plist-web', c.plistWeb, ...extra,
  ];
}

/** El primer evento `foto` de `/eventos`: servidor real sobre la carpeta de entrega, solo 127.0.0.1 y puerto efimero. */
async function primerEventoFoto(entrega, dirAcceso) {
  fs.mkdirSync(dirAcceso, { recursive: true });
  const acceso = await crearArchivoAcceso(dirAcceso);
  const servidor = await arrancar({ raiz: entrega, puerto: 0, acceso, abierto: true, vigilante: VIGILANTE_QUIETO });
  let flujo = null;
  try {
    flujo = await abrirFlujo(servidor.address().port);
    assert.equal(flujo.estado, 200);
    await flujo.esperarEventos(1);
    return flujo.eventos[0];
  } finally {
    flujo?.cerrar();
    await cerrar(servidor);
  }
}

/** Lo que hay en disco tras una corrida: lo que se sirve (foto, monitor, historial, `/eventos`) y lo crudo por diseno. */
async function recoger(esc, d) {
  const entrega = esc.config.entrega;
  const foto = leer(entrega, 'foto.json');
  const monitor = leer(entrega, 'monitor.json');
  const carpeta = path.join(esc.config.estado, 'historial');
  const historial = fs.readdirSync(carpeta).sort().map((n) => ({ origen: `historial:${n}`, texto: leer(carpeta, n), json: JSON.parse(leer(carpeta, n)) }));
  const evento = await primerEventoFoto(entrega, path.join(d, 'acceso-sse'));
  return {
    foto, monitor, historial, evento,
    estadoJson: leer(esc.config.estado, 'estado.json'),
    sesionesJson: leer(esc.config.estado, 'sesiones.json'),
    archivosEntrega: fs.readdirSync(entrega).sort(),
    modoFoto: fs.statSync(path.join(entrega, 'foto.json')).mode & 0o777,
    modoMonitor: fs.statSync(path.join(entrega, 'monitor.json')).mode & 0o777,
  };
}

const fuentesDe = (s) => [
  { origen: 'foto', texto: s.foto, json: JSON.parse(s.foto) },
  { origen: 'monitor', texto: s.monitor, json: JSON.parse(s.monitor) },
  ...s.historial,
  { origen: 'sse', texto: s.evento.data, json: JSON.parse(s.evento.data) },
];

/**
 * Un mundo: el escenario corrido por `fases` (cada una `{opcion, nuevo}`: con o sin `--nombre-dueno`; `nuevo` arma
 * dependencias nuevas, como un proceso nuevo; una fase con otra opcion siempre las arma), y lo que quedo servido tras
 * cada corrida. Las corridas comparten las carpetas del escenario, igual que las del residente.
 */
async function construir({ escena, fases }) {
  const d = await crearTemporal('nofuga-');
  try {
    const { esc, extra } = await escena(d);
    const avisos = [];
    const guardados = [];
    const armar = (config) => {
      const deps = dependenciasReales({ config, validarFoto, git, registrar: (l) => avisos.push(l) });
      return {
        ...deps,
        leerDespliegues: SIN_DESPLIEGUES,
        guardarHistorial: async (x) => { const r = await deps.guardarHistorial(x); guardados.push(r); return r; },
      };
    };
    const corridas = [];
    let deps = null;
    let cfgPrevia = null;
    let vistaDeps = '';
    for (const fase of fases) {
      const cfg = leerConfig([...argvDe(esc, extra), ...(fase.opcion ? ['--nombre-dueno', NOMBRE] : [])]);
      assert.equal(cfg.ok, true, 'la configuracion del escenario es valida');
      if (deps === null || fase.nuevo === true || fase.opcion !== cfgPrevia) {
        deps = armar(cfg.valor);
        vistaDeps = `${JSON.stringify(deps)}\n${util.inspect(deps, { depth: 6, showHidden: false })}`;
      }
      cfgPrevia = fase.opcion;
      const r = await recolectar({ config: cfg.valor, ahoraMs: AHORA, deps });
      const carpeta = path.join(esc.config.estado, 'historial');
      const archivo = fs.readdirSync(carpeta)[0];
      corridas.push({ r, deps, vistaDeps, salida: await recoger(esc, d), mtimeHistorial: fs.statSync(path.join(carpeta, archivo)).mtimeMs });
    }
    return { esc, avisos, guardados, corridas, ...corridas.at(-1), limpiar: () => borrar(d) };
  } catch (error) {
    await borrar(d);
    throw error;
  }
}

const mundos = new Map();
const mundo = (id, opciones) => {
  if (!mundos.has(id)) mundos.set(id, construir(opciones));
  return mundos.get(id);
};
after(async () => {
  for (const m of mundos.values()) await m.then((x) => x.limpiar(), () => {});
});

const principal = (opcion) => mundo(`principal-${opcion}`, { escena: escenaPrincipal, fases: [{ opcion }] });
const estres = (opcion) => mundo(`estres-${opcion}`, { escena: escenaEstres, fases: [{ opcion }] });

// ---------------------------------------------------------------- el oraculo y el recorrido se prueban a si mismos

test('no-fuga: el oraculo cuenta cada variante (llano, mayusculas, tilde, NFD, ancho completo, negrita, cero-ancho, dentro, diminutivo) y no cuenta el reemplazo', () => {
  for (const [nombre, variante] of Object.entries(V)) assert.equal(contar(`x ${variante} y`), 1, nombre);
  assert.equal(contar(`${V.llano} ${V.mayus}`), 2);
  assert.deepEqual([contar(MINUS), contar(MAYUS), contar(''), contar(null), contar('Zel trion')], [0, 0, 0, 0, 0]);
  assert.equal(terminaEnFragmento('texto Zel\u2026'), true);
  assert.equal(terminaEnFragmento('texto Zeltr'), true);
  assert.equal(terminaEnFragmento('texto Direcci\u00f3n'), false);
});

test('no-fuga: el recorrido visita textos Y claves, en objetos y arreglos anidados, sin lista fija de campos', () => {
  const objeto = { a: [{ [V.mayus]: 'x', b: V.tilde }, ['ok', V.cero]], [V.ancho]: { c: [1, null, true, V.nfd] } };
  const visitados = [...recorrer(objeto)];
  const llevan = visitados.filter((e) => contar(e.texto) > 0).map((e) => `${e.tipo}:${e.ruta}`).sort();
  assert.deepEqual(llevan, [
    `clave:/${V.ancho}`, 'clave:/a/0/' + V.mayus, 'valor:/a/0/b', 'valor:/a/1/1', `valor:/${V.ancho}/c/3`,
  ].sort());
  assert.deepEqual(apariciones([{ origen: 'x', texto: JSON.stringify(objeto), json: objeto }]).map((h) => h.tipo).sort(), ['archivo', 'clave', 'clave', 'valor', 'valor', 'valor']);
});

// ---------------------------------------------------------------- (a) con la opcion

test('no-fuga (a): con --nombre-dueno, foto, monitor, historial y /eventos salen con 0 apariciones (textos y claves) y la entrega es valida', async () => {
  const m = await principal(true);
  assert.deepEqual([m.r.ok, m.r.valor], [true, true]);
  assert.equal(validarFoto(m.salida.foto).ok, true, 'foto.json valida con el validador real');
  assert.equal(validarMonitor(m.salida.monitor).ok, true, 'monitor.json valido con el validador real');
  for (const h of m.salida.historial) assert.equal(validarHistorial(h.texto).ok, true, h.origen);
  assert.equal(m.salida.evento.evento, 'foto');
  assert.deepEqual(m.salida.archivosEntrega, ['foto.json', 'monitor.json']);
  assert.deepEqual([m.salida.modoFoto, m.salida.modoMonitor], [0o600, 0o600]);
  const fuentes = fuentesDe(m.salida);
  assert.equal(fuentes.length, 4, 'foto, monitor, un archivo de historial y el primer evento de /eventos');
  const fugas = apariciones(fuentes);
  assert.equal(fugas.length, 0, `fugas:\n${resumen(fugas)}`);
  assert.equal(m.salida.evento.data, JSON.stringify(JSON.parse(m.salida.foto)), '/eventos sirve la foto entregada');
});

test('no-fuga (a): CONTROL POSITIVO por campo: cada campo sembrado llega a su origen, sin el nombre y con «Direccion»/«DIRECCION»', async () => {
  const m = await principal(true);
  const fuentes = fuentesDe(m.salida);
  for (const s of SEMBRADOS) {
    for (const origen of s.origenes) {
      const halladas = hallar(fuentes, origen, s.marca);
      assert.ok(halladas.length > 0, `${s.campo}: la marca ${s.marca} no llego a ${origen}`);
      for (const h of halladas) {
        const donde = `${s.campo} -> ${h.origen}${h.ruta}`;
        assert.equal(contar(h.texto), 0, `${donde} lleva el nombre: ${h.texto}`);
        if (s.minus) assert.ok(h.texto.includes(MINUS) || h.texto.includes(MAYUS), `${donde} no lleva el reemplazo: ${h.texto}`);
        if (s.mayus) assert.ok(h.texto.includes(MAYUS), `${donde} no lleva ${MAYUS}: ${h.texto}`);
      }
    }
    for (const origen of PUBLICOS.filter((o) => !s.origenes.includes(o))) {
      assert.equal(hallar(fuentes, origen, s.marca).length, 0, `${s.campo}: la marca ${s.marca} NO debe llegar a ${origen} (se sirve sin login)`);
    }
  }
});

test('no-fuga (a): la limpieza no cambia la forma: las mismas rutas en foto.json y monitor.json con y sin la opcion', async () => {
  const con = (await principal(true)).salida;
  const sin = (await principal(false)).salida;
  assert.deepEqual(rutasDe(JSON.parse(con.foto)), rutasDe(JSON.parse(sin.foto)));
  assert.deepEqual(rutasDe(JSON.parse(con.monitor)), rutasDe(JSON.parse(sin.monitor)));
});

// ---------------------------------------------------------------- (b) la mutacion: sin la opcion se pone roja

test('no-fuga (b) MUTACION: el MISMO escenario SIN la opcion filtra en monitor (TABLERO, programadas) e historial; foto y /eventos ya no llevan texto', async (t) => {
  const m = await principal(false);
  assert.equal(m.r.ok, true);
  const fugas = apariciones(fuentesDe(m.salida));
  t.diagnostic(['foto', 'monitor', 'historial', 'sse'].map((o) => `${o}=${total(fugas, o)}`).join(' '));
  for (const origen of ['monitor', 'historial']) assert.ok(total(fugas, origen) > 0, `sin la opcion, ${origen} deberia filtrar`);
  for (const origen of ['foto', 'sse']) assert.equal(total(fugas, origen), 0, `${origen} no lleva texto de sesion: no filtra ni sin la opcion`);
  assert.ok(fugas.some((h) => h.tipo === 'valor'), 'hay textos con el nombre');
});

test('no-fuga (b) MUTACION: sin la opcion, CADA campo sembrado llega a su origen con el nombre (el fixture llega a todas partes)', async () => {
  const fuentes = fuentesDe((await principal(false)).salida);
  for (const s of SEMBRADOS) {
    for (const origen of s.origenes) {
      const halladas = hallar(fuentes, origen, s.marca);
      assert.ok(halladas.length > 0, `${s.campo}: la marca ${s.marca} no llego a ${origen}`);
      assert.ok(halladas.some((h) => contar(h.texto) > 0), `${s.campo} -> ${origen}: sin la opcion deberia llevar el nombre (${halladas.map((h) => h.ruta).join(', ')})`);
    }
  }
});

// ---------------------------------------------------------------- (c) estado_general

test('no-fuga (c): con la opcion estado_general es el natural (NOMINAL); sin ella, ATENCION por el aviso', async () => {
  const con = JSON.parse((await principal(true)).salida.foto).cabecera.estado_general;
  const sin = JSON.parse((await principal(false)).salida.foto).cabecera.estado_general;
  assert.equal(con, 'NOMINAL');
  assert.equal(sin, 'ATENCION');
});

// ---------------------------------------------------------------- (d) lo crudo y lo que no debe salir por otro lado

test('no-fuga (d): estado.json y sesiones.json quedan crudos por diseno: la opcion no agrega nada (mismo conteo con y sin ella)', async (t) => {
  const con = (await principal(true)).salida;
  const sin = (await principal(false)).salida;
  t.diagnostic(`estado.json con=${contar(con.estadoJson)} sin=${contar(sin.estadoJson)}; sesiones.json con=${contar(con.sesionesJson)} sin=${contar(sin.sesionesJson)}`);
  assert.equal(contar(con.estadoJson), contar(sin.estadoJson), 'estado.json');
  assert.equal(contar(con.sesionesJson), contar(sin.sesionesJson), 'sesiones.json');
});

test('no-fuga (d): el literal de la opcion no esta en el log, en el resultado ni en las dependencias', async () => {
  const m = await principal(true);
  assert.equal(contar(m.avisos.join('\n')), 0, 'log de avisos');
  assert.equal(contar(JSON.stringify(m.r)), 0, 'resultado de recolectar');
  // Las dependencias RECIEN armadas: la memoria de `cacheHistorial` se llena luego con el texto crudo de las fuentes (no se sirve ni se escribe).
  assert.equal(contar(m.vistaDeps), 0, 'dependencias recien armadas (JSON e inspect)');
  assert.deepEqual(Object.keys(m.deps.limpiaNombre), ['limpiar']);
  assert.equal(m.deps.avisoSinNombre, false);
});

// ---------------------------------------------------------------- (e) idempotencia

test('no-fuga (e): una segunda corrida seguida (y una tercera con dependencias nuevas) da los mismos bytes y la misma huella, y no reescribe el historial', async () => {
  const m = await mundo('idempotencia', { escena: escenaPrincipal, fases: [{ opcion: true }, { opcion: true }, { opcion: true, nuevo: true }] });
  const [uno, dos, tres] = m.corridas;
  assert.deepEqual([uno.r.ok, dos.r.ok, tres.r.ok], [true, true, true]);
  for (const otra of [dos, tres]) {
    assert.equal(otra.salida.foto, uno.salida.foto, 'foto.json igual');
    assert.equal(otra.salida.monitor, uno.salida.monitor, 'monitor.json igual');
    assert.deepEqual(huellaDeFoto(otra.salida.foto), huellaDeFoto(uno.salida.foto), 'misma huella: el residente no escribe');
    assert.deepEqual(huellaDeFoto(otra.salida.monitor), huellaDeFoto(uno.salida.monitor));
    assert.deepEqual(otra.salida.historial.map((h) => h.texto), uno.salida.historial.map((h) => h.texto), 'historial igual');
    assert.equal(otra.mtimeHistorial, uno.mtimeHistorial, 'el archivo del historial no se toco');
  }
  assert.deepEqual(m.guardados.map((g) => g.escrito), [true, false, false], 'la primera reescribe el archivo sucio; las demas no');
  assert.equal(apariciones(fuentesDe(tres.salida)).length, 0);
});

// ---------------------------------------------------------------- (f) estres

test('no-fuga (f): entradas de 292 a 304 caracteres que terminan en el nombre se entregan, validan y no dejan ni el nombre ni un fragmento', async () => {
  const m = await estres(true);
  assert.deepEqual([m.r.ok, m.r.valor], [true, true], 'la entrega no se cae por el tope');
  assert.equal(validarFoto(m.salida.foto).ok, true);
  assert.equal(validarMonitor(m.salida.monitor).ok, true);
  const fuentes = fuentesDe(m.salida);
  const fugas = apariciones(fuentes);
  assert.equal(fugas.length, 0, `fugas:\n${resumen(fugas)}`);
  const foto = JSON.parse(m.salida.foto);
  assert.equal(foto.bandeja.length, LARGOS_ESTRES.length);
  for (const f of fuentes) {
    for (const e of recorrer(f.json)) {
      if (e.tipo !== 'valor') continue;
      assert.equal(terminaEnFragmento(e.texto), false, `fragmento al final: ${f.origen}${e.ruta}`);
      assert.ok(e.texto.length <= TOPE_TEXTO, `${f.origen}${e.ruta} pasa el tope`);
    }
  }
  assert.ok(foto.bandeja.every((i) => i.titulo === null && i.cuerpo === null), 'la bandeja sale sin texto');
  assert.equal(foto.nodos.lider.ultima_texto, null);
  // el texto largo con el nombre al final sigue en el historial privado (estado): ahi se entrega limpio, con el reemplazo (o su cola) y dentro del tope
  const guardados = fuentes.filter((f) => f.origen.startsWith('historial')).flatMap((f) => [...recorrer(f.json)]).filter((e) => e.tipo === 'valor');
  const colaDeReemplazo = /Direc[^\s]*$/u;
  assert.ok(guardados.some((e) => e.texto.includes(MINUS)), 'los que caben llevan «Direccion»');
  assert.ok(guardados.some((e) => colaDeReemplazo.test(e.texto)), 'el de largo exacto se entrega con la cola del reemplazo');
});

test('no-fuga (f) MUTACION: el escenario de estres sin la opcion filtra el nombre y deja fragmentos al final', async () => {
  const m = await estres(false);
  assert.equal(m.r.ok, true);
  const fuentes = fuentesDe(m.salida);
  assert.equal(total(apariciones(fuentes), 'foto'), 0, 'la foto ya no lleva texto');
  const guardados = fuentes.filter((f) => f.origen.startsWith('historial')).flatMap((f) => [...recorrer(f.json)]).filter((e) => e.tipo === 'valor');
  assert.ok(total(apariciones(fuentes), 'historial') > 0, 'sin la opcion el historial lleva el nombre');
  assert.ok(guardados.some((e) => contar(e.texto) > 0 && e.texto.length <= TOPE_TITULO), 'los que caben llevan el nombre entero');
  assert.ok(guardados.some((e) => terminaEnFragmento(e.texto)), 'los que se cortan dejan un fragmento: el oraculo de fragmentos tambien detecta');
});

// ---------------------------------------------------------------- (g) la migracion: se activa la opcion sobre un historial que ya tiene el nombre

test('no-fuga (g): se corre SIN la opcion y luego CON ella en un proceso nuevo: el historial ya escrito se reescribe limpio y todo lo servido queda en 0', async () => {
  const m = await mundo('migracion', { escena: escenaPrincipal, fases: [{ opcion: false }, { opcion: true }] });
  const [antes, despues] = m.corridas;
  assert.deepEqual([antes.r.ok, despues.r.ok], [true, true]);
  assert.ok(total(apariciones(fuentesDe(antes.salida)), 'historial') > 0, 'antes de activar la opcion el historial del dia lleva el nombre');
  const fugas = apariciones(fuentesDe(despues.salida));
  assert.equal(fugas.length, 0, `fugas tras activar la opcion:\n${resumen(fugas)}`);
  assert.equal(m.guardados.at(-1).escrito, true, 'el archivo sucio se reescribe aunque no haya eventos nuevos por contenido');
  assert.equal(JSON.parse(despues.salida.foto).cabecera.estado_general, 'NOMINAL');
  assert.equal(JSON.parse(antes.salida.foto).cabecera.estado_general, 'ATENCION');
});
