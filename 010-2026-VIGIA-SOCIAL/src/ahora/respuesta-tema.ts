import type { Conteos, Resumen, TemaDeHoy } from "./resumen";
import type { Corte } from "./respuestas";
import { cuentas, enPalabras, iban, menciones, porTema } from "./textos";

function sinNadaAnalizado({ menciones: n, sinAnalizar, porRevisar }: Conteos): string {
  if (sinAnalizar > 0) return "Todavía no he analizado las menciones de hoy.";
  if (porRevisar < n) return "De hoy no he podido analizar ninguna mención.";
  return n === 1 ? "La mención de hoy espera revisión de una persona." : "Las menciones de hoy esperan revisión de una persona.";
}

function sinCriticas(r: Resumen, tema: TemaDeHoy, corte: Corte): string {
  const { hoy } = r;
  if (hoy.menciones > 0 && hoy.analizadas === 0) return sinNadaAnalizado(hoy);
  const inicio = corte ? `${corte.hasta} no había` : "Hoy no hay";
  // Lo que espera revisión también cuenta aquí: podría ser justo una crítica por este tema.
  const reserva = hoy.analizadas === hoy.menciones
    ? ""
    : hoy.analizadas === 1
      ? " en la única que ya analicé"
      : ` entre las ${hoy.analizadas} que ya analicé`;
  return `${inicio} menciones en contra ${porTema(tema.nombre)}${reserva}.`;
}

function gravedad(n: number): string {
  if (n === 0) return "";
  return ` ${enPalabras(n)} ${n === 1 ? "es" : "son"} de gravedad alta.`;
}

export function respuestaDeTema(r: Resumen, tema: TemaDeHoy, corte: Corte): string {
  const n = tema.enContra;
  if (n === 0) return sinCriticas(r, tema, corte);
  const inicio = corte ? `${corte.hasta} ${iban(n)}` : `Hoy ${n === 1 ? "va" : "van"}`;
  // Sin el dato completo no se dice cuántas cuentas.
  const distintas = tema.autores ? `, de ${cuentas(tema.autores)} ${tema.autores === 1 ? "distinta" : "distintas"}` : "";
  return `${inicio} ${menciones(n)} en contra ${porTema(tema.nombre)}${distintas}.${gravedad(tema.enContraGravedadAlta)}`;
}
