// El camino único de escritura con una base falsa (sin base real): filtra antes lo que la base rechazaría (futuro o de más de 6 años), no pierde los
// demás eventos de una especie si la base rechaza uno (los reintenta de a uno) y cuenta los valores vigentes que difieren de lo que Yahoo publica hoy.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { TOPE_FILAS_POR_ESPECIE, guardarDividendos } from "@/dividendos/captura/guardar";
import type { DividendoYahoo } from "@/dividendos/captura/yahoo-div";

const AHORA = new Date("2027-06-30T17:00:00Z");
const d = (iso: string, valor: string): DividendoYahoo => ({ instante: new Date(iso), valor });
type Fila = { instante: Date; valor: Prisma.Decimal; traidoEn: Date };

function baseFalsa(existentes: Fila[] = [], rechaza: (valor: string) => boolean = () => false) {
  const llamadas: string[][] = [];
  const busquedas: Array<Record<string, unknown>> = [];
  const db = {
    dividendoYahoo: {
      findMany: async (args: Record<string, unknown>) => {
        busquedas.push(args);
        return existentes;
      },
      createMany: async ({ data }: { data: Array<{ valor: Prisma.Decimal }> }) => {
        llamadas.push(data.map((x) => x.valor.toString()));
        if (data.some((x) => rechaza(x.valor.toString()))) throw Object.assign(new Error("dividendo_yahoo: no hay dividendos del futuro"), { code: "P2004" });
        return { count: data.length };
      },
    },
  };
  return { db: db as never, llamadas, busquedas };
}

describe("guardarDividendos · filtra antes lo que la base rechazaría", () => {
  it("un evento del futuro (más de un minuto) o de más de 6 años ni se intenta: se cuenta como fuera de ventana y el resto entra", async () => {
    const { db, llamadas } = baseFalsa();
    const r = await guardarDividendos(db, "esp", [d("2027-03-10T14:30:00Z", "10"), d("2027-06-30T17:02:00Z", "11"), d("2020-06-29T14:30:00Z", "12"), d("2027-06-30T17:00:30Z", "13")], AHORA);
    expect(llamadas).toEqual([["10", "13"]]);
    expect(r).toMatchObject({ nuevos: 2, fueraDeVentana: 2, rechazados: 0 });
  });

  it("si todo está fuera de ventana no toca la base", async () => {
    const { db, llamadas } = baseFalsa();
    const r = await guardarDividendos(db, "esp", [d("2030-01-01T00:00:00Z", "10")], AHORA);
    expect(llamadas).toEqual([]);
    expect(r).toMatchObject({ nuevos: 0, fueraDeVentana: 1 });
  });
});

describe("guardarDividendos · el rechazo de la base no pierde los demás eventos de la especie", () => {
  it("si el lote falla por un evento, se reintenta de a uno: entran los buenos y el rechazado se cuenta", async () => {
    const { db, llamadas } = baseFalsa([], (v) => v === "11");
    const r = await guardarDividendos(db, "esp", [d("2027-03-10T14:30:00Z", "10"), d("2027-03-11T14:30:00Z", "11"), d("2027-03-12T14:30:00Z", "12")], AHORA);
    expect(llamadas).toEqual([["10", "11", "12"], ["10"], ["11"], ["12"]]);
    expect(r).toMatchObject({ nuevos: 2, rechazados: 1 });
  });

  it("un error que no es un rechazo de dato (permisos, conexión) se propaga", async () => {
    const db = { dividendoYahoo: { findMany: async () => [], createMany: async () => { throw Object.assign(new Error("permission denied for table dividendo_yahoo"), { code: "P2010", meta: { code: "42501" } }); } } };
    await expect(guardarDividendos(db as never, "esp", [d("2027-03-10T14:30:00Z", "10")], AHORA)).rejects.toThrow("permission denied");
  });
});

describe("guardarDividendos · valor vigente distinto del que publica Yahoo hoy", () => {
  const fila = (iso: string, valor: string, traido: string): Fila => ({ instante: new Date(iso), valor: new Prisma.Decimal(valor), traidoEn: new Date(traido) });

  it("Yahoo volvió al valor anterior (A → B → A): la fila A ya existe y no entra, pero la vigente sigue siendo B: se cuenta", async () => {
    const { db } = baseFalsa([fila("2027-03-10T14:30:00Z", "100", "2027-03-11T00:00:00Z"), fila("2027-03-10T14:30:00Z", "120", "2027-04-01T00:00:00Z")]);
    const r = await guardarDividendos(db, "esp", [d("2027-03-10T14:30:00Z", "100")], AHORA);
    expect(r.vigentesDistintos).toBe(1);
  });

  it("si Yahoo publica la vigente, o un valor nuevo (que pasa a ser la vigente), no se cuenta", async () => {
    const { db } = baseFalsa([fila("2027-03-10T14:30:00Z", "100", "2027-03-11T00:00:00Z"), fila("2027-03-10T14:30:00Z", "120", "2027-04-01T00:00:00Z")]);
    expect((await guardarDividendos(db, "esp", [d("2027-03-10T14:30:00Z", "120")], AHORA)).vigentesDistintos).toBe(0);
    expect((await guardarDividendos(db, "esp", [d("2027-03-10T14:30:00Z", "130")], AHORA)).vigentesDistintos).toBe(0);
  });
});

describe("guardarDividendos · la lectura de lo guardado tiene tope (por especie)", () => {
  const fila = (i: number): Fila => ({ instante: new Date(Date.UTC(2023, 0, 1) + i * 86_400_000), valor: new Prisma.Decimal(i + 1), traidoEn: new Date("2027-03-01T00:00:00Z") });

  it("pide a lo sumo TOPE + 1 filas, las más recientes primero", async () => {
    const { db, busquedas } = baseFalsa();
    await guardarDividendos(db, "esp", [d("2027-03-10T14:30:00Z", "10")], AHORA);
    expect(TOPE_FILAS_POR_ESPECIE).toBe(2000);
    expect(busquedas[0]).toMatchObject({ take: TOPE_FILAS_POR_ESPECIE + 1, orderBy: { instante: "desc" } });
  });

  it("con el tope justo no hay aviso; con una fila de más, `truncada` y se trabaja con las primeras TOPE", async () => {
    const justo = baseFalsa(Array.from({ length: TOPE_FILAS_POR_ESPECIE }, (_, i) => fila(i)));
    expect((await guardarDividendos(justo.db, "esp", [], AHORA)).truncada).toBe(false);
    const pasado = baseFalsa(Array.from({ length: TOPE_FILAS_POR_ESPECIE + 1 }, (_, i) => fila(i)));
    const r = await guardarDividendos(pasado.db, "esp", [], AHORA);
    expect(r.truncada).toBe(true);
    expect(r.yaNoPublicados).toBe(TOPE_FILAS_POR_ESPECIE);
  });
});

describe("guardarDividendos · corregidos cuenta lo realmente insertado", () => {
  it("si la base rechaza una de dos correcciones, solo la que entró es corregida", async () => {
    const f = (iso: string, valor: string): Fila => ({ instante: new Date(iso), valor: new Prisma.Decimal(valor), traidoEn: new Date("2027-03-11T00:00:00Z") });
    const { db } = baseFalsa([f("2027-03-10T14:30:00Z", "100"), f("2027-03-11T14:30:00Z", "100")], (v) => v === "121");
    const r = await guardarDividendos(db, "esp", [d("2027-03-10T14:30:00Z", "120"), d("2027-03-11T14:30:00Z", "121")], AHORA);
    expect(r).toMatchObject({ nuevos: 1, rechazados: 1, corregidos: 1 });
  });
});
