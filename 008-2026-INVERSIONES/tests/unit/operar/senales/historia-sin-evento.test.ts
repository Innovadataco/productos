// E3b (a) · A5 · la señal 5 NUNCA emite EVENTO_EN_VENTANA (spec E3b, 17-12: no entra en la 5). `MOTIVOS_SIN_DATO.historia` lo conserva en la lista, pero `senalHistoria` no lo produce con ninguna entrada posible, y la vista
// lo dice «sin motivo registrado» como marcador si algún día llegara. Datos ficticios.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { aVistaSenales } from "@/app/operar/decision/vista-senales";
import { senalHistoria, type EntradaHistoria } from "@/operar/senales/historia";
import type { CierreDelDia } from "@/operar/senales/tendencia";
import type { UmbralesSenales } from "@/operar/senales/tipos";
import { conSenal } from "../decision/apoyo/senales.ficticio";
import { LISTA_V3_CON_TABLA, senalesDuenoV3 } from "../decision/apoyo/senales-v3.ficticio";
import { D } from "./apoyo/tarifas.ficticio";
import { filaDe } from "./apoyo/umbrales.ficticio";

const DIA_MS = 86_400_000;
const HOY = "2026-12-15";
const HOY_MS = Date.UTC(2026, 11, 15);
const diaAtras = (n: number): string => new Date(HOY_MS - n * DIA_MS).toISOString().slice(0, 10);
const serie = (n: number, precioDe: (atras: number) => number): readonly CierreDelDia[] =>
  Array.from({ length: n }, (_, i) => n - 1 - i).map((atras) => ({ dia: diaAtras(atras), precio: D(precioDe(atras)) }));
const FILA: UmbralesSenales = await filaDe({ historiaDistanciaPctAviso: 10 });

const motivos = (entrada: EntradaHistoria): (string | null)[] => {
  const s = senalHistoria(entrada) as { motivoSinDato: string | null };
  return [s.motivoSinDato];
};

describe("senalHistoria no emite EVENTO_EN_VENTANA con ninguna entrada", () => {
  const CASOS: readonly [string, EntradaHistoria, string | null][] = [
    ["sin fila de umbrales", { cierres: serie(231, () => 150), hoy: HOY, precio: D("150"), umbrales: null }, "SIN_UMBRALES"],
    ["sin fila y sin cierres", { cierres: [], hoy: HOY, precio: D("150"), umbrales: null }, "SIN_UMBRALES"],
    ["historia insuficiente (199)", { cierres: serie(199, () => 150), hoy: HOY, precio: D("150"), umbrales: FILA }, "HISTORIA_INSUFICIENTE"],
    ["sin cierres", { cierres: [], hoy: HOY, precio: D("150"), umbrales: FILA }, "HISTORIA_INSUFICIENTE"],
    ["con aviso (a 2 % del máximo)", { cierres: serie(231, (a) => (a === 100 ? 200 : 150)), hoy: HOY, precio: D("196"), umbrales: FILA }, null],
    ["sin aviso (en el medio)", { cierres: serie(231, (a) => (a === 100 ? 200 : a === 90 ? 100 : 150)), hoy: HOY, precio: D("150"), umbrales: FILA }, null],
    ["sobre el máximo", { cierres: serie(231, (a) => (a === 100 ? 200 : 150)), hoy: HOY, precio: D("260"), umbrales: FILA }, null],
    ["bajo el mínimo", { cierres: serie(231, (a) => (a === 100 ? 200 : a === 90 ? 100 : 150)), hoy: HOY, precio: D("50"), umbrales: FILA }, null],
    // alrededor de un evento (un salto de precio de 50 % de un día al otro, como un split o un pago de dividendo extraordinario): la 5 no mira eventos
    ["con un salto de precio alrededor de un evento", { cierres: serie(231, (a) => (a > 60 ? 300 : 150)), hoy: HOY, precio: D("150"), umbrales: FILA }, null],
    ["con un hueco de días (sin cierres durante un evento)", { cierres: serie(231, () => 150).filter((_, i) => i < 100 || i > 130), hoy: HOY, precio: D("150"), umbrales: FILA }, null],
  ];
  it.each(CASOS)("%s: el motivo no es EVENTO_EN_VENTANA", (_n, entrada, esperado) => {
    const m = motivos(entrada);
    expect(m).not.toContain("EVENTO_EN_VENTANA");
    expect(m).toEqual([esperado]);
  });
  it("barrido: de 0 a 260 cierres, con y sin fila, con el precio en cada zona del rango, ninguno emite EVENTO_EN_VENTANA", () => {
    const vistos = new Set<string | null>();
    for (const n of [0, 1, 2, 50, 198, 199, 200, 201, 231, 260]) {
      for (const umbrales of [null, FILA]) {
        for (const precio of ["1", "99", "100", "150", "199", "200", "201", "5000"]) {
          const m = motivos({ cierres: serie(n, (a) => (a % 7 === 0 ? 200 : a % 11 === 0 ? 100 : 150)), hoy: HOY, precio: D(precio), umbrales });
          expect(m).not.toContain("EVENTO_EN_VENTANA");
          m.forEach((x) => vistos.add(x));
        }
      }
    }
    expect(vistos).toEqual(new Set([null, "HISTORIA_INSUFICIENTE", "SIN_UMBRALES"])); // control: el barrido recorrió todos los caminos
  });
  it("el código de la señal 5 ni siquiera nombra ese motivo", () => {
    const fuente = readFileSync(join(process.cwd(), "src", "operar", "senales", "historia.ts"), "utf8");
    expect(fuente).not.toContain("EVENTO_EN_VENTANA");
  });
});

describe("la vista, si el motivo llegara de todos modos, lo dice como marcador", () => {
  it("«Sin dato: historia, sin motivo registrado» (no inventa un texto)", () => {
    const marcador = { clave: "historia", estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: "EVENTO_EN_VENTANA" };
    const v = aVistaSenales(senalesDuenoV3(conSenal(LISTA_V3_CON_TABLA, marcador)))!;
    expect(v).not.toBeNull();
    expect(v.sinDato).toBe("Sin dato: historia, sin motivo registrado");
  });
});
