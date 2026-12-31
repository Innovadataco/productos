import type { Resumen } from "./resumen";
import type { Corte } from "./respuestas";
import { conArticulo, etiquetaDe } from "./tiempo";

function analisis(r: Resumen): string | null {
  const { sinAnalizar: n, masViejaEn } = r.pendientes;
  if (n === 0 || !masViejaEn) return null;
  const etiqueta = etiquetaDe(masViejaEn, r.ahora, r.zona);
  // «a las 9:40», pero «ayer, 23:50».
  const cuando = /^\d{1,2}:\d{2}$/.test(etiqueta) ? `a ${conArticulo(etiqueta)}` : etiqueta;
  return n === 1
    ? `Me falta 1 por analizar; llegó ${cuando}.`
    : `Me faltan ${n} por analizar; la más vieja llegó ${cuando}.`;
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
  return corte ? `${corte.hasta} no me quedaba nada por analizar.` : "Ahora no me falta nada por leer.";
}
