/**
 * `monitor.json` (contrato `monitor-4`, MONITOR-CONTRATO.md): derivacion PURA, sin disco ni reloj, de lo que ya leyo
 * la corrida (`leidos`) y de las filas del TABLERO opcional. No amplia `cerebro-2` ni toca la foto.
 *
 * Que sale: las filas de proyecto (los cinco de desarrollo siempre; el resto, del TABLERO) con estado, etapa y su
 * origen y la linea «ahora»; cuatro contadores; el estado del CEO IDC; la tira de eventos de 24 h (a lo sumo 300) y
 * el pulso de 48 intervalos de 30 s; y las tareas programadas (de la app y de launchd, `monitor-programadas.mjs`),
 * que vienen ya leidas por `programadas.mjs` y van en `null` («sin dato») si no hay fuente o una fuente no se pudo leer.
 * Nunca el cuerpo de un mensaje, un sha, una ruta ni un id de sesion. Todo texto pasa por `enmascararTexto`.
 *
 * [008]: su objetivo es siempre null y su titulo de proyecto es fijo; los titulos de eventos y mensajes de 008 o de
 * los roles de Inversiones no salen. El contador DECIDE cuenta los items abiertos de la BANDEJA que llevan la marca
 * dada por `--marca-decide`; sin marca es `null` («sin dato»), nunca 0.
 * Tambien devuelve `historial`: los eventos de 24 h con su hora exacta para el almacen de 30 dias.
 */
import { estadoRol, productoDeCarpeta } from './derivar.mjs';
import { etapaDe, PROYECTO_DE_PRODUCTO } from './monitor-etapas.mjs';
import { derivarEventos, titulo, nombreDeRol } from './monitor-eventos.mjs';
import { esHerramientaAhora, esObjetivoPublico, HERRAMIENTA_OTRA } from '../sitio/esquema/herramientas.mjs';
import { eventosDeAlertas } from './monitor-alertas.mjs';
import { congelar } from './resultado.mjs';
import { ACTIVO_MS, MINUTO_MS } from './constantes.mjs';
import { MONITOR_VERSION, FAMILIAS_AHORA, MONITOR_PROYECTOS_MAX, MONITOR_ENTERO_MAX, LISTAS_MONITOR, PROYECTO_RESERVADO } from '../sitio/esquema/monitor-esquema.mjs';
import { generada } from './tiempo.mjs';
import { RE_ETIQUETA_INV } from './etiqueta-inv.mjs';
import { derivarProgramadas, PROGRAMADAS_SIN_DATO } from './monitor-programadas.mjs';

const ORDEN_ESTADO = congelar(['EN_PAUSA', 'ACTIVO', 'TRABAJANDO']);
const TITULO_FIJO = congelar({ '002': 'Protección Infantil', '006': 'BI', '007': 'piweb', '008': 'Inversiones', '009': 'Cerebro IDC' });
const PREFIJO_AREA = congelar({ IDC: 'i', CGR: 'c', INV: 'v' });
const RE_NUMERO = /^\[([0-9]{3})\]$/;

const enteroAcotado = (n) => Math.min(Math.max(n, 0), MONITOR_ENTERO_MAX);

/** Los commits de un proyecto: del repo de codigo, de su carpeta, sin los auto-sync. */
const commitsDe = (commits, proyecto) => commits.filter((c) => c.repo === 'codigo' && c.autoSync !== true
  && PROYECTO_DE_PRODUCTO[productoDeCarpeta(c.carpeta)] === proyecto);

/** @returns {'TRABAJANDO'|'ACTIVO'|'EN_PAUSA'} del rol mas activo; sin rol activo pero con commits de 24 h, ACTIVO */
function estadoDe(registros, commits, ahoraMs) {
  const delRol = registros.map((r) => estadoRol(r.ms, ahoraMs)).reduce((a, e) => (ORDEN_ESTADO.indexOf(e) > ORDEN_ESTADO.indexOf(a) ? e : a), 'EN_PAUSA');
  return delRol === 'EN_PAUSA' && commits.length > 0 ? 'ACTIVO' : delRol;
}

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

/** Una fila de proyecto de desarrollo: lo observado (estado, etapa, agentes, ahora) sobre los datos de su fila del TABLERO. */
function filaDeDesarrollo(id, fila, { leidos, despliegues, ahoraMs }) {
  const registros = leidos.sesiones.registros.filter((r) => r.proyecto === id);
  const estado = estadoDe(registros, commitsDe(leidos.commits.commits, id), ahoraMs);
  const { etapa, origen } = etapaDe({ proyecto: id, registros: leidos.sesiones.registros, commits: leidos.commits.commits, despliegues, ahoraMs });
  return {
    id,
    codigo: `[${id}]`,
    area: 'IDC',
    titulo: id === PROYECTO_RESERVADO ? TITULO_FIJO[id] : (titulo(fila?.titulo ?? '') ?? TITULO_FIJO[id]),
    estado: estado === 'EN_PAUSA' ? 'EN_PAUSA' : 'EN_CURSO',
    fecha: fila?.fecha ?? null,
    agentes: registros.filter((r) => estadoRol(r.ms, ahoraMs) !== 'EN_PAUSA').length,
    etapa: { valor: etapa === 'SIN_DATO' ? null : etapa, origen },
    ahora: lineaAhora(registros, id, ahoraMs),
    _estadoRol: estado,
  };
}

/** Lista blanca de areas: IDC lleva su titulo, INV su categoria cerrada y CUALQUIER otra area (CGR u otra nueva) `null`. */
function tituloDeFila(fila) {
  if (fila.area === 'INV') return RE_ETIQUETA_INV.test(fila.titulo) ? fila.titulo : TITULO_FIJO[PROYECTO_RESERVADO];
  return fila.area === 'IDC' ? titulo(fila.titulo) : null;
}

/** Una fila que no es de desarrollo: solo lo que dice el TABLERO; sin etapa ni linea «ahora». */
function filaDelTablero(fila, n) {
  const numero = RE_NUMERO.exec(fila.codigo);
  return {
    id: numero === null ? `${PREFIJO_AREA[fila.area] ?? 'x'}${n}` : numero[1],
    codigo: fila.area === 'INV' ? '' : fila.codigo, // el codigo de una fila INV no sale: solo el id v<n>
    area: fila.area,
    titulo: tituloDeFila(fila),
    estado: fila.estado,
    fecha: fila.fecha,
    agentes: 0,
    etapa: { valor: null, origen: 'sin_dato' },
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
 * @param {{leidos: Record<string, any>, tablero?: ReadonlyArray<object>, programadas?: object, marcaDecide?: {lleva: (titulo: unknown) => boolean}|null, ahoraMs: number}} datos
 *   `programadas` tiene la forma que documenta `monitor-programadas.mjs` (por omision, sin dato); `marcaDecide` es lo que da
 *   `crearMarcaDecide` (`marca-decide.mjs`), o `null` (por omision): sin marca no hay contador DECIDE ni eventos DECISION;
 *   `tokens` es el campo ya armado por `tokens.mjs` (cifras, «calculando» o `null` = sin dato, por omision); aqui solo se pone
 * @returns {{monitor: object, historial: object[]}} `monitor.json` armado y congelado y los eventos del historial; validar y entregar es de `compuerta-monitor.mjs`
 */
export function derivarMonitor({ leidos, tablero = [], programadas = PROGRAMADAS_SIN_DATO, marcaDecide = null, tokens = null, ahoraMs }) {
  const marca = typeof marcaDecide?.lleva === 'function' ? marcaDecide : null;
  const despliegues = leidos.despliegues ?? [];
  const filaDe = (id) => tablero.find((f) => f.codigo === `[${id}]`) ?? null;
  const desarrollo = LISTAS_MONITOR.proyecto.map((id) => filaDeDesarrollo(id, filaDe(id), { leidos, despliegues, ahoraMs }));
  const proyectos = [...desarrollo.map(({ _estadoRol, ...fila }) => fila), ...otrasFilas(tablero)].slice(0, MONITOR_PROYECTOS_MAX);
  const derivados = derivarEventos({ leidos, despliegues, marcaDecide: marca, ahoraMs });
  const { historial, pulso } = derivados;
  // Las alertas de consumo anormal (monitor-4) entran a la lista de eventos, la mas reciente primero y con el mismo tope de 300.
  const eventos = eventosDeAlertas(tokens, derivados.eventos, ahoraMs);
  return {
    monitor: congelar({
      esquema: MONITOR_VERSION,
      generado: generada(ahoraMs),
      contadores: {
        trabajando: desarrollo.filter((p) => p._estadoRol === 'TRABAJANDO').length,
        en_revision: desarrollo.filter((p) => p.etapa.valor === 'REVISION').length,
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
