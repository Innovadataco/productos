/**
 * `programadas` de `monitor.json` (contrato `monitor-4`): derivacion PURA, sin disco ni reloj, de lo que leyeron
 * `fuente-programadas-app.mjs` (la app) y `fuente-launchd.mjs` (los plists `com.idc.*` y el codigo de `launchctl`).
 *
 * Forma de entrada (la que entrega `programadas.mjs`):
 *   `{app: [{displayName, cronExpression, enabled, lastRunAt}], launchd: {filas: [fila de leerPlistsIdc], estados: Map|null}}`
 *   donde `estados` va de la etiqueta (sin `com.idc.`) a su ultimo codigo de salida, o `null` si launchctl fallo.
 * Forma de salida: filas congeladas `{nombre, cron, activa, ultima, proxima, estado}`, sin mas claves (ni id), o `null`
 * («sin dato»): la entrada es `PROGRAMADAS_SIN_DATO` (no hay fuente configurada o una configurada no se pudo leer) o no es un
 * objeto. `[]` solo significa que se leyeron las fuentes y no hay tareas.
 *
 * App: el estado es OK si hay ultima corrida y, si no, SIN_DATO (no hay fuente de FALLO). La proxima solo existe
 * si esta activa y la expresion es valida. launchd: la ultima corrida no se observa (`ultima` null); un intervalo no
 * tiene ancla observable (`proxima` null); un calendario toma la menor de sus entradas, pero si UNA no se puede
 * calcular (trae a la vez dia y dia de la semana: launchd las exige juntas y cron las toma como O) la proxima es
 * `null` entera, porque la menor de las demas engañaria. Una tarea inactiva (deshabilitada o que launchctl no
 * tiene cargada) no tiene proxima, ni la que el plist trae con mas de 20 calendarios (`truncado`: se descartaron
 * entradas y la menor de las que quedan engañaria). Las que nombran a Inversiones o se quedan sin nombre no salen, y una fila que no valida se omite.
 */
import { parsearCron, proximaCorrida } from './cron.mjs';
import { generada } from './tiempo.mjs';
import { cortar } from './texto.mjs';
import { congelar } from './resultado.mjs';
import { enmascarar, nombraReservado } from './monitor-eventos.mjs';
import { MONITOR_PROGRAMADAS_MAX, MONITOR_TOPE_HERRAMIENTA } from '../sitio/esquema/monitor-esquema.mjs';
import { validarProgramada } from '../sitio/esquema/validar-monitor.mjs';
import { NOMBRES_PROGRAMADAS, esCronPublico } from '../sitio/esquema/herramientas.mjs';

/** «Sin dato»: lo que se usa si no hay fuentes configuradas o una fuente configurada no se pudo leer. Deriva `null`, nunca `[]`. */
export const PROGRAMADAS_SIN_DATO = congelar({ sinDato: true });

const SEPARADOR = ' · ';
const HORA_S = 3600;
const MINUTO_S = 60;

const esObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const nombreVisible = (texto) => cortar(enmascarar(texto), MONITOR_TOPE_HERRAMIENTA);
const instante = (ms) => (Number.isFinite(ms) ? generada(ms) : null);
/** Orden estable por unidades de codigo (no depende de la configuracion regional). */
const porNombre = (a, b) => (a.nombre < b.nombre ? -1 : (a.nombre > b.nombre ? 1 : 0));

/** Una fila de la app, o `null` si nombra a Inversiones (se mira el nombre original, antes del tope de 80), queda sin nombre o no tiene la forma. */
function filaDeApp(t, ahoraMs) {
  if (!esObjeto(t) || typeof t.displayName !== 'string' || typeof t.cronExpression !== 'string' || nombraReservado(t.displayName)) return null;
  const activa = t.enabled === true;
  const valida = parsearCron(t.cronExpression).ok;
  const ultimaMs = typeof t.lastRunAt === 'string' ? Date.parse(t.lastRunAt) : Number.NaN;
  const ultima = instante(ultimaMs);
  const nombre = nombreVisible(t.displayName);
  if (nombre === '') return null;
  return {
    nombre,
    cron: valida ? t.cronExpression : cortar(enmascarar(t.cronExpression), MONITOR_TOPE_HERRAMIENTA),
    activa,
    ultima,
    proxima: activa && valida ? instante(proximaCorrida(t.cronExpression, ahoraMs)) : null,
    estado: ultima === null ? 'SIN_DATO' : 'OK',
  };
}

/** El intervalo de launchd en la unidad mas grande que lo divide exacto. */
function intervaloLegible(s) {
  if (s % HORA_S === 0) return `cada ${s / HORA_S} h`;
  if (s % MINUTO_S === 0) return `cada ${s / MINUTO_S} min`;
  return `cada ${s} s`;
}

/** Una entrada de calendario como expresion cron de 5 campos (`*` en lo que falta). */
const cronDeEntrada = (c) => [c.minuto, c.hora, c.dia, c.mes, c.semana].map((v) => (v === null ? '*' : String(v))).join(' ');

/** Las entradas unidas con « · » mientras quepan en 80 caracteres; el resto se corta. */
function unirEntradas(expresiones) {
  let texto = '';
  for (const e of expresiones) {
    const siguiente = texto === '' ? e : `${texto}${SEPARADOR}${e}`;
    if (siguiente.length > MONITOR_TOPE_HERRAMIENTA) break;
    texto = siguiente;
  }
  return texto;
}

/** La menor proxima corrida de las entradas; `null` si alguna no se puede calcular. */
function proximaDeCalendarios(calendarios, ahoraMs) {
  let menor = null;
  for (const c of calendarios) {
    if (c.dia !== null && c.semana !== null) return null;
    const ms = proximaCorrida(cronDeEntrada(c), ahoraMs);
    if (ms === null) return null;
    menor = menor === null ? ms : Math.min(menor, ms);
  }
  return menor === null ? null : instante(menor);
}

/** Estado de una tarea de launchd segun el codigo que launchctl dio a su etiqueta. */
function estadoDeLaunchd(estados, etiqueta) {
  if (!(estados instanceof Map) || !estados.has(etiqueta)) return 'SIN_DATO';
  return estados.get(etiqueta) === 0 ? 'OK' : 'FALLO';
}

/**
 * Una fila de launchd, o `null` si nombra a Inversiones o no tiene la forma. Se compara el nombre ORIGINAL contra
 * Inversiones: el validador solo ve el nombre ya cortado a 80, asi que `nombraReservado` no es redundante (con prueba).
 */
function filaDeLaunchd(f, estados, ahoraMs) {
  if (!esObjeto(f) || typeof f.etiqueta !== 'string' || nombraReservado(f.etiqueta)) return null;
  const calendarios = Array.isArray(f.calendarios) ? f.calendarios : [];
  const conIntervalo = Number.isInteger(f.intervaloS) && f.intervaloS > 0;
  const cargada = !(estados instanceof Map) || estados.has(f.etiqueta);
  const activa = cargada && f.deshabilitado !== true;
  const nombre = nombreVisible(f.etiqueta);
  if (nombre === '') return null;
  return {
    nombre,
    cron: conIntervalo ? intervaloLegible(f.intervaloS) : unirEntradas(calendarios.map(cronDeEntrada)),
    activa,
    ultima: null,
    proxima: activa && !conIntervalo && f.truncado !== true ? proximaDeCalendarios(calendarios, ahoraMs) : null,
    estado: estadoDeLaunchd(estados, f.etiqueta),
  };
}

/** Deriva cada fila (con su nombre real, solo para ordenar y para la lista blanca); la que lanza se omite. */
function derivadas(lista, derivar) {
  const filas = [];
  for (const entrada of Array.isArray(lista) ? lista : []) {
    try {
      const fila = derivar(entrada);
      if (fila !== null) filas.push(fila);
    } catch {
      // una fila mala no tumba a las demas
    }
  }
  return filas.sort(porNombre);
}

/** Lo que sale a `monitor.json`: el nombre solo si esta en la lista blanca (si no, `tarea n`, n = posicion desde 1) y el cron solo si es de formato cerrado (si no, `null`). */
const publica = (fila, n) => ({
  ...fila,
  nombre: NOMBRES_PROGRAMADAS.includes(fila.nombre) ? fila.nombre : `tarea ${n}`,
  cron: esCronPublico(fila.cron) ? fila.cron : null,
});

/**
 * @param {{app?: unknown, launchd?: unknown, sinDato?: true}} programadas lo que entrega `programadas.mjs`: con `sinDato` o si no es
 *   un objeto sale `null`; un objeto de otra forma, lista vacia
 * @param {number} ahoraMs
 * @returns {ReadonlyArray<{nombre: string, cron: string, activa: boolean, ultima: string|null, proxima: string|null, estado: string}>|null}
 *   a lo sumo `MONITOR_PROGRAMADAS_MAX`: primero las de la app, luego las de launchd, cada grupo por nombre; `null` si es sin dato
 */
export function derivarProgramadas(programadas, ahoraMs) {
  if (!esObjeto(programadas) || programadas.sinDato === true) return null;
  const origen = programadas;
  const launchd = esObjeto(origen.launchd) ? origen.launchd : {};
  const deLaApp = derivadas(origen.app, (t) => filaDeApp(t, ahoraMs));
  const deLaunchd = derivadas(launchd.filas, (f) => filaDeLaunchd(f, launchd.estados, ahoraMs));
  const salida = [...deLaApp, ...deLaunchd].slice(0, MONITOR_PROGRAMADAS_MAX).map((fila, i) => publica(fila, i + 1));
  return congelar(salida.filter((fila) => validarProgramada(fila).ok === true));
}
