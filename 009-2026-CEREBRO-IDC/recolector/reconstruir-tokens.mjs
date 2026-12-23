/**
 * Reconstruccion de la historia por DIA de tokens (contrato v0.6): comando aparte, `node recolector/principal.mjs ... --reconstruir-tokens AAAA-MM-DD
 * --historia-tokens <ruta>` (el punto de entrada real es `principal.mjs`; el contrato lo nombra `recolectar.mjs --reconstruir-tokens`). Se corre una
 * vez en el despliegue y no es el residente. ESCRITOR UNICO de las historias: se corre con el recolector DETENIDO (`launchctl bootout`); el comando de
 * `principal.mjs` toma el candado del residente y falla si esta tomado (esta funcion no lo toma: la usan sus pruebas y ese comando).
 * - Lee las transcripciones de cada mes desde esa fecha hasta hoy, UN mes a la vez (un agregado por mes, que se suelta al terminar), resuelve el
 *   rol de cada conversacion con las mismas reglas del residente (`sesiones.log` -> `from-name` -> titulo -> carpeta -> `otras`) y arma una fila
 *   por dia CERRADO (de la fecha a ayer) con origen `reconstruido`.
 * - Con `--historia-hora` tambien arma la historia por hora con las horas cerradas de los ultimos 15 dias (lee el mes anterior si hace falta).
 * - Es todo o nada: si algun archivo no se puede leer o la memoria corta la lectura, no escribe nada (una historia parcial no se arma).
 * - Idempotente: solo agrega las fechas que la historia aun no tiene (`historia-tokens.mjs`).
 * - Devuelve solo conteos (dias escritos, conversaciones, roles): nunca rutas ni ids.
 */
import { mesesEntre, leerMes, horasDelMes, filasDelMes } from './lectura-mes.mjs';
import { leerRolesSesion } from './fuente-sesiones.mjs';
import { agregarDias } from './historia-tokens.mjs';
import { agregarHoras } from './historia-hora.mjs';
import { HORAS_HISTORIA } from './tokens-comun.mjs';
import { paredBogota, inicioDiaBogota } from './tiempo.mjs';
import { DIA_MS } from './constantes.mjs';
import { ok, falla } from './resultado.mjs';

const HORA_MS = 60 * 60 * 1000;
/**
 * Tope de RSS de la reconstruccion (1 GiB), propio y mayor que el de 256 MB de la pasada de cada minuto: el comando corre una sola vez y lee varios meses
 * en el mismo proceso, y el RSS que dejo el mes anterior no baja aunque su agregado ya sea basura (medido: 161 MiB de RSS con 66 MiB de heap vivo).
 * Con el tope de la pasada, una reconstruccion de 160 MiB de transcripciones en dos meses fallaba por memoria.
 */
export const TOPE_RSS_RECONSTRUCCION = 1024 * 1024 * 1024;

const dosCifras = (n) => String(n).padStart(2, '0');
const fechaDe = (ms) => { const p = paredBogota(ms); return `${p.anio}-${dosCifras(p.mes)}-${dosCifras(p.dia)}`; };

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
