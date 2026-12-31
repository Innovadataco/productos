/**
 * La cifra de la hora de una publicación propia, o que no la tiene. «No la tiene» nunca es un cero, ni se
 * sustituye por una cifra tomada más tarde.
 */
import type { CifrasX } from "@/x/esquema";
import type { AjustesLectura } from "./tipos";
import { HORA_MS } from "./ventana";

/** Nula la métrica que no llegó. */
export type CifrasGuardadas = { readonly [K in keyof CifrasX]: CifrasX[K] | null };

export interface CifraTomada {
  readonly leidaEn: Date;
  readonly cifras: CifrasGuardadas;
}

export type CifraDeHora =
  | { readonly estado: "tomada"; readonly tomadaEn: Date; readonly cifras: CifrasGuardadas }
  | { readonly estado: "todavia_no" }
  | { readonly estado: "sin_cifra" };

export interface PublicacionConCifras {
  readonly creadaEn: Date;
  /** Las guardadas de esa publicación, en cualquier orden. */
  readonly cifras: readonly CifraTomada[];
  readonly ahora: Date;
}

export type AjustesCifraDeHora = Pick<
  AjustesLectura,
  "relecturaHoraMin" | "relecturaHoraAtrasMaxHoras" | "relecturaHoraMargenMin"
>;

const MINUTO_MS = 60_000;

export function cifraDeHora({ creadaEn, cifras, ahora }: PublicacionConCifras, a: AjustesCifraDeHora): CifraDeHora {
  const edadEn = (fecha: Date) => fecha.getTime() - creadaEn.getTime();
  const desde = a.relecturaHoraMin * MINUTO_MS;
  // Se pide antes de cumplir el plazo, pero se guarda cuando X contesta.
  const hasta = a.relecturaHoraAtrasMaxHoras * HORA_MS + a.relecturaHoraMargenMin * MINUTO_MS;
  const [primera] = cifras
    .filter((c) => edadEn(c.leidaEn) >= desde && edadEn(c.leidaEn) <= hasta)
    .toSorted((x, y) => x.leidaEn.getTime() - y.leidaEn.getTime());
  if (primera) return { estado: "tomada", tomadaEn: primera.leidaEn, cifras: primera.cifras };
  return { estado: edadEn(ahora) <= hasta ? "todavia_no" : "sin_cifra" };
}
