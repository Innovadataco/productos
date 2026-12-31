/**
 * Lo que `leerGastoParaPantalla` necesita saber de la lectura. Quien la muestre lo toma de aquí, con los mismos
 * ajustes que se le dan a leer, para no dar por detenido algo distinto de lo que se niega.
 */
import type { OpcionesPantalla } from "@/gasto/pantalla";
import { peorCasoDePagina, tarifaDe, type CuentaPropia } from "@/x/contador";
import { resolverAjustes, type AjustesX } from "@/x/parametros";
import type { AjustesLectura } from "./tipos";

/** La lectura no pide autores: se pagarían aparte. */
const CON_AUTOR = false;

export interface DatosDeLectura {
  readonly ajustes: AjustesLectura;
  /** La del permiso; `undefined` si no consta, y entonces vale la tarifa alta. */
  readonly cuenta: CuentaPropia | undefined;
  readonly x?: Partial<AjustesX>;
}

/** La página más pequeña de publicaciones propias que se llega a pedir: tras una que no se entiende, la del sondeo. */
function paginaPropia({ ajustes: a, cuenta }: DatosDeLectura): number {
  // La diaria solo corre con cuenta dueña y encendida (`relectura.ts`).
  const diaria = cuenta?.esDuenoDeLaApp === true && a.relecturaPropiasDias > 0;
  const tamanos = [a.porPagina, a.porPaginaHistoria, a.porPaginaRelecturaHora, a.porPaginaSondeo];
  return Math.min(...tamanos, ...(diaria ? [a.porPaginaRelecturaDia] : []));
}

/** El peor caso más bajo que se llega a reservar por una página, de menciones o propia. */
function lecturaMinima(d: DatosDeLectura, propia: number): number {
  const x = resolverAjustes(d.x);
  const id = d.cuenta?.id ?? "";
  const menciones = Math.min(d.ajustes.porPaginaSondeo, d.ajustes.porPagina, d.ajustes.porPaginaHistoria);
  const de = (ruta: "mentions" | "tweets", porPagina: number) =>
    peorCasoDePagina(tarifaDe(`/2/users/${id}/${ruta}`, d.cuenta, x), porPagina, x, CON_AUTOR);
  return Math.min(de("mentions", menciones), de("tweets", propia));
}

export function datosDePantalla(d: DatosDeLectura): Pick<OpcionesPantalla, "lecturaPropia" | "lecturaMinimaMicroUsd"> {
  const porPagina = paginaPropia(d);
  return Object.freeze({
    lecturaPropia: Object.freeze({ porPagina, cuentaPropia: d.cuenta, ajustes: d.x, conAutor: CON_AUTOR }),
    lecturaMinimaMicroUsd: lecturaMinima(d, porPagina),
  });
}
