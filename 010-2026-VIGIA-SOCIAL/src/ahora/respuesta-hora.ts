import type { Resumen, TramoResumen } from "./resumen";
import type { Corte } from "./respuestas";
import { enContraDe, menciones } from "./textos";
import { conArticulo, horaDeReloj, relojDe } from "./tiempo";

const HORAS_POR_DIA = 24;

/** El tramo que corre termina ahora; los demás, en la siguiente hora en punto. */
function rango(r: Resumen, indice: number): string {
  const desde = relojDe(r.tramos[indice]!.desde, r.zona);
  const hasta =
    indice === r.tramos.length - 1 ? relojDe(r.ahora, r.zona) : { hora: (desde.hora + 1) % HORAS_POR_DIA, minuto: 0 };
  return `entre ${conArticulo(horaDeReloj(desde))} y ${conArticulo(horaDeReloj(hasta))}`;
}

function detalle(t: TramoResumen): string {
  return t.analizadas === 0 ? "todavía sin analizar" : enContraDe(t, t.analizadas < t.menciones);
}

export function respuestaDeHoraPico(r: Resumen, corte: Corte): string {
  const mayor = Math.max(...r.tramos.map((t) => t.menciones));
  if (mayor === 0) {
    return corte ? `${corte.hasta} no había llegado ninguna mención hoy.` : "Hoy no ha llegado ninguna mención.";
  }
  // Con empate se da la más reciente y se avisa.
  const indice = r.tramos.findLastIndex((t) => t.menciones === mayor);
  const empate = r.tramos.filter((t) => t.menciones === mayor).length > 1 ? " Otra hora tuvo las mismas." : "";
  const cuerpo = `${rango(r, indice)}: ${menciones(mayor)}, ${detalle(r.tramos[indice]!)}.${empate}`;
  return corte ? `${corte.hasta}, ${cuerpo}` : `E${cuerpo.slice(1)}`;
}
