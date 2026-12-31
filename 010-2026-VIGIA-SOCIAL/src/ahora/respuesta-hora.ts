import type { Resumen, TramoResumen } from "./resumen";
import type { Corte } from "./respuestas";
import { conMayuscula, enContraDe, menciones, sinAnalisis } from "./textos";
import { conArticulo, horaDeReloj, relojDe } from "./tiempo";

const HORAS_POR_DIA = 24;

/** El tramo que corre termina ahora; los demás, en la siguiente hora en punto. */
function rango(r: Resumen, indice: number): string {
  const desde = relojDe(r.tramos[indice]!.desde, r.zona);
  const hasta =
    indice === r.tramos.length - 1 ? relojDe(r.ahora, r.zona) : { hora: (desde.hora + 1) % HORAS_POR_DIA, minuto: 0 };
  // El primer minuto de la hora que corre.
  if (hasta.hora === desde.hora && hasta.minuto === desde.minuto) return `desde ${conArticulo(horaDeReloj(desde))}`;
  return `entre ${conArticulo(horaDeReloj(desde))} y ${conArticulo(horaDeReloj(hasta))}`;
}

function detalle(t: TramoResumen): string {
  return t.analizadas === 0 ? sinAnalisis(t) : enContraDe(t, t.analizadas < t.menciones);
}

function empate(otras: number): string {
  if (otras === 0) return "";
  return otras === 1 ? " Otra hora tuvo las mismas." : ` Otras ${otras} horas tuvieron las mismas.`;
}

export function respuestaDeHoraPico(r: Resumen, corte: Corte): string {
  const mayor = Math.max(...r.tramos.map((t) => t.menciones));
  if (mayor === 0) {
    return corte ? `${corte.hasta} no había llegado ninguna mención hoy.` : "Hoy no ha llegado ninguna mención.";
  }
  // Con empate se da la más reciente y se avisa.
  const indice = r.tramos.findLastIndex((t) => t.menciones === mayor);
  const otras = r.tramos.filter((t) => t.menciones === mayor).length - 1;
  const cuerpo = `${rango(r, indice)}: ${menciones(mayor)}, ${detalle(r.tramos[indice]!)}.${empate(otras)}`;
  return corte ? `${corte.hasta}, ${cuerpo}` : conMayuscula(cuerpo);
}
