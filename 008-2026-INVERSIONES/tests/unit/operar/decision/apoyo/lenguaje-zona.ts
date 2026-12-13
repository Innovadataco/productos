/**
 * El detector de lenguaje de la zona `[data-decision]` (solo la ve el dueño). D-039 fase 1 (letra F): SIN excepciones. Las dos de antes (la frase «no venda antes de <fecha>»
 * y los rótulos «Espere a» / «Espere hasta») salieron de la pantalla con el veredicto y el plazo mínimo; hoy la zona se barre con el mismo `prohibidasEn` de /operar.
 * Lo único que queda fuera del barrido es el LEGADO hasta F8: el archivo que ya no pinta ninguna pantalla y que aún guarda los textos del veredicto, listado
 * por su nombre (motivos.ts, que los arma, NO muerde y por eso sí se barre) (con su control positivo en lenguaje-decision.candado.test.ts: si deja de morder, la exclusión sobra y la prueba falla).
 */
import { prohibidasEn as prohibidasGlobal } from "../../informe/lenguaje";

/** Los archivos de la zona sin uso hasta F8 (se borran allí) y la razón de cada uno. Nada más queda fuera del barrido. */
export const LEGADO_DE_LA_ZONA_HASTA_F8: Readonly<Record<string, string>> = {
  "textos-veredicto.ts": "los textos del veredicto, del plan y del plazo mínimo (incluye «no venda antes de» y «ESPERAR»): ninguna pantalla los pinta",
};

export const esLegadoDeLaZona = (nombreDeArchivo: string): boolean => Object.hasOwn(LEGADO_DE_LA_ZONA_HASTA_F8, nombreDeArchivo);

export const prohibidasEnZonaDecision = (texto: string): string[] => prohibidasGlobal(texto);
export const prohibidasEnFuenteDecision = (fuente: string): string[] => prohibidasGlobal(fuente);
