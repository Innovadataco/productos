/**
 * `monitor.json` (contrato `monitor-6`, MONITOR-CONTRATO.md): derivacion PURA, sin disco ni reloj, de lo que ya leyo
 * la corrida (`leidos`) y de las filas del TABLERO opcional. No amplia `cerebro-2` ni toca la foto.
 *
 * Que sale: las filas de proyecto (los seis de desarrollo siempre: 002, 006, 007, 008, 009 y 010 Vigia Social; el resto, del TABLERO) con estado, etapa y su
 * origen (con su antiguedad en minutos), hito, version (solo [008]) y la linea «ahora»; los contadores (`trabajando` cuenta los roles
 * con actividad de menos de 2 min y `trabajando_roles` los nombra); el estado del CEO IDC; la tira de eventos de 24 h (a lo sumo 300) y
 * el pulso de 48 intervalos de 30 s; y las tareas programadas (de la app y de launchd, `monitor-programadas.mjs`),
 * que vienen ya leidas por `programadas.mjs` y van en `null` («sin dato») si no hay fuente o una fuente no se pudo leer.
 * El ESTADO de una fila de desarrollo lo da la fila del TABLERO cuando existe (EN_CURSO, ESPERA, EN_PAUSA, CERRADO); la actividad (sesiones de la ultima hora, commits de 24 h)
 * es solo el respaldo si no hay TABLERO o no esta la fila, y sigue alimentando «ahora», `agentes` y los contadores. La ETAPA mira ademas el ultimo commit de main por carpeta, sin ventana,
 * y el «ultimo despliegue» de [009] es el ACTIVO (la carpeta del plist del recolector, `despliegueActivo`), no el mas nuevo de `leidos.despliegues`: sin el, [009] queda sin despliegue.
 * [010] Vigia Social no tiene despliegue ni producto en la foto: su etapa es SIN_DATO hasta su primer commit en main y despues INTEGRA. Sus commits de 24 h SALEN en la tira de eventos y en el historial
 * (COMMIT «010», sin titulo ni rol: el asunto no sale) pero NO en el pulso ni en los despliegues (`monitor-eventos.mjs`).
 * monitor-6: cada fila de desarrollo lleva ademas `dueno` (del mapa fijo `DUENO_DE_PROYECTO`, nunca del TABLERO), `fase` y `siguiente` (rearmados por `fuente-tablero.mjs` con formas cerradas
 * a partir del COMIENZO de las celdas Estado y Proximo hito; lo demas de la celda no sale). Las demas filas (otras del TABLERO, INV) llevan los tres en null. Con etapa SIN_DATO y una `fase`, el dato
 * queda en la fila (la pagina muestra la fase en lugar de «SIN DATO»); la etapa no se inventa. `fecha` es la que dejo `fecha-tablero.mjs` (blame de main de ODIN; sin blame, la de la celda).
 * Nunca el cuerpo de un mensaje, un sha, una ruta ni un id de sesion. Todo texto pasa por `enmascararTexto`.
 *
 * [008]: su objetivo es siempre null y su titulo de proyecto es fijo; los titulos de eventos y mensajes de 008 o de
 * los roles de Inversiones no salen. El contador DECIDE cuenta los items abiertos de la BANDEJA que llevan la marca
 * dada por `--marca-decide`; sin marca es `null` («sin dato»), nunca 0.
 * Tambien devuelve `historial`: los eventos de 24 h con su hora exacta para el almacen de 30 dias.
 */
import { estadoRol } from './derivar.mjs';
import { etapaDe, enRevisionVigente, commitsDeProyecto } from './monitor-etapas.mjs';
import { derivarEventos, titulo, nombreDeRol } from './monitor-eventos.mjs';
import { esHerramientaAhora, esObjetivoPublico, HERRAMIENTA_OTRA } from '../sitio/esquema/herramientas.mjs';
import { eventosDeAlertas } from './monitor-alertas.mjs';
import { congelar } from './resultado.mjs';
import { ACTIVO_MS, MINUTO_MS, ROLES, NOMBRE_ROL } from './constantes.mjs';
import {
  TITULO_FIJO, MONITOR_VERSION, FAMILIAS_AHORA, MONITOR_PROYECTOS_MAX, MONITOR_ENTERO_MAX, MONITOR_TRABAJANDO_ROLES_MAX,
  ETAPA_VIGENTE_MIN, RE_VERSION_CORTA, LISTAS_MONITOR, PROYECTO_RESERVADO, DUENO_DE_PROYECTO, RE_FASE, RE_SIGUIENTE,
} from '../sitio/esquema/monitor-esquema.mjs';
import { generada } from './tiempo.mjs';
import { RE_ETIQUETA_INV } from './etiqueta-inv.mjs';
import { derivarProgramadas, PROGRAMADAS_SIN_DATO } from './monitor-programadas.mjs';

const ORDEN_ESTADO = congelar(['EN_PAUSA', 'ACTIVO', 'TRABAJANDO']);
const PREFIJO_AREA = congelar({ IDC: 'i', CGR: 'c', INV: 'v' });
const RE_NUMERO = /^\[([0-9]{3})\]$/;

const enteroAcotado = (n) => Math.min(Math.max(n, 0), MONITOR_ENTERO_MAX);

/** El producto con el que se atribuye el despliegue de [008] (el de `PROYECTO_DE_PRODUCTO`). */
const PRODUCTO_008 = 'inversiones';
/** El producto con el que se atribuye el despliegue activo (el de `PROYECTO_DE_PRODUCTO` de [009]). */
const PRODUCTO_009 = 'cerebro';
const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const SIN_VERSION_008 = congelar({ version: null, desplegadoMs: null });
const SIN_ETAPA = congelar({ valor: null, origen: 'sin_dato', hace_min: null });

/**
 * Los roles con actividad de menos de 2 min, sin repetir (un rol en dos proyectos cuenta una vez), en el orden de `ROLES`:
 * la actividad de cada rol y la de sus registros por proyecto.
 */
function rolesTrabajando(leidos, ahoraMs) {
  const actividad = leidos.sesiones.actividad ?? {};
  const activos = new Set(leidos.sesiones.registros.filter((r) => estadoRol(r.ms, ahoraMs) === 'TRABAJANDO').map((r) => r.rol));
  return ROLES.filter((rol) => activos.has(rol) || estadoRol(actividad[rol], ahoraMs) === 'TRABAJANDO');
}

/** @returns {string|null} el valor si es un texto con la forma cerrada `re` (anclada); si no, `null` */
const formaCerrada = (valor, re) => (typeof valor === 'string' && re.test(valor) ? valor : null);

/** La version corta de [008] (12 hex) que da la salud; si no tiene esa forma, `null`. */
const versionCorta = (v) => (typeof v === 'string' && RE_VERSION_CORTA.test(v) ? v : null);

/** La etapa con su antiguedad en minutos enteros (nunca negativa); sin senal, sin dato y `hace_min` null. */
const etapaConEdad = ({ etapa, origen, edadMs }) => (etapa === 'SIN_DATO' || edadMs === null
  ? SIN_ETAPA
  : { valor: etapa, origen, hace_min: enteroAcotado(Math.floor(edadMs / MINUTO_MS)) });

/** @returns {'TRABAJANDO'|'ACTIVO'|'EN_PAUSA'} del rol mas activo; sin rol activo pero con commits de 24 h, ACTIVO. Solo es el RESPALDO del estado de una fila de desarrollo (`estadoDeFila`). */
function estadoDe(registros, commits, ahoraMs) {
  const delRol = registros.map((r) => estadoRol(r.ms, ahoraMs)).reduce((a, e) => (ORDEN_ESTADO.indexOf(e) > ORDEN_ESTADO.indexOf(a) ? e : a), 'EN_PAUSA');
  return delRol === 'EN_PAUSA' && commits.length > 0 ? 'ACTIVO' : delRol;
}

const ESTADOS_TABLERO = congelar(new Set(LISTAS_MONITOR.estado_proyecto));

/**
 * El estado de una fila de desarrollo: MANDA la fila del TABLERO (EN_CURSO, ESPERA, EN_PAUSA o CERRADO) cuando existe y trae un estado de la lista cerrada;
 * la regla de actividad (sesion de la ultima hora o commit de 24 h) es solo el respaldo si no hay TABLERO o no esta la fila. La actividad sigue
 * alimentando «ahora», `agentes` y los contadores, pero no mueve este estado: una sesion activa no saca de pausa a lo que el TABLERO pone EN_PAUSA.
 */
const estadoDeFila = (fila, actividad) => (typeof fila?.estado === 'string' && ESTADOS_TABLERO.has(fila.estado) ? fila.estado : (actividad === 'EN_PAUSA' ? 'EN_PAUSA' : 'EN_CURSO'));

/** La linea «ahora» del rol con la llamada mas reciente dentro de 60 min, o `null`; el objetivo de [008] es siempre null. */
function lineaAhora(registros, proyecto, ahoraMs) {
  const vigentes = registros.filter((r) => r.ahora !== null && ahoraMs - r.ahora.ms <= ACTIVO_MS);
  const ultimo = vigentes.reduce((a, r) => (a === null || r.ahora.ms > a.ahora.ms ? r : a), null);
  if (ultimo === null) return null;
  // Se sirve sin login: el objetivo es un numero o un subagente de ECC, y la herramienta, de lista cerrada; todo lo demas sale `null` u `otra`.
  const objetivo = proyecto === PROYECTO_RESERVADO || !esObjetivoPublico(ultimo.ahora.objetivo) ? null : ultimo.ahora.objetivo;
  return {
    rol: nombreDeRol(ultimo.rol),
    herramienta: esHerramientaAhora(ultimo.ahora.herramienta, FAMILIAS_AHORA) ? ultimo.ahora.herramienta : HERRAMIENTA_OTRA,
    objetivo,
    origen: 'dato',
  };
}

/** Una fila de proyecto de desarrollo: lo observado (estado, etapa, agentes, ahora) sobre los datos de su fila del TABLERO, y si cuenta como «en revision» (conducta de siempre, separada de la etapa). */
function filaDeDesarrollo(id, fila, { leidos, ultimosCommits, despliegues, paraEtapa, version008, ahoraMs }) {
  const registros = leidos.sesiones.registros.filter((r) => r.proyecto === id);
  const actividad = estadoDe(registros, commitsDeProyecto(leidos.commits.commits, id), ahoraMs);
  // La etapa mira ademas el ULTIMO commit de main por carpeta, sin ventana (solo ella: el contador `en_revision`, los eventos y la foto siguen con los commits de 24 h).
  // El despliegue de la etapa es el ACTIVO de [009] y el de la salud de [008] (`paraEtapa`); el contador `en_revision` sigue con la lista de despliegues de siempre (`despliegues`).
  const etapa = etapaDe({ proyecto: id, commits: [...leidos.commits.commits, ...ultimosCommits], despliegues: paraEtapa, ahoraMs });
  // «En revision» vigente (conducta de la base (#1176)): la senal mas reciente entre sesiones, commits y despliegues es REVISION y tiene a lo sumo `ETAPA_VIGENTE_MIN` min, en ms. No toca la etapa.
  const enRevision = enRevisionVigente({ proyecto: id, registros: leidos.sesiones.registros, commits: leidos.commits.commits, despliegues, ahoraMs }, ETAPA_VIGENTE_MIN * MINUTO_MS);
  const filaMonitor = {
    id,
    codigo: `[${id}]`,
    area: 'IDC',
    titulo: TITULO_FIJO[id],
    estado: estadoDeFila(fila, actividad),
    fecha: fila?.fecha ?? null,
    hito: fila?.hito ?? null,
    version: id === PROYECTO_RESERVADO ? versionCorta(version008.version) : null, // solo [008]; la da la salud (el TABLERO no trae 12 hex)
    dueno: DUENO_DE_PROYECTO[id] ?? null, // monitor-6: del mapa fijo en codigo, nunca del TABLERO
    fase: formaCerrada(fila?.fase, RE_FASE), // monitor-6: ya rearmada por el parser; aqui se vuelve a exigir la forma (una fila armada a mano no puede colar texto)
    siguiente: formaCerrada(fila?.siguiente, RE_SIGUIENTE),
    agentes: registros.filter((r) => estadoRol(r.ms, ahoraMs) !== 'EN_PAUSA').length,
    etapa: etapaConEdad(etapa),
    ahora: lineaAhora(registros, id, ahoraMs),
  };
  return { fila: filaMonitor, enRevision };
}

/** Lista blanca: INV lleva su categoria cerrada, IDC el titulo fijo de su codigo (uno fuera de la lista, `null`) y CUALQUIER otra area `null`; el TABLERO no pone titulos. */
function tituloDeFila(fila) {
  if (fila.area === 'INV') return RE_ETIQUETA_INV.test(fila.titulo) ? fila.titulo : TITULO_FIJO[PROYECTO_RESERVADO];
  const numero = RE_NUMERO.exec(fila.codigo);
  return fila.area === 'IDC' && numero !== null ? (TITULO_FIJO[numero[1]] ?? null) : null;
}

/** Una fila que no es de desarrollo: solo lo que dice el TABLERO; sin etapa ni linea «ahora». */
function filaDelTablero(fila, n) {
  const numero = RE_NUMERO.exec(fila.codigo);
  return {
    id: numero === null || fila.area === 'INV' ? `${PREFIJO_AREA[fila.area] ?? 'x'}${n}` : numero[1], // una fila INV nunca publica su [ddd]
    codigo: fila.area === 'INV' || numero === null ? '' : fila.codigo, // solo sale un codigo `[ddd]`; el de una fila INV no sale: solo el id v<n>
    area: fila.area,
    titulo: tituloDeFila(fila),
    estado: fila.estado,
    fecha: fila.area === 'INV' ? null : fila.fecha, // una fila INV no publica fechas: son planes privados (B-5)
    hito: fila.area === 'INV' ? null : (fila.hito ?? null),
    version: null,
    dueno: null, // monitor-6: solo las filas de desarrollo llevan dueno, fase y siguiente
    fase: null,
    siguiente: null,
    agentes: 0,
    etapa: SIN_ETAPA,
    ahora: null,
  };
}

/** Las demas filas del TABLERO: sin las de desarrollo ni las que nombran a [008]; sus ids por area. */
function otrasFilas(tablero) {
  const dev = new Set(LISTAS_MONITOR.proyecto.map((p) => `[${p}]`));
  const porArea = {};
  const usadas = new Set(LISTAS_MONITOR.proyecto);
  const filas = [];
  for (const fila of tablero.filter((f) => !dev.has(f.codigo) && (f.area === 'INV' || titulo(f.titulo) !== null))) {
    porArea[fila.area] = (porArea[fila.area] ?? 0) + 1;
    const f = filaDelTablero(fila, porArea[fila.area]);
    if (!usadas.has(f.id)) { usadas.add(f.id); filas.push(f); }
  }
  return filas;
}

/** El despliegue de [008] que da la salud (dato), como un despliegue mas atribuido a Inversiones; solo para la etapa, nunca para la foto ni los eventos. */
const despliegue008 = ({ desplegadoMs }) => (typeof desplegadoMs === 'number' && Number.isFinite(desplegadoMs) ? [{ ms: desplegadoMs, producto: PRODUCTO_008 }] : []);

/** El despliegue ACTIVO de [009] (la carpeta del plist del recolector), atribuido a Cerebro; solo para la etapa. Una forma que no es `{ms}` de un instante valido es «sin dato». */
const despliegueActivo009 = (activo) => (esObjeto(activo) && Number.isSafeInteger(activo.ms) && activo.ms > 0 ? [{ ms: activo.ms, producto: PRODUCTO_009 }] : []);

/** Los items abiertos de la BANDEJA que llevan la marca dada (se mira el titulo CRUDO), o `null` («sin dato») si no hay marca. */
const decideDe = (bandeja, marca) => (marca === null ? null : enteroAcotado(bandeja.filter((i) => marca.lleva(i.titulo)).length));

/** El CEO IDC: TRABAJANDO si hizo algo hace menos de 2 min; ESPERANDO si tiene items abiertos; si no, sin dato. */
function ceoIdc(leidos, ahoraMs) {
  const abiertos = leidos.bandeja.filter((i) => i.para === 'ceo_idc').length;
  const ultimo = leidos.historial.filter((h) => h.para === 'ceo_idc').reduce((a, h) => Math.max(a, h.ms), 0);
  const actividad = leidos.sesiones.actividad?.ceo_idc ?? 0;
  const estado = estadoRol(actividad, ahoraMs) === 'TRABAJANDO' ? 'TRABAJANDO' : (abiertos > 0 ? 'ESPERANDO' : 'SIN_DATO');
  return {
    estado,
    origen: estado === 'SIN_DATO' ? 'sin_dato' : 'dato',
    ultimo_item_bandeja_hace_min: ultimo > 0 && ultimo <= ahoraMs ? Math.floor((ahoraMs - ultimo) / MINUTO_MS) : null,
    abiertos: enteroAcotado(abiertos),
  };
}

/**
 * @param {{leidos: Record<string, any>, tablero?: ReadonlyArray<object>, programadas?: object, marcaDecide?: {lleva: (titulo: unknown) => boolean}|null, version008?: {version: string|null, desplegadoMs: number|null}|null, ahoraMs: number}} datos
 *   `version008` (null por omision: [008] sin version ni despliegue) es lo que arma `version-008.mjs`: la version corta de 12 hex va a la fila 008 y,
 *   si `desplegadoMs` no es null, es la senal DESPLIEGUE (dato) de [008]; no entra a `leidos.despliegues`, que alimenta la foto y los eventos;
 *   `programadas` tiene la forma que documenta `monitor-programadas.mjs` (por omision, sin dato); `marcaDecide` es lo que da
 *   `crearMarcaDecide` (`marca-decide.mjs`), o `null` (por omision): sin marca no hay contador DECIDE ni eventos DECISION;
 *   `ultimosCommits` (null por omision) es la lista del ULTIMO commit de main por carpeta, sin ventana (`ultimos-commits.mjs`): alimenta SOLO la etapa; sin ella, la etapa sale de los commits de 24 h;
 *   `despliegueActivo` (null por omision) es `{ms, ...}` de la carpeta ACTIVA de [009] (`despliegues.mjs`, `leerDespliegueActivo`): alimenta SOLO la etapa de [009]; sin el (null, ausente o de otra forma) [009] queda sin despliegue, nunca con el mas nuevo de `leidos.despliegues`, que sigue alimentando los eventos y el contador `en_revision`;
 *   `tokens` es el campo ya armado por `tokens.mjs` (cifras, «calculando» o `null` = sin dato, por omision); aqui solo se pone
 * @returns {{monitor: object, historial: object[]}} `monitor.json` armado y congelado y los eventos del historial; validar y entregar es de `compuerta-monitor.mjs`
 */
export function derivarMonitor({ leidos, tablero = [], programadas = PROGRAMADAS_SIN_DATO, marcaDecide = null, tokens = null, version008 = null, ultimosCommits = null, despliegueActivo = null, ahoraMs }) {
  const marca = typeof marcaDecide?.lleva === 'function' ? marcaDecide : null;
  const despliegues = leidos.despliegues ?? [];
  const salud = version008 ?? SIN_VERSION_008;
  const paraContador = [...despliegues, ...despliegue008(salud)];
  const paraEtapa = [...despliegueActivo009(despliegueActivo), ...despliegue008(salud)];
  const filaDe = (id) => tablero.find((f) => f.codigo === `[${id}]` && f.area !== 'INV') ?? null; // una fila INV no presta su fecha ni su hito a la fila de desarrollo (B-5)
  const ultimos = Array.isArray(ultimosCommits) ? ultimosCommits.filter((c) => c !== null && typeof c === 'object') : [];
  const calculadas = LISTAS_MONITOR.proyecto.map((id) => filaDeDesarrollo(id, filaDe(id), { leidos, ultimosCommits: ultimos, despliegues: paraContador, paraEtapa, version008: salud, ahoraMs }));
  const desarrollo = calculadas.map((c) => c.fila);
  const proyectos = [...desarrollo, ...otrasFilas(tablero)].slice(0, MONITOR_PROYECTOS_MAX);
  const roles = rolesTrabajando(leidos, ahoraMs);
  const derivados = derivarEventos({ leidos, despliegues, marcaDecide: marca, ahoraMs });
  const { historial, pulso } = derivados;
  // Las alertas de consumo anormal (monitor-4) entran a la lista de eventos, la mas reciente primero y con el mismo tope de 300.
  const eventos = eventosDeAlertas(tokens, derivados.eventos, ahoraMs);
  return {
    monitor: congelar({
      esquema: MONITOR_VERSION,
      generado: generada(ahoraMs),
      contadores: {
        trabajando: roles.length,
        trabajando_roles: roles.slice(0, MONITOR_TRABAJANDO_ROLES_MAX).map((rol) => NOMBRE_ROL[rol]),
        en_revision: calculadas.filter((c) => c.enRevision).length,
        decide_direccion: decideDe(leidos.bandeja, marca),
        agentes: enteroAcotado(desarrollo.reduce((suma, p) => suma + p.agentes, 0)),
      },
      ceo_idc: ceoIdc(leidos, ahoraMs),
      proyectos,
      eventos,
      programadas: derivarProgramadas(programadas, ahoraMs),
      pulso,
      tokens: tokens ?? null,
    }),
    historial,
  };
}
