// La serie de cierres de la hoja de vida (HOJA-G): rangos 1M · 3M · 6M · 1A · Todo recortados en el cliente sin volver a
// pedir, y cada hecho (orden o fecha ex) ubicado en su rueda. Puro. Datos inventados (FICTA).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { RANGOS_HOJA, armarSerieHoja, type EntradaSerieHoja } from "@/operar/hoja/serie";

/** Ruedas (lunes a viernes, sin festivos) entre dos días, y un cierre inventado que sube de a 1. */
function ruedas(desde: string, hasta: string): { dias: string[]; valores: number[] } {
  const dias: string[] = [];
  for (let t = Date.parse(`${desde}T00:00:00Z`); t <= Date.parse(`${hasta}T00:00:00Z`); t += 86_400_000) {
    const d = new Date(t);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) dias.push(d.toISOString().slice(0, 10));
  }
  return { dias, valores: dias.map((_, i) => 1000 + i) };
}

const LARGA = ruedas("2026-01-05", "2027-03-31");
const entrada = (o: Partial<EntradaSerieHoja> = {}): EntradaSerieHoja => ({ cierres: LARGA, ordenes: [], fechasEx: [], ...o });

describe("rangos de la hoja", () => {
  it("son 1M · 3M · 6M · 1A · Todo, los del tablero", () => {
    expect(RANGOS_HOJA.map(([clave]) => clave)).toEqual(["1M", "3M", "6M", "1A", "TODO"]);
  });

  it("cada rango empieza en la primera rueda desde su fecha objetivo (meses de calendario hacia atrás del último cierre)", () => {
    const s = armarSerieHoja(entrada());
    const por = Object.fromEntries(s.rangos.map((r) => [r.clave, r]));
    expect(s.rangos.map((r) => r.clave)).toEqual(["1M", "3M", "6M", "1A", "TODO"]);
    expect(por["1M"]!.desde).toBe("2027-03-01");
    expect(por["3M"]!.desde).toBe("2026-12-31");
    expect(por["6M"]!.desde).toBe("2026-09-30");
    expect(por["1A"]!.desde).toBe("2026-03-31");
    expect(por["TODO"]!.desde).toBe("2026-01-05");
    for (const r of s.rangos) expect(s.dias[r.inicio]).toBe(r.desde);
    expect(s.rangos.every((r) => r.cubre)).toBe(true);
  });

  it("el recorte es una ventana sobre la misma serie: no se vuelve a pedir ni se copia", () => {
    const s = armarSerieHoja(entrada());
    expect(s.dias).toEqual(LARGA.dias);
    expect(s.valores).toEqual(LARGA.valores);
    expect(s.ultimo).toBe(s.dias.length - 1);
  });

  it("una historia corta no cubre los rangos largos y lo dice con el primer día", () => {
    const s = armarSerieHoja(entrada({ cierres: ruedas("2027-02-26", "2027-03-31") }));
    const cubre = Object.fromEntries(s.rangos.map((r) => [r.clave, r.cubre]));
    expect(cubre).toEqual({ "1M": true, "3M": false, "6M": false, "1A": false, TODO: true });
    expect(s.primerDia).toBe("2027-02-26");
    // Un rango que no cubre arranca en la primera rueda (no hay otra).
    expect(s.rangos.find((r) => r.clave === "1A")!.inicio).toBe(0);
  });

  it("sin cierres no hay rangos ni ventana", () => {
    const s = armarSerieHoja(entrada({ cierres: { dias: [], valores: [] } }));
    expect(s.rangos).toEqual([]);
    expect(s.dias).toEqual([]);
    expect(s.primerDia).toBeNull();
  });

  it("un último cierre a mitad de mes también resta meses de calendario", () => {
    const s = armarSerieHoja(entrada({ cierres: ruedas("2026-12-01", "2027-03-17") }));
    expect(s.rangos.find((r) => r.clave === "3M")!.desde).toBe("2026-12-17");
  });
});

describe("la serie de cierres", () => {
  it("ordena por día, se queda con el último cierre de un día repetido y vuelve null lo que no es cifra", () => {
    const s = armarSerieHoja(entrada({ cierres: { dias: ["2027-03-03", "2027-03-01", "2027-03-02", "2027-03-02"], valores: [30, 10, 20, 21] } }));
    expect(s.dias).toEqual(["2027-03-01", "2027-03-02", "2027-03-03"]);
    expect(s.valores).toEqual([10, 21, 30]);
    const roto = armarSerieHoja(entrada({ cierres: { dias: ["2027-03-01", "2027-03-02"], valores: [10, Number.NaN] } }));
    expect(roto.valores).toEqual([10, null]);
  });

  it("M5 · dias y valores de distinto largo no tumban la pantalla: no se puede alinear, se descartan todas las filas y se cuentan", () => {
    const s = armarSerieHoja(entrada({ cierres: { dias: ["2027-03-01", "2027-03-02", "2027-03-03"], valores: [10, 20] } }));
    expect(s.dias).toEqual([]);
    expect(s.valores).toEqual([]);
    expect(s.primerDia).toBeNull();
    expect(s.rangos).toEqual([]);
    expect(s.descartadas).toBe(3);
  });

  it("M5 · una fecha inválida (formato, mes 13, 2026-02-31 con ida y vuelta, año 0026) descarta solo esa fila y se cuenta", () => {
    const malas = ["no es fecha", "2027-13-01", "2026-02-31", "0026-01-01", "2027-3-1", ""];
    const s = armarSerieHoja(entrada({ cierres: { dias: ["2027-03-01", ...malas, "2027-03-02"], valores: [10, 1, 2, 3, 4, 5, 6, 20] } }));
    expect(s.dias).toEqual(["2027-03-01", "2027-03-02"]);
    expect(s.valores).toEqual([10, 20]);
    expect(s.descartadas).toBe(malas.length);
  });

  it("M5 · el 29 de febrero solo vale en año bisiesto", () => {
    const s = armarSerieHoja(entrada({ cierres: { dias: ["2028-02-29", "2027-02-29"], valores: [1, 2] } }));
    expect(s.dias).toEqual(["2028-02-29"]);
    expect(s.descartadas).toBe(1);
  });

  it("M5 · sin nada malo, descartadas es 0", () => {
    expect(armarSerieHoja(entrada()).descartadas).toBe(0);
  });

  it("aguanta un rango largo (cinco años de ruedas) sin lentitud", () => {
    const t0 = Date.now();
    const s = armarSerieHoja(entrada({ cierres: ruedas("2022-01-03", "2027-03-31") }));
    expect(s.dias.length).toBeGreaterThan(1300);
    expect(Date.now() - t0).toBeLessThan(500);
  });
});

describe("los hechos en su rueda", () => {
  const ordenes = [
    { id: "o1", fecha: "2026-06-02", lado: "COMPRA", cantidad: 100, precio: 1100, resultado: null },
    { id: "o2", fecha: "2026-06-06", lado: "VENTA", cantidad: 40, precio: 1110, resultado: 350 }, // sábado
    { id: "o3", fecha: "2025-12-30", lado: "COMPRA", cantidad: 5, precio: 900, resultado: null }, // antes de la serie
  ] as const;
  const fechasEx = [
    { id: "x1", fecha: "2026-09-10", valor: 12, resultado: 720 },
    { id: "x2", fecha: "2027-04-15", valor: 12, resultado: null }, // después del último cierre
  ];

  it("cada hecho trae su rueda; el de un día sin rueda va a la siguiente y el de fuera queda sin rueda", () => {
    const s = armarSerieHoja(entrada({ ordenes: [...ordenes], fechasEx }));
    const por = Object.fromEntries(s.hechos.map((h) => [h.id, h]));
    expect(por["orden:o1"]).toMatchObject({ tipo: "compra", fecha: "2026-06-02", rueda: "2026-06-02", fuera: false });
    expect(s.dias[por["orden:o1"]!.indice!]).toBe("2026-06-02");
    expect(por["orden:o2"]).toMatchObject({ tipo: "venta", fecha: "2026-06-06", rueda: "2026-06-08", fuera: false, resultado: 350 });
    expect(por["orden:o3"]).toMatchObject({ tipo: "compra", indice: null, rueda: null, fuera: true });
    expect(por["ex:x1"]).toMatchObject({ tipo: "dividendo", precio: 12, resultado: 720, fuera: false });
    // B6 · x2 es una fecha ex FUTURA (después del último cierre): no es un hecho de la serie.
    expect(por["ex:x2"]).toBeUndefined();
  });

  it("van por fecha (y, el mismo día, compra, venta y dividendo) con ids que no chocan entre órdenes y fechas ex", () => {
    const s = armarSerieHoja(entrada({
      ordenes: [{ id: "a", fecha: "2026-06-02", lado: "VENTA", cantidad: 1, precio: 1, resultado: 1 }, { id: "b", fecha: "2026-06-02", lado: "COMPRA", cantidad: 1, precio: 1, resultado: null }],
      fechasEx: [{ id: "a", fecha: "2026-06-02", valor: 1, resultado: null }],
    }));
    expect(s.hechos.map((h) => h.tipo)).toEqual(["compra", "venta", "dividendo"]);
    expect(new Set(s.hechos.map((h) => h.id)).size).toBe(3);
  });

  it("sin cierres todo queda fuera de la serie (solo a la tabla)", () => {
    const s = armarSerieHoja(entrada({ cierres: { dias: [], valores: [] }, ordenes: [...ordenes], fechasEx }));
    expect(s.hechos.every((h) => h.fuera && h.indice === null)).toBe(true);
    expect(s.hechos).toHaveLength(5);
  });

  it("M5 · un lado que no es compra ni venta no se dibuja como compra ni tumba la pantalla: la orden se descarta y se cuenta", () => {
    const s = armarSerieHoja(entrada({ ordenes: [
      { id: "z", fecha: "2026-06-02", lado: "OTRO" as never, cantidad: 1, precio: 1, resultado: null },
      { id: "ok", fecha: "2026-06-02", lado: "COMPRA", cantidad: 1, precio: 1, resultado: null },
    ] }));
    expect(s.hechos.map((h) => h.id)).toEqual(["orden:ok"]);
    expect(s.descartadas).toBe(1);
  });

  it("M5 · una orden, una fecha ex o una escisión con fecha inválida se descartan y se suman a las descartadas", () => {
    const s = armarSerieHoja(entrada({
      ordenes: [{ id: "o", fecha: "2026-02-31", lado: "COMPRA", cantidad: 1, precio: 1, resultado: null }],
      fechasEx: [{ id: "x", fecha: "mañana", valor: 1, resultado: null }, { id: "bien", fecha: "2026-09-10", valor: 1, resultado: null }],
      escisiones: [{ id: "e", fecha: "2026-13-40" }],
    }));
    expect(s.hechos.map((h) => h.id)).toEqual(["ex:bien"]);
    expect(s.escisiones).toEqual([]);
    expect(s.descartadas).toBe(3);
  });
});

describe("la escisión", () => {
  it("no es una marca: va aparte, con su rueda; la de un día sin rueda va a la siguiente y la de fuera queda fuera", () => {
    const s = armarSerieHoja(entrada({ escisiones: [{ id: "e2", fecha: "2025-01-10" }, { id: "e1", fecha: "2026-06-06" }] }));
    expect(s.hechos).toEqual([]);
    expect(s.escisiones).toEqual([
      { id: "escision:e2", fecha: "2025-01-10", indice: null, rueda: null, fuera: true },
      { id: "escision:e1", fecha: "2026-06-06", indice: s.dias.indexOf("2026-06-08"), rueda: "2026-06-08", fuera: false },
    ]);
  });
  it("sin escisiones, la lista queda vacía", () => {
    expect(armarSerieHoja(entrada()).escisiones).toEqual([]);
  });
});

describe("B6 · las fechas ex futuras no son hechos", () => {
  const ex = (id: string, fecha: string) => ({ id, fecha, valor: 12, resultado: null });
  it("sin `hoy`, una fecha ex después del último cierre no es un hecho; la del último día sí", () => {
    const s = armarSerieHoja(entrada({ cierres: ruedas("2027-03-01", "2027-03-31"), fechasEx: [ex("ultimo", "2027-03-31"), ex("futura", "2027-04-01"), ex("pasada", "2027-03-10")] }));
    expect(s.hechos.map((h) => h.id)).toEqual(["ex:pasada", "ex:ultimo"]);
    expect(s.descartadas).toBe(0);
  });
  it("con `hoy`, la que está después de hoy no es un hecho y la de hoy sí", () => {
    const s = armarSerieHoja(entrada({ hoy: "2027-03-10", fechasEx: [ex("hoy", "2027-03-10"), ex("manana", "2027-03-11"), ex("antes", "2027-03-09")] }));
    expect(s.hechos.map((h) => h.id)).toEqual(["ex:antes", "ex:hoy"]);
  });
  it("una orden posterior al último cierre sí es un hecho (ya pasó): queda fuera de la serie, solo en la tabla", () => {
    const s = armarSerieHoja(entrada({ cierres: ruedas("2027-03-01", "2027-03-31"), ordenes: [{ id: "o", fecha: "2027-04-05", lado: "COMPRA", cantidad: 1, precio: 1, resultado: null }] }));
    expect(s.hechos.map((h) => [h.id, h.fuera])).toEqual([["orden:o", true]]);
  });
});

describe("el dividendo", () => {
  it("solo trae la fecha ex: el pago no es un hecho ni una marca", () => {
    const s = armarSerieHoja(entrada({ fechasEx: [{ id: "x1", fecha: "2026-09-10", valor: 12, resultado: null }] }));
    expect(s.hechos.map((h) => [h.tipo, h.fecha])).toEqual([["dividendo", "2026-09-10"]]);
  });
});

describe("frontera del módulo", () => {
  it("serie.ts es puro: no importa Prisma, la base ni el servidor (llega al navegador por GraficaHoja)", () => {
    const fuente = readFileSync(fileURLToPath(new URL("../../../../src/operar/hoja/serie.ts", import.meta.url)), "utf8");
    const importaciones = [...fuente.matchAll(/^\s*(?:import|export)\s+(type\s+)?(?:[^"';]*?\s+from\s+)?["']([^"']+)["']/gm)].map((x) => ({ tipo: Boolean(x[1]), de: x[2]! }));
    expect(importaciones.filter((i) => !i.tipo).map((i) => i.de).sort()).toEqual(["./dia", "@/app/_graficas/marcas", "@/tablero/rangos"]); // «./dia»: H10-REV B5, el día AAAA-MM-DD en un solo lugar (puro)
    expect(fuente).not.toMatch(/@prisma|server-only|@\/lib\/|@\/auth\//);
  });
});
