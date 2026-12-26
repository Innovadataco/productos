/**
 * Piezas comunes del contador de tokens, de la reconstruccion y de la recuperacion de huecos: el rol de cada conversacion y las filas de la historia por hora.
 */
import { deducirRol, rolDeTituloTokens } from './roles.mjs';
import { ROLES } from './constantes.mjs';
import { textoHora } from './tokens-alertas.mjs';

const ROL_SIN_PISTA = 'otras';

/**
 * El rol de cada conversacion: la linea ROL manda; si no, el nombre con que la anuncian y su titulo (con la regla del prefijo «ELIMINAR · <rol>», solo de los tokens:
 * `rolDeTituloTokens`) y, al final, su carpeta (`deducirRol`); si nada cae, `otras`.
 * Los datos del residente (`roles`, `estado`) y los indicios del lector viven solo en memoria.
 */
export function crearRolDe({ roles, estado }, indicios) {
  const memo = new Map();
  return (conv) => {
    if (!memo.has(conv)) {
      const delLog = roles?.get?.(conv);
      const sesion = estado?.sesiones?.[conv];
      const nombres = [indicios.nombres.get(conv) ?? estado?.nombres?.[conv], indicios.titulos.get(conv) ?? sesion?.titulo];
      const deducido = ROLES.includes(delLog) ? delLog
        : (nombres.map(rolDeTituloTokens).find((rol) => rol !== null) ?? deducirRol({ carpeta: indicios.carpetas.get(conv) ?? sesion?.carpeta ?? null }));
      memo.set(conv, deducido ?? ROL_SIN_PISTA);
    }
    return memo.get(conv);
  };
}

/** `(conv) => boolean`: si la conversacion es una tarea programada (los indicios del lector, solo en memoria). */
export const crearEsTarea = (indicios) => (conv) => indicios.tareas.has(conv);

/** Horas que guarda la historia por hora: 15 dias = 7 dias de alertas x 168 h de base (14 dias) mas el dia en curso (contrato v0.6.1). */
export const HORAS_HISTORIA = 15 * 24;

/**
 * Las horas del agregado con clave en [`desdeClave`, `hastaClave`) como filas de la historia por hora, de la mas vieja a la mas nueva.
 * @param {Map<string, Map<number, number>>} porRolHoras rol -> clave de hora -> total (lo que da `agregado.horas`)
 */
export function filasDeHoras(porRolHoras, { desdeClave, hastaClave }) {
  const horas = new Map();
  for (const [rol, delRol] of porRolHoras) {
    for (const [clave, total] of delRol) {
      if (clave >= hastaClave || clave < desdeClave) continue;
      horas.set(clave, { ...(horas.get(clave) ?? {}), [rol]: total });
    }
  }
  return [...horas].sort(([a], [b]) => a - b).map(([clave, roles]) => ({ hora: textoHora(clave), roles }));
}

