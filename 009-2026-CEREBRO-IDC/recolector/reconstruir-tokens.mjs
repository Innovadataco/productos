/**
 * Reconstruccion de la historia por DIA de tokens (contrato v0.6): comando aparte, `node recolector/principal.mjs ... --reconstruir-tokens AAAA-MM-DD
 * --historia-tokens <ruta>` (el punto de entrada real es `principal.mjs`; el contrato lo nombra `recolectar.mjs --reconstruir-tokens`). Se corre una
 * vez en el despliegue y no es el residente.
 * - Lee las transcripciones de cada mes desde esa fecha hasta hoy, UN mes a la vez (un agregado por mes, que se suelta al terminar), resuelve el
 *   rol de cada conversacion con las mismas reglas del residente (`sesiones.log` -> `from-name` -> titulo -> carpeta -> `otras`) y arma una fila
 *   por dia CERRADO (de la fecha a ayer) con origen `reconstruido`.
 * - Con `--historia-hora` tambien arma la historia por hora con las horas cerradas de los ultimos 8 dias (lee el mes anterior si hace falta).
 * - Es todo o nada: si algun archivo no se puede leer o la memoria corta la lectura, no escribe nada (una historia parcial no se arma).
 * - Idempotente: solo agrega las fechas que la historia aun no tiene (`historia-tokens.mjs`).
 * - Devuelve solo conteos (dias escritos, conversaciones, roles): nunca rutas ni ids.
 */
import { crearAgregado } from './tokens-agregado.mjs';
import { crearLector } from './tokens-lector.mjs';
import { leerRolesSesion } from './fuente-sesiones.mjs';
import { leerHistoria, agregarDias } from './historia-tokens.mjs';
import { agregarHoras } from './historia-hora.mjs';
import { crearRolDe, filasDeHoras, HORAS_HISTORIA } from './tokens.mjs';
import { claveHora } from './tokens-alertas.mjs';
import { paredBogota, instanteBogota, inicioDiaBogota } from './tiempo.mjs';
import { DIA_MS } from './constantes.mjs';
import { ok, falla } from './resultado.mjs';

/** Presupuesto de bytes por llamada al lector: la reconstruccion no compite con corridas de un minuto. */
const PRESUPUESTO_BYTES = 256 * 1024 * 1024;
const MAXIMO_VUELTAS = 10 * 1000;
const HORA_MS = 60 * 60 * 1000;
/**
 * Tope de RSS de la reconstruccion (1 GiB), propio y mayor que el de 256 MB de la pasada de cada minuto: el comando corre una sola vez y lee varios meses
 * en el mismo proceso, y el RSS que dejo el mes anterior no baja aunque su agregado ya sea basura (medido: 161 MiB de RSS con 66 MiB de heap vivo).
 * Con el tope de la pasada, una reconstruccion de 160 MiB de transcripciones en dos meses fallaba por memoria.
 */
export const TOPE_RSS_RECONSTRUCCION = 1024 * 1024 * 1024;

const dosCifras = (n) => String(n).padStart(2, '0');
const fechaDe = (ms) => { const p = paredBogota(ms); return `${p.anio}-${dosCifras(p.mes)}-${dosCifras(p.dia)}`; };

/** Los meses (anio, mes) de Bogota desde `desdeMs` hasta `hastaMs`, en orden. */
function mesesEntre(desdeMs, hastaMs) {
  const meses = [];
  const fin = paredBogota(hastaMs);
  for (let p = paredBogota(desdeMs); p.anio < fin.anio || (p.anio === fin.anio && p.mes <= fin.mes); p = { anio: p.mes === 12 ? p.anio + 1 : p.anio, mes: p.mes === 12 ? 1 : p.mes + 1 }) {
    meses.push({ anio: p.anio, mes: p.mes });
  }
  return meses;
}

/** Lee un mes entero: `null` si algo no se pudo leer (archivos sin leer, corte por memoria o carpeta ilegible). */
async function leerMes({ proyectos, anio, mes, ahoraMs, rss, topeRss }) {
  const agregado = crearAgregado({ anio, mes });
  const lector = crearLector({ proyectos, agregado, ...(rss === undefined ? {} : { rss }), topeRss });
  for (let vuelta = 0; vuelta < MAXIMO_VUELTAS; vuelta += 1) {
    const r = await lector.avanzar({ ahoraMs, presupuestoBytes: PRESUPUESTO_BYTES });
    if (!r.listado || r.sinLeer > 0 || r.cortada) return null;
    if (r.terminado) return { agregado, lector };
  }
  return null;
}

/** La clave de la primera hora del mes siguiente y el ultimo instante (ms) del mes del agregado. */
const siguiente = ({ anio, mes }) => ({ anio: mes === 12 ? anio + 1 : anio, mes: mes === 12 ? 1 : mes + 1 });
const finDeMes = (a) => instanteBogota({ ...siguiente(a), dia: 1, hora: 0, minuto: 0 }) - 1;

/** Las horas cerradas de los ultimos 8 dias de este mes como filas de la historia por hora. */
function horasDelMes({ agregado, lector }, contexto, ahoraMs) {
  const p = paredBogota(ahoraMs);
  const ahoraClave = claveHora(p.anio, p.mes, p.dia, p.hora);
  const sig = siguiente(agregado);
  const horas = agregado.horas(Math.min(ahoraMs, finDeMes(agregado)), crearRolDe(contexto, lector.indicios));
  return filasDeHoras(horas, { desdeClave: ahoraClave - HORAS_HISTORIA, hastaClave: Math.min(ahoraClave, claveHora(sig.anio, sig.mes, 1, 0)) });
}

/** Las filas de los dias CERRADOS de un mes que pide la reconstruccion (de `desde` a `hasta`, ambos AAAA-MM-DD). */
function filasDelMes({ agregado, lector }, contexto, { desde, hasta, ahoraMs }) {
  const mesTexto = `${agregado.anio}-${dosCifras(agregado.mes)}`;
  const t = agregado.instantanea(Math.min(ahoraMs, finDeMes(agregado)), { rolDe: crearRolDe(contexto, lector.indicios), historia: { completoDesde: desde, dias: new Map() } });
  if (t === null) return null;
  return t.por_rol.dias.filter((d) => d.fecha.startsWith(mesTexto) && d.fecha >= desde && d.fecha <= hasta).map((d) => ({ fecha: d.fecha, roles: d.roles, origen: 'reconstruido' }));
}

/**
 * @param {{config: {proyectos: string, sesionesLog: string, historiaTokens?: string, historiaHora?: string, reconstruirTokens: string}, ahoraMs: number, rss?: () => number, topeRss?: number}} datos
 * @returns {Promise<Readonly<{ok: true, valor: {dias: number, conversaciones: number, roles: number}}|{ok: false, codigo: string}>>}
 *   `dias`: los dias NUEVOS escritos; `conversaciones` y `roles`: los vistos en lo reconstruido
 */
export async function reconstruirTokens({ config, ahoraMs, rss, topeRss = TOPE_RSS_RECONSTRUCCION }) {
  const { proyectos, sesionesLog, historiaTokens, historiaHora, reconstruirTokens: desde } = config;
  if (typeof historiaTokens !== 'string') return falla('CONFIG');
  const ayer = fechaDe(inicioDiaBogota(ahoraMs) - DIA_MS);
  const roles = await leerRolesSesion({ archivo: sesionesLog });
  if (roles?.ok !== true) return falla('SESIONES');
  const contexto = { roles: new Map(roles.valor.map((s) => [s.id, s.rol])), estado: { sesiones: {}, nombres: {} } };
  if (desde > ayer) return ok({ dias: 0, conversaciones: 0, roles: 0 });
  const filas = [];
  const filasHora = [];
  const vistos = { conversaciones: 0, roles: new Set() };
  const desdeMes = historiaHora === undefined ? Date.parse(`${desde}T12:00:00Z`) : Math.min(Date.parse(`${desde}T12:00:00Z`), ahoraMs - HORAS_HISTORIA * HORA_MS);
  for (const { anio, mes } of mesesEntre(desdeMes, ahoraMs)) {
    const leido = await leerMes({ proyectos, anio, mes, ahoraMs, rss, topeRss });
    if (leido === null) return falla('LECTURA');
    const delMes = filasDelMes(leido, contexto, { desde, hasta: ayer, ahoraMs });
    if (delMes === null) return falla('LECTURA');
    filas.push(...delMes);
    if (historiaHora !== undefined) filasHora.push(...horasDelMes(leido, contexto, ahoraMs));
    vistos.conversaciones = Math.max(vistos.conversaciones, leido.agregado.conversaciones());
    for (const f of delMes) for (const rol of Object.keys(f.roles)) vistos.roles.add(rol);
  }
  const escritas = await agregarDias(historiaTokens, filas);
  if (!escritas.ok) return falla('HISTORIA');
  if (historiaHora === undefined) return ok({ dias: escritas.valor, conversaciones: vistos.conversaciones, roles: vistos.roles.size });
  const horas = await agregarHoras(historiaHora, filasHora);
  return horas.ok ? ok({ dias: escritas.valor, horas: horas.valor, conversaciones: vistos.conversaciones, roles: vistos.roles.size }) : falla('HISTORIA');
}
