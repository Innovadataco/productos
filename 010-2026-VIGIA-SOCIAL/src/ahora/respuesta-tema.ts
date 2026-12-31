import type { Resumen, TemaDeHoy } from "./resumen";
import type { Corte } from "./respuestas";
import { contables, cuentas, enPalabras, falta, iban, menciones, porTema } from "./textos";

function sinCriticas(r: Resumen, tema: TemaDeHoy, corte: Corte): string {
  const { hoy } = r;
  if (contables(hoy) > 0 && hoy.analizadas === 0) return "Todavía no he analizado las menciones de hoy.";
  const inicio = corte ? `${corte.hasta} no había` : "Hoy no hay";
  const reserva = !falta(hoy)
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
