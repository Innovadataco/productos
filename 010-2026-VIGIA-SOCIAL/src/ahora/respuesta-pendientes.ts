import type { Resumen } from "./resumen";
import type { Corte } from "./respuestas";
import { conArticulo, etiquetaDe } from "./tiempo";

/** «a las 9:40», «ayer, 23:50», «el 12 de enero, 9:10». */
function cuandoLlego(en: Date, r: Resumen): string {
  const etiqueta = etiquetaDe(en, r.ahora, r.zona);
  if (/^\d{1,2}:\d{2}$/.test(etiqueta)) return `a ${conArticulo(etiqueta)}`;
  return /^\d/.test(etiqueta) ? `el ${etiqueta}` : etiqueta;
}

function analisis(r: Resumen): string | null {
  const { sinAnalizar: n, masViejaEn } = r.pendientes;
  if (n === 0) return null;
  const faltan = `Me ${n === 1 ? "falta" : "faltan"} ${n} por analizar`;
  if (!masViejaEn) return `${faltan}.`;
  return `${faltan}; ${n === 1 ? "" : "la más vieja "}llegó ${cuandoLlego(masViejaEn, r)}.`;
}

function revision(n: number, hayOtras: boolean): string | null {
  if (n === 0) return null;
  const quienes = hayOtras ? (n === 1 ? "Otra" : `Otras ${n}`) : String(n);
  return `${quienes} ${n === 1 ? "espera" : "esperan"} revisión de una persona.`;
}

export function respuestaDePendientes(r: Resumen, corte: Corte): string {
  const falta = analisis(r);
  const partes = [falta, revision(r.pendientes.porRevisar, falta !== null)].filter((p) => p !== null);
  if (partes.length > 0) return partes.join(" ");
  if (r.parcialEn || (!corte && !r.hoy.completo)) return "De lo que tengo no me falta nada por analizar.";
  return corte ? `${corte.hasta} no me quedaba nada por analizar.` : "Ahora no me falta nada por leer.";
}
