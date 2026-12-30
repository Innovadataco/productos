/**
 * Orquestador de la corrida: lee las fuentes (`fuentes.mjs`) y pasa por la compuerta
 * (`compuerta.mjs`: derivar, validar la forma, entregar y guardar el estado), con todas
 * las dependencias inyectadas. Nunca lanza: devuelve `{ok:true}` o
 * `{ok:false, paso, codigo, salida}` con el codigo de salida del proceso. Una excepcion
 * no clasificada es `CAIDA` del paso donde ocurrio. Ningun texto de una fuente ni de una
 * excepcion llega al resultado.
 */
import { crearLectorGit } from './fuente-commits.mjs';
import { crearUltimosCommits } from './ultimos-commits.mjs';
import { guardarEstado } from './estado.mjs';
import { entregar } from './entrega.mjs';
import { escribirAtomico } from './atomico.mjs';
import { abrirRegular } from './lectura.mjs';
import { cargarClaveUnion } from './clave-union.mjs';
import fs from 'node:fs/promises';
import { leerDespliegues, crearLectorDespliegueActivo, EXEC_REAL } from './despliegues.mjs';
import { estadoInicial } from './sesiones-incremental.mjs';
import { RE_DIRECCION, sesionLocalValida } from './direcciones.mjs';
import { leerFuentes } from './fuentes.mjs';
import { compuerta } from './compuerta.mjs';
import { compuertaMonitor } from './compuerta-monitor.mjs';
import { crearHistorial } from './historial-monitor.mjs';
import { crearLimpiaNombre } from './nombre-dueno.mjs';
import { leerTablero } from './fuente-tablero.mjs';
import { crearFechadorTablero } from './fecha-tablero.mjs';
import { crearLectorProgramadas } from './programadas.mjs';
import { crearSalud008 } from './salud-008.mjs';
import { crearVersion008 } from './version-008.mjs';
import { fechaValida } from './tiempo.mjs';
import { SALIDAS, salidaCaida } from './config.mjs';
import { ok, congelar } from './resultado.mjs';

/** Referencia de cada repo (Fabrica Cerebro, 13-12): codigo `origin/main` (nunca HEAD), gestion y odin `main`. Sin fetch. */
const REFERENCIAS = congelar({ codigo: 'origin/main', gestion: 'main', odin: 'main' });

/** El log de las fuentes: una linea por aviso, a stderr (recolectar.sh la descarta; el residente la deja en el log de launchd). */
const registrarLinea = (linea) => { process.stderr.write(`${linea}\n`); };

const ARCHIVO_SESIONES = 'sesiones.json';
const MAXIMO_SESIONES_BYTES = 64 * 1024 * 1024;

/** Version de la forma de `sesiones.json`: otra version (o ninguna) se descarta y se empieza de cero. */
const VERSION_SESIONES = 3;
const AVISO_SESIONES_VERSION = 'aviso: sesiones.json es de otra version y se rehace desde cero';
const AVISO_SESIONES_GRANDE = 'aviso: sesiones.json pasa del tope y se descarta';

/**
 * Estado incremental -> JSON. Del archivo se guarda el desplazamiento menos los bytes pendientes, y NO los
 * pendientes: la linea partida se vuelve a leer del archivo (la parte de una llamada a una herramienta no
 * queda copiada en el estado).
 */
function sesionesAJson(estado) {
  const archivos = Object.fromEntries(Object.entries(estado.archivos).map(([ruta, a]) => [ruta, {
    desplazamiento: Math.max(0, a.desplazamiento - a.pendiente.length), ino: a.ino ?? null, mtimeMs: a.mtimeMs ?? null,
  }]));
  return JSON.stringify({
    version: VERSION_SESIONES, archivos, sesiones: estado.sesiones, mensajes: estado.mensajes, llamadas: estado.llamadas, nombres: estado.nombres,
  });
}

const RE_ID_USO = /^[A-Za-z0-9_-]{1,64}$/;
const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const esNumero = (v) => typeof v === 'number' && Number.isFinite(v);
const esTexto = (v) => typeof v === 'string';
const nuloOTexto = (v) => v === null || v === undefined || esTexto(v);

const accionValida = (a) => a === null || a === undefined || (esObjeto(a) && esNumero(a.ms) && esTexto(a.texto));
const etapasValidas = (e) => e === undefined || (esObjeto(e) && Object.values(e).every(esNumero));
const ultimaValida = (u) => u === undefined || (esObjeto(u) && esNumero(u.ms) && esTexto(u.herramienta) && nuloOTexto(u.objetivo) && nuloOTexto(u.proyecto));
const sesionValida = (s) => esObjeto(s) && esNumero(s.ms) && accionValida(s.accion) && nuloOTexto(s.carpeta) && nuloOTexto(s.tarea) && nuloOTexto(s.titulo)
  && etapasValidas(s.etapas) && ultimaValida(s.ultima);
const direccionOpcional = (v) => v === null || v === undefined || (esTexto(v) && RE_DIRECCION.test(v));
const sesionOpcional = (v) => v === null || v === undefined || sesionLocalValida(v);
const idUsoOpcional = (v) => v === null || v === undefined || (esTexto(v) && RE_ID_USO.test(v));
const RE_HUELLA = /^[0-9a-f]{16}$/;
/** Un mensaje guardado lleva su ficha de union y NUNCA su cuerpo: uno con `texto`, `resumen` o `largo` invalida el estado. */
const fichaValida = (m) => esTexto(m.clave) && RE_HUELLA.test(m.clave)
  && !Object.hasOwn(m, 'texto') && !Object.hasOwn(m, 'resumen') && !Object.hasOwn(m, 'largo')
  && (m.entrante ? Array.isArray(m.prefijos) && m.prefijos.every((h) => esTexto(h) && RE_HUELLA.test(h)) : !Object.hasOwn(m, 'prefijos'));
const mensajeValido = (m) => esObjeto(m) && esNumero(m.ms) && fichaValida(m) && typeof m.entrante === 'boolean' && esTexto(m.sesion)
  && direccionOpcional(m.deDireccion) && direccionOpcional(m.paraDireccion) && sesionOpcional(m.paraSesion) && idUsoOpcional(m.idUso);
const llamadaValida = (l) => esObjeto(l) && esNumero(l.ms) && esTexto(l.para) && esTexto(l.herramienta) && nuloOTexto(l.objetivo) && nuloOTexto(l.detalle);
const archivoValido = (a) => esObjeto(a) && Number.isSafeInteger(a.desplazamiento) && a.desplazamiento >= 0
  && (a.ino === null || a.ino === undefined || esNumero(a.ino)) && (a.mtimeMs === null || a.mtimeMs === undefined || esNumero(a.mtimeMs));

/** La forma interna completa del estado ya leido del JSON. */
function formaValida(o) {
  return Object.values(o.archivos).every(archivoValido) && Object.values(o.sesiones).every(sesionValida)
    && o.mensajes.every(mensajeValido) && o.llamadas.every(llamadaValida) && Object.values(o.nombres).every(esTexto);
}

/**
 * JSON -> estado incremental; `null` si no tiene la forma o es de otra version. Con `detalle` en falso
 * (`--integracion-detalle no`) se descarta de las llamadas guardadas cualquier comando completo.
 */
function sesionesDeJson(texto, { detalle }) {
  let o;
  try {
    o = JSON.parse(texto);
  } catch {
    return null;
  }
  if (esObjeto(o) && o.version !== VERSION_SESIONES) process.stderr.write(`${AVISO_SESIONES_VERSION}\n`);
  if (!esObjeto(o) || o.version !== VERSION_SESIONES || !esObjeto(o.archivos) || !esObjeto(o.sesiones) || !Array.isArray(o.mensajes)) return null;
  if (!Array.isArray(o.llamadas) || !esObjeto(o.nombres) || !formaValida(o)) return null;
  const archivos = Object.fromEntries(Object.entries(o.archivos).map(([ruta, a]) => [ruta, { ...a, pendiente: Buffer.alloc(0) }]));
  const llamadas = detalle ? o.llamadas : o.llamadas.map((l) => ({ ...l, detalle: null }));
  const limpiado = !detalle && o.llamadas.some((l) => l.detalle !== null && l.detalle !== undefined);
  return { estado: { archivos, sesiones: o.sesiones, mensajes: o.mensajes, llamadas, nombres: o.nombres }, limpiado };
}

/**
 * Lee el estado incremental de las sesiones de `<estado>/sesiones.json`. Es solo un cache: ausente,
 * ilegible, de otra version o con otra forma, se empieza de cero.
 * @param {string} dir
 * @param {boolean} detalle el interruptor `--integracion-detalle`
 */
async function leerSesionesGuardadas(dir, detalle) {
  const { clave, nueva } = await cargarClaveUnion(dir);
  const inicial = clave === null ? estadoInicial() : congelar({ ...estadoInicial(), claveUnion: clave });
  const abierto = await abrirRegular(`${dir}/${ARCHIVO_SESIONES}`);
  if (!abierto.ok) return inicial;
  const { manejador, st } = abierto.valor;
  let valido = null;
  try {
    // Con clave nueva las huellas guardadas no sirven; con otra version o forma (p. ej. un v2 con texto) el archivo sobra.
    if (!nueva && st.size <= MAXIMO_SESIONES_BYTES) valido = sesionesDeJson(await manejador.readFile({ encoding: 'utf8' }), { detalle });
    if (st.size > MAXIMO_SESIONES_BYTES) process.stderr.write(`${AVISO_SESIONES_GRANDE}\n`);
  } catch {
    valido = null;
  } finally {
    await manejador.close().catch(() => {});
  }
  if (valido === null) {
    // Borrado ya, sin esperar al rename de la corrida: un texto viejo no sobrevive a un arranque que luego falle. `rm` no sigue enlaces.
    await fs.rm(`${dir}/${ARCHIVO_SESIONES}`, { force: true }).catch(() => {});
    return inicial;
  }
  const estado = clave === null ? valido.estado : congelar({ ...valido.estado, claveUnion: clave });
  // Con `no`, el detalle viejo sale del disco ya, antes de que la corrida pueda fallar.
  if (valido.limpiado) await guardarSesionesEn(dir, estado);
  return estado;
}

/** @returns {Promise<{ok: boolean}>} */
async function guardarSesionesEn(dir, estado) {
  try {
    const r = await escribirAtomico({ dir, nombre: ARCHIVO_SESIONES, contenido: sesionesAJson(estado), modo: 0o600 });
    return { ok: r.ok === true };
  } catch {
    return { ok: false };
  }
}

/**
 * Dependencias reales a partir de la configuracion.
 * @param {{config: Record<string, string>, validarFoto: Function, git: Function, registrar?: (linea: string) => void,
 *   execFile?: Function, rutaPlutil?: string, rutaLaunchctl?: string}} datos
 *   `registrar` (solo el residente) recibe las lineas fijas de las fuentes, que sin el van a stderr; si se da, tambien
 *   queda en `deps.registrar` para la lectura de sesiones. Sin el, las `deps` son las de siempre (`principal.mjs`).
 *   `execFile` (el real de `despliegues.mjs` por omision), `rutaPlutil` y `rutaLaunchctl` son para las programadas y el despliegue activo, y
 *   `estadisticas` (lstat por omision) para la hora de la carpeta activa; SOLO existen como argumentos de la funcion (las pruebas inyectan falsos); nunca vienen de la linea de comandos.
 *   `leerTokens(ahoraMs, {roles, estado})` (solo el residente, que crea el contador de `tokens.mjs`): el campo `tokens` de `monitor.json`; sin el (corrida de
 *   una vez), `tokens` es `null` («sin dato»): una corrida de una vez no tiene memoria donde acumular el mes.
 *   El lector de programadas se crea aqui, una vez por proceso: su cache de 60 s vive tanto como las `deps`.
 *   `config.salud008` (`--salud-008`, `null` si falta): la consulta de salud de 008 y su version guardada (`leerVersion008(ahoraMs)`); sin la opcion no hay red y da `null`.
 *   `pedirSalud` y `resolverSalud` son SOLO argumentos de la funcion (las pruebas inyectan falsos; nunca vienen de la linea de comandos).
 *   `config.nombreDueno` (`--nombre-dueno`, `null` si falta): `deps.limpiaNombre` (o `null`) y `deps.avisoSinNombre` (`limpiaNombre === null`); el aviso de log
 *   NO sale de aqui, sino del arranque del programa (`principal.mjs`, `residente.mjs`).
 */
export function dependenciasReales({ config, validarFoto, git, registrar, execFile = EXEC_REAL, rutaPlutil, rutaLaunchctl, estadisticas, leerTokens, pedirSalud, resolverSalud }) {
  const repos = {
    codigo: { ruta: config.repoCodigo, ref: REFERENCIAS.codigo },
    gestion: { ruta: config.repoGestion, ref: REFERENCIAS.gestion },
    odin: { ruta: config.odin, ref: REFERENCIAS.odin },
  };
  const avisar = registrar ?? registrarLinea;
  // `--nombre-dueno`: la limpieza se crea aqui, una vez; el literal NO queda en las `deps` (solo la clausura de `limpiar`).
  const limpiaNombre = crearLimpiaNombre(config.nombreDueno ?? null);
  const historial = crearHistorial({ dir: config.estado, registrar: avisar, limpia: limpiaNombre });
  const programadas = crearLectorProgramadas({ config, registrar: avisar, execFile, rutaPlutil, rutaLaunchctl });
  // La fecha de cada fila del TABLERO por blame de main de ODIN (monitor-6): se crea una vez por proceso; su memoria (una entrada, por punta de main) vive tanto como las `deps`.
  const fechasTablero = crearFechadorTablero({ git, repo: repos.odin, registrar: avisar });
  return {
    git,
    // `registrar: avisar`: si el lector omite algo (un repo, una consulta de carpeta o el asunto) queda UNA linea fija por lectura (`AVISO_COMMITS_EN_PARTE`), sin repo, ruta ni texto.
    leerCommits: crearLectorGit({ git, repos, registrar: avisar }),
    // El ultimo commit de main por carpeta, sin ventana, solo para la etapa del monitor; se crea una vez por proceso: su memoria por punta de main vive tanto como las `deps`.
    leerUltimosCommits: crearUltimosCommits({ git, repo: repos.codigo }),
    validarFoto,
    // La marca de decision de la BANDEJA (`--marca-decide`): la consume el monitor; nunca se registra ni se imprime.
    marcaDecide: config.marcaDecide ?? null,
    // El nombre del dueno (`--nombre-dueno`): `limpiaNombre` lo saca de lo que se sirve; `avisoSinNombre` (`true` siempre que no
    // haya limpieza: opcion ausente, o una configuracion a mano con la clave ausente o un literal invalido) pasa la foto NOMINAL a ATENCION (`compuerta.mjs`).
    limpiaNombre,
    avisoSinNombre: limpiaNombre === null,
    cacheHistorial: new Map(),
    ...(registrar === undefined ? {} : { registrar }),
    leerDespliegues: () => leerDespliegues({ ejecutables: config.ejecutables, plistWeb: config.plistWeb, registrar: registrar ?? registrarLinea }),
    // El despliegue ACTIVO de [009] (la carpeta del plist del recolector en `--launchd`), solo para la etapa del monitor; se crea una vez por proceso: guarda su lectura 60 s.
    leerDespliegueActivo: crearLectorDespliegueActivo({ launchd: config.launchd, ejecutables: config.ejecutables, estadisticas, execFile, rutaPlutil, registrar: registrar ?? registrarLinea }),
    leerEstadoSesiones: () => leerSesionesGuardadas(config.estado, config.integracionDetalle === true),
    guardarSesiones: (estado) => guardarSesionesEn(config.estado, estado),
    entregar: (bytes) => entregar({ dir: config.entrega, bytes }),
    guardarEstado: (estado) => guardarEstado({ dir: config.estado, estado }),
    // Monitor de trabajo (despues de la foto): su entrega, su historial, el TABLERO y las programadas opcionales.
    entregarMonitor: (bytes) => entregar({ dir: config.entrega, bytes, nombre: 'monitor.json' }),
    guardarHistorial: historial.guardar,
    leerTablero: (ahoraMs, contexto) => leerTableroOpcional(config, avisar, ahoraMs, fechasTablero, contexto?.punta ?? null),
    leerProgramadas: (ahoraMs) => programadas.leer(ahoraMs),
    leerVersion008: crearLeerVersion008({ config, avisar, pedirSalud, resolverSalud }),
    ...(typeof leerTokens === 'function' ? { leerTokens } : {}),
  };
}

/** La version de 008 (`--salud-008`): `{version, desplegadoMs}` o `null`. Sin la opcion no se crea nada que toque la red. */
function crearLeerVersion008({ config, avisar, pedirSalud, resolverSalud }) {
  if (typeof config.salud008 !== 'string') return async () => null;
  const salud = crearSalud008({ url: config.salud008, pedir: pedirSalud, resolver: resolverSalud, registrar: avisar });
  const version = crearVersion008({ dir: config.estado, salud, registrar: avisar });
  return (ahoraMs, confirmacion) => version.leer(ahoraMs, confirmacion);
}

const AVISO_TABLERO = 'aviso: tablero no disponible';

/**
 * El TABLERO solo se lee con `--tablero`; si no se puede leer, el monitor sigue sin su lista y queda una linea fija. La `fecha` de cada fila sale del blame de main de ODIN
 * (`fecha-tablero.mjs`; `punta` es la de main que la corrida ya leyo, si la hay); si el blame falla, queda la de la celda y el aviso fijo del fechador.
 */
async function leerTableroOpcional(config, avisar, ahoraMs, fechasTablero, punta) {
  if (typeof config.tablero !== 'string') return ok([]);
  // `registrar: avisar`: si un tope del parser recorta el TABLERO queda UNA linea fija (`AVISO_TABLERO_TOPE`), sin textos.
  const r = await leerTablero({ archivo: config.tablero, ahoraMs, registrar: avisar, fechar: (filas, { mtimeMs }) => fechasTablero.fechar(filas, { ahoraMs, mtimeMs, punta }) });
  if (r.ok !== true) avisar(AVISO_TABLERO);
  return r;
}

/**
 * El Monitor de trabajo: corre DESPUES de la foto y nunca cambia su salida. Una falla deja la linea fija
 * `aviso: monitor no entregado · paso N · CODIGO` (sin ningun valor) y nada mas. Sin `deps.entregarMonitor` no corre.
 */
async function correrMonitor({ leidos, ahoraMs, deps }) {
  if (typeof deps.entregarMonitor !== 'function') return;
  try {
    const m = await compuertaMonitor({ leidos, ahoraMs, deps });
    if (!m.ok) (deps.registrar ?? registrarLinea)(`aviso: monitor no entregado · paso ${m.paso} · ${m.codigo}`);
  } catch {
    // ni el aviso ni el monitor pueden cambiar la salida de la foto
  }
}

const fallaDe = (paso, codigo, salida) => Object.freeze({ ok: false, paso, codigo, salida });

/**
 * @param {{config: Record<string, string>, ahoraMs: number, deps: object, registro?: ReadonlyArray<{nombre: string, leer: Function}>}} datos
 *   `registro` es opcional: el residente pasa el suyo, con memoria por fuente (`memoria-fuentes.mjs`).
 * @returns {Promise<Readonly<{ok: true, valor: true}|{ok: false, paso: number, codigo: string, salida: number}>>}
 */
export async function recolectar({ config, ahoraMs, deps, registro }) {
  if (!fechaValida(ahoraMs)) return fallaDe(1, 'FUENTE', SALIDAS.RELOJ);
  try {
    const leidas = await leerFuentes({ config, deps, ahoraMs, registro });
    if (!leidas.ok) return fallaDe(1, 'FUENTE', leidas.salida);
    const r = await compuerta({ leidos: leidas.valor, ahoraMs, deps });
    if (!r.ok) return r;
    await correrMonitor({ leidos: leidas.valor, ahoraMs, deps });
    return ok(true);
  } catch {
    return fallaDe(1, 'CAIDA', salidaCaida(1));
  }
}
