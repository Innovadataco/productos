// @vitest-environment jsdom
// HOJA-G-REV B4 · GraficaHoja le pasa a GraficaTiempo las MISMAS referencias (series, marcas, líneas, verticales) mientras no
// cambie lo que las arma: GraficaTiempo memoriza la leyenda, la tabla y el texto del deslizador por esas referencias, y un
// arreglo nuevo en cada pintada los vuelve a armar. Se observa lo que recibe GraficaTiempo. Datos inventados (FICTA).
import { act, createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PropsGraficaTiempo } from "@/app/_graficas";
import { GraficaHoja, type PropsGraficaHoja } from "@/app/operar/hoja/GraficaHoja";
import { montar, movimiento, texto, type Montaje } from "../../graficas/dom";

const recibidas: PropsGraficaTiempo[] = [];
vi.mock("@/app/_graficas", async (original) => {
  const real = await original<typeof import("@/app/_graficas")>();
  return { ...real, GraficaTiempo: (p: PropsGraficaTiempo) => { recibidas.push(p); return real.GraficaTiempo(p); } };
});

const DIAS = ["2027-03-01", "2027-03-02", "2027-03-03", "2027-03-04", "2027-03-05"];
const props = (o: Partial<PropsGraficaHoja> = {}): PropsGraficaHoja => ({
  nemo: "FICTA",
  cierres: { dias: DIAS, valores: [1000, 1010, 1005, 1020, 1030] },
  ordenes: [{ id: "o1", fecha: "2027-03-02", lado: "COMPRA", cantidad: 10, precio: 1010, resultado: null }],
  fechasEx: [],
  costoPromedio: 1010,
  regla: null,
  ...o,
});

let m: Montaje;
beforeEach(() => {
  recibidas.length = 0;
  movimiento(true);
  m = montar();
});
afterEach(() => {
  m.desmontar();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("GraficaHoja · referencias estables hacia GraficaTiempo", () => {
  it("B4 · al cambiar de rango (se pinta de nuevo) series, marcas, líneas y verticales son las mismas referencias", async () => {
    await m.pintar(createElement(GraficaHoja, props()));
    const boton = (t: string) => [...m.contenedor.querySelectorAll<HTMLButtonElement>("[role=group] button")].find((b) => texto(b) === t)!;
    await act(async () => boton("1M").click());
    await act(async () => boton("Todo").click());
    expect(recibidas.length).toBeGreaterThanOrEqual(3);
    const [primera, ...otras] = recibidas;
    for (const p of otras) {
      expect(p.series).toBe(primera!.series);
      expect(p.marcas).toBe(primera!.marcas);
      expect(p.lineas).toBe(primera!.lineas);
      expect(p.verticales).toBe(primera!.verticales);
    }
  });

  it("B4 · si cambian los cierres, la serie sí es nueva", async () => {
    await m.pintar(createElement(GraficaHoja, props()));
    const antes = recibidas[recibidas.length - 1]!.series;
    await m.pintar(createElement(GraficaHoja, props({ cierres: { dias: DIAS, valores: [1000, 1010, 1005, 1020, 1040] } })));
    const despues = recibidas[recibidas.length - 1]!.series;
    expect(despues).not.toBe(antes);
    expect(despues[0]!.valores[4]).toBe(1040);
  });
});
