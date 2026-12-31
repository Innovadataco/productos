import type { Resumen, TramoResumen } from "./resumen";
import type { Corte } from "./respuestas";
import { conMayuscula, enContraDe, HOY_NO_CONSTA, HOY_SIN_MENCIONES, menciones, sinAnalisis } from "./textos";
import { conArticulo, horaDeReloj, relojDe } from "./tiempo";

const HORAS_POR_DIA = 24;

/** El tramo que corre termina ahora; los demás, en la siguiente hora en punto. */
function rango(r: Resumen, indice: number, corte: Corte): string {
  const desde = relojDe(r.tramos[indice]!.desde, r.zona);
  const siguiente = r.tramos[indice + 1]?.desde;
  const hasta = siguiente ? { hora: (desde.hora + 1) % HORAS_POR_DIA, minuto: 0 } : relojDe(r.ahora, r.zona);
  // Si no se leyó hasta el final, ya se dijo hasta cuándo; y en el primer minuto de la hora no hay rango que dar.
  const aMedias = corte && (!siguiente || corte.en < siguiente);
  if (aMedias || (!siguiente && hasta.minuto === desde.minuto)) return `desde ${conArticulo(horaDeReloj(desde))}`;
  return `entre ${conArticulo(horaDeReloj(desde))} y ${conArticulo(horaDeReloj(hasta))}`;
}

function detalle(t: TramoResumen): string {
  return t.analizadas === 0 ? sinAnalisis(t) : enContraDe(t);
}

function empate(otras: number): string {
  if (otras === 0) return "";
  return otras === 1 ? " Otra hora tuvo las mismas." : ` Otras ${otras} horas tuvieron las mismas.`;
}

export function respuestaDeHoraPico(r: Resumen, corte: Corte): string {
  const mayor = Math.max(...r.tramos.map((t) => t.menciones));
  if (mayor === 0) {
    if (!r.hoy.completo) {
      return corte ? `${corte.hasta} no me constaba ninguna mención hoy.` : HOY_NO_CONSTA;
    }
    return corte ? `${corte.hasta} no había llegado ninguna mención hoy.` : HOY_SIN_MENCIONES;
  }
  // Con empate se da la más reciente y se avisa.
  const indice = r.tramos.findLastIndex((t) => t.menciones === mayor);
  const otras = r.tramos.filter((t) => t.menciones === mayor).length - 1;
  const cuerpo = `${rango(r, indice, corte)}: ${menciones(mayor)}, ${detalle(r.tramos[indice]!)}.${empate(otras)}`;
  const conReserva = r.hoy.completo ? cuerpo : `que me conste, ${cuerpo}`;
  return corte ? `${corte.hasta}, ${conReserva}` : conMayuscula(conReserva);
}
