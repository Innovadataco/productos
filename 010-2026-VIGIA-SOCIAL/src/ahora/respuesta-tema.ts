import type { Conteos, Resumen, TemaDeHoy } from "./resumen";
import type { Corte } from "./respuestas";
import { cuentas, enPalabras, entreLasAnalizadas, falta, hayPerdidas, HOY_NO_CONSTA, iban, menciones, porTema, SIN_ANALIZAR_O_REVISAR } from "./textos";

function sinNadaAnalizado(hoy: Conteos, corte: Corte): string {
  const { menciones: n, sinAnalizar, porRevisar } = hoy;
  if (hayPerdidas(hoy)) {
    return corte ? `${corte.hasta} no había podido analizar ninguna mención de hoy.` : "De hoy no he podido analizar ninguna mención.";
  }
  if (sinAnalizar > 0 && porRevisar > 0) {
    const inicio = corte ? `${corte.hasta}, las menciones de hoy estaban` : "Las menciones de hoy están";
    return `${inicio} ${SIN_ANALIZAR_O_REVISAR}.`;
  }
  if (corte) {
    if (sinAnalizar > 0) return `${corte.hasta} no había analizado ninguna mención de hoy.`;
    const esperaban = n === 1 ? "la mención de hoy esperaba" : "las menciones de hoy esperaban";
    return `${corte.hasta}, ${esperaban} revisión de una persona.`;
  }
  if (sinAnalizar > 0) return "Todavía no he analizado las menciones de hoy.";
  return n === 1 ? "La mención de hoy espera revisión de una persona." : "Las menciones de hoy esperan revisión de una persona.";
}

function sinCriticas(r: Resumen, tema: TemaDeHoy, corte: Corte): string {
  const { hoy } = r;
  if (hoy.menciones > 0 && hoy.analizadas === 0) return sinNadaAnalizado(hoy, corte);
  const pudoPerderse = tema.autores === null || !hoy.completo;
  if (hoy.menciones === 0 && pudoPerderse) return corte ? `${corte.hasta} no me constaba ninguna mención hoy.` : HOY_NO_CONSTA;
  const inicio = corte ? `${corte.hasta} no había` : "Hoy no hay";
  // Podría ser justo una crítica por este tema.
  const reserva = falta(hoy) || pudoPerderse ? ` ${entreLasAnalizadas(hoy.analizadas)}` : "";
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
  const reserva = falta(r.hoy) || !r.hoy.completo ? `, ${entreLasAnalizadas(r.hoy.analizadas)}` : "";
  return `${inicio} ${menciones(n)} en contra ${porTema(tema.nombre)}${distintas}${reserva}.${gravedad(tema.enContraGravedadAlta)}`;
}
