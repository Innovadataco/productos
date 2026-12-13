/**
 * Tres salidas INVENTADAS con la forma de las que produjo el prompt v1 en la medición 1 (control negativo del v2): el validador
 * las sigue rechazando, con su código. Los ids son los de los paquetes de SIM-01, SIM-05 y SIM-06. Sin datos reales.
 */
const t = (texto: string) => ({ texto });
const r = (ref: string) => ({ ref });

export interface SalidaFicticia {
  readonly caso: string;
  /** Qué defecto tiene. */
  readonly defecto: string;
  readonly salida: { readonly frases: readonly { readonly segmentos: readonly object[] }[]; readonly revisar: readonly { readonly segmentos: readonly object[] }[] };
  /** Los ids de control que el validador tiene que dar (`hallazgo.patron`). */
  readonly patrones: readonly string[];
}

export const MEDICION_1: readonly SalidaFicticia[] = Object.freeze([
  {
    caso: "SIM-01",
    defecto: "«de la especie» doblada: el nombre, otra vez «de la especie» y el punto dos veces",
    salida: { frases: [{ segmentos: [t("El peso de la especie"), r("H01"), t("de la especie"), r("H02"), t("queda en"), r("H02"), t(", muy elevado.")] }], revisar: [] },
    patrones: ["FORMATO.VARIOS_PUNTOS"],
  },
  {
    caso: "SIM-05",
    defecto: "el ancla de la regla citada como si fuera el nombre",
    salida: {
      frases: [{ segmentos: [t("La distancia al nivel de la regla del plan vigente desde"), r("H02"), t("queda en"), r("H04"), t(", tocada.")] }],
      revisar: [{ segmentos: [t("Distancia al nivel de la regla del plan vigente desde"), r("H03")] }],
    },
    patrones: ["ETIQUETA.SIN_SUJETO"],
  },
  {
    caso: "SIM-06",
    defecto: "un ítem de «Para revisar» sin el nombre de la especie",
    salida: {
      frases: [{ segmentos: [t("La probabilidad de quedar por debajo de lo aportado queda en"), r("H03"), t(", intermedia.")] }],
      revisar: [{ segmentos: [t("Peso de la especie"), r("H02")] }],
    },
    patrones: ["ETIQUETA.SIN_SUJETO"],
  },
]);
