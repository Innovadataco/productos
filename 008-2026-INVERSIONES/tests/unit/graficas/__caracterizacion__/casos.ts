// Los casos de la prueba de caracterización de GraficaTiempo (HOJA-G-REV M6). No es una prueba.
// Datos inventados (FICTA). El HTML de cada caso, en esta carpeta, salió del código de bad45ece9 (antes de las marcas, las
// líneas de nivel y las verticales de la hoja); la prueba compara el código actual SIN esas props contra ese HTML.
import type { PropsGraficaTiempo } from "@/app/_graficas";

const DIAS_MES = ["2027-03-01", "2027-03-02", "2027-03-03", "2027-03-04", "2027-03-05", "2027-03-08", "2027-03-09", "2027-03-10"];

const base = (o: Partial<PropsGraficaTiempo>): PropsGraficaTiempo => ({
  titulo: "Gráfica FICTA",
  resumen: "Resumen con cifras inventadas.",
  dias: DIAS_MES,
  series: [],
  formatoY: (v) => `$${v}`,
  formatoEje: (v) => `e${(v / 7).toFixed(2)}`,
  formatoDia: (d) => `día ${d}`,
  formatoTick: (d, e) => `${e.tipo}:${d}`,
  ...o,
});

export const CASOS: Readonly<Record<string, PropsGraficaTiempo>> = {
  abanico: base({
    titulo: "Proyección FICTA",
    series: [
      { id: "historia", nombre: "Historia", tono: "costo", valores: [6610, 6660, 6640, 6713, null, null, null, null] },
      { id: "p50", nombre: "Mediana", tono: "valor", valores: [null, null, null, 6713, 6750, 6801, 6860, 6893] },
    ],
    bandas: [
      { id: "p5", nombre: "P5–P95", tono: "valor", intensidad: "suave", bajo: [null, null, null, 6713, 6610, 6491, 6400, 6307], alto: [null, null, null, 6713, 6900, 7077, 7200, 7313], degradado: true },
      { id: "p25", nombre: "P25–P75", tono: "valor", intensidad: "media", bajo: [null, null, null, 6713, 6690, 6660, 6640, 6620], alto: [null, null, null, 6713, 6810, 6900, 7000, 7090] },
    ],
    corte: { indice: 3, nombre: "Hoy" },
  }),
  ventana: base({
    titulo: "Valor frente al costo",
    series: [
      { id: "valor", nombre: "Valor", tono: "valor", valores: [6713, 6801, 6688, 6759, 6823, 6790, 6755, 6810] },
      { id: "costo", nombre: "Costo", tono: "costo", valores: [6617, 6617, 6617, 6741, 6741, 6741, 6741, 6741] },
    ],
    ventana: { desde: 2, hasta: 5 },
  }),
  dibujo: base({
    titulo: "Proyección en curso",
    series: [{ id: "p50", nombre: "Mediana", tono: "valor", valores: [null, 6713, 6801, 6893, 6900, 6910, 6920, 6930] }],
    bandas: [{ id: "p5", nombre: "P5–P95", tono: "valor", intensidad: "suave", bajo: [null, 6713, 6491, 6307, 6300, 6290, 6280, 6270], alto: [null, 6713, 7077, 7313, 7350, 7380, 7400, 7420] }],
    corte: { indice: 1, nombre: "Hoy" },
    dibujo: {
      series: [{ id: "p50", nombre: "Mediana", tono: "valor", valores: [null, 6713, 6757, 6803, 6850, 6870, 6890, 6910] }],
      bandas: [{ id: "p5", nombre: "P5–P95", tono: "valor", intensidad: "suave", bajo: [null, 6713, 6602, 6500, 6460, 6400, 6350, 6320], alto: [null, 6713, 6900, 7090, 7200, 7280, 7340, 7390] }],
    },
  }),
  rellenos: base({
    titulo: "Valor frente al costo y a una constante",
    series: [
      { id: "valor", nombre: "Valor", tono: "valor", valores: [6713, 6801, 6688, 6759, 6823, 6790, 6555, 6510] },
      { id: "costo", nombre: "Costo", tono: "costo", valores: [6617, 6617, 6617, 6741, 6741, 6741, 6741, 6741], trazo: "punteado" },
    ],
    rellenos: [
      { serie: "valor", contra: { serie: "costo" }, arriba: "gana", abajo: "pierde" },
      { serie: "costo", contra: { constante: 6700 }, arriba: "c1", abajo: "c2" },
    ],
  }),
  "todo-null": base({
    titulo: "Sin datos",
    series: [{ id: "vacia", nombre: "Vacía", tono: "valor", valores: [null, null, null, null, null, null, null, null] }],
  }),
};

/** Quita lo que cambia entre corridas (los ids de useId) y pone una etiqueta por línea para que el diff se lea. */
export const normalizarHtml = (html: string): string => `${html.replace(/g(?:_r_[0-9a-z]+_|r[0-9a-z]+)/g, "gID").replace(/></g, ">\n<")}\n`;
