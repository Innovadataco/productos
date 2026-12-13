// Lo que lee /edicion/decretos (D1, R7) con una base de mentira: las especies (acciones registradas), el historial con sus textos
// (etiqueta, chip, valor en es-CO, fecha en hora de Colombia, «Por»), el decreto que se abre con ?cargar= (sus cuotas vigentes con
// la versión de partida; las anuladas, reservadas) y lo que se puede anular. Solo lectura. Datos inventados.
import { Prisma, type PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { datosEdicionDecretos } from "@/app/edicion/decretos/datos";

const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);
const v = (c: Record<string, unknown>) => ({
  id: "x", instrumentoId: "i-a", instrumento: { nemotecnico: "FICTICIAA" }, tipo: "ORDINARIO", fechaAnuncio: dia("2027-01-12"), cuota: 1, version: 1, moneda: "COP",
  valorPorAccion: new Prisma.Decimal("44"), fechaEx: dia("2027-03-15"), fechaPago: dia("2027-03-29"), referenciaOficial: "sfc:ficticio-000001", nota: null,
  anulada: false, registradoEn: new Date("2027-01-12T14:10:00Z"), reemplazadoEn: null, registradoPor: { rol: "DUENO" },
  filaFuente: { primeraCarga: { cargadoPor: { rol: "DUENO" } } }, ...c,
});
const FILAS = [
  v({ id: "a1v1", version: 1, valorPorAccion: new Prisma.Decimal("40"), reemplazadoEn: new Date("2027-01-20T21:42:00Z") }),
  v({ id: "a1v2", version: 2, registradoEn: new Date("2027-01-20T21:42:00Z"), nota: "primera nota" }),
  v({ id: "a2v1", cuota: 2, valorPorAccion: new Prisma.Decimal("1234.5"), fechaEx: dia("2027-12-14"), fechaPago: dia("2027-12-28"), referenciaOficial: "https://www.superfinanciera.gov.co/ficticio/x", nota: "primera nota" }),
  v({ id: "a3v1", cuota: 3, version: 1, valorPorAccion: new Prisma.Decimal("9"), reemplazadoEn: new Date("2027-02-01T15:00:00Z") }),
  v({ id: "a3v2", cuota: 3, version: 2, valorPorAccion: new Prisma.Decimal("9"), anulada: true, nota: "duplicado" }),
  v({ id: "b1v1", instrumentoId: "i-b", instrumento: { nemotecnico: "FICTICIAB" }, tipo: "EXTRAORDINARIO", fechaAnuncio: dia("2027-02-02"), valorPorAccion: new Prisma.Decimal("0.000317"), registradoPor: null, filaFuente: null }),
];

function baseFalsa(filas: readonly Record<string, unknown>[] = FILAS) {
  const escrituras: string[] = [];
  const db = {
    instrumento: { findMany: async () => [{ id: "i-a", nemotecnico: "FICTICIAA" }, { id: "i-b", nemotecnico: "FICTICIAB" }] },
    dividendoDecretado: { findMany: async () => filas },
    $executeRaw: async () => escrituras.push("raw"),
  } as unknown as Pick<PrismaClient, "dividendoDecretado" | "instrumento">;
  return { db, escrituras };
}
const LISTA = "FICTICIAA|ORDINARIO|2027-01-12";

describe("datos de /edicion/decretos", () => {
  it("las especies son las acciones registradas, por nemotécnico", async () => {
    const d = await datosEdicionDecretos(baseFalsa().db, {});
    expect(d.especies).toEqual([{ id: "i-a", nemotecnico: "FICTICIAA" }, { id: "i-b", nemotecnico: "FICTICIAB" }]);
  });

  it("el historial: etiqueta (ord. o extra.), estado, valor en es-CO, fechas, hora de Colombia y «Por»", async () => {
    const d = await datosEdicionDecretos(baseFalsa().db, {});
    const fila = (id: string) => d.historial.find((h) => h.id === id)!;
    expect(fila("a1v1")).toMatchObject({ etiqueta: "FICTICIAA ord. 1 · v1", estado: "REEMPLAZADA", reemplazadaEl: "20-ene-2027", valor: "$ 40", fechaEx: "15-mar-2027", registrada: "12-ene-2027 09:10", por: "Dueño", nota: null, cargar: null });
    expect(fila("a1v2")).toMatchObject({ etiqueta: "FICTICIAA ord. 1 · v2", estado: "VIGENTE", reemplazadaEl: null, nota: "primera nota", cargar: LISTA });
    expect(fila("a2v1")).toMatchObject({ valor: "$ 1.234,5", fechaEx: "14-dic-2027" });
    expect(fila("a3v2")).toMatchObject({ estado: "ANULADA", nota: "duplicado", cargar: null });
    expect(fila("b1v1")).toMatchObject({ etiqueta: "FICTICIAB extra. 1 · v1", valor: "$ 0,000317", por: "—" });
  });

  it("el día del retiro se cuenta en Colombia: las 21:42 UTC del 20 son el 20; las 03:00 UTC del 21 todavía el 20", async () => {
    const d = await datosEdicionDecretos(baseFalsa([v({ id: "n", reemplazadoEn: new Date("2027-01-21T03:00:00Z") })]).db, {});
    expect(d.historial[0]).toMatchObject({ estado: "REEMPLAZADA", reemplazadaEl: "20-ene-2027" });
  });

  it("sin ?cargar=: el formulario vacío, con una cuota en blanco", async () => {
    const d = await datosEdicionDecretos(baseFalsa().db, {});
    expect(d.formulario).toEqual({ especie: "", tipo: "ORDINARIO", fechaAnuncio: "", moneda: "COP", referencia: "", nota: "", existente: false, reservadas: [], cuotas: [{ cuota: 1, valor: "", fechaEx: "", fechaPago: "", versionBase: 0 }] });
  });

  it("?cargar=: el decreto con sus cuotas vigentes (valor en es-CO y versión de partida) y las anuladas reservadas", async () => {
    const d = await datosEdicionDecretos(baseFalsa().db, { cargar: LISTA });
    expect(d.formulario).toEqual({
      especie: "FICTICIAA", tipo: "ORDINARIO", fechaAnuncio: "2027-01-12", moneda: "COP", referencia: "sfc:ficticio-000001", nota: "primera nota", existente: true, reservadas: [3],
      cuotas: [
        { cuota: 1, valor: "44", fechaEx: "2027-03-15", fechaPago: "2027-03-29", versionBase: 2 },
        { cuota: 2, valor: "1.234,5", fechaEx: "2027-12-14", fechaPago: "2027-12-28", versionBase: 1 },
      ],
    });
  });

  it("un ?cargar= mal formado, repetido o de un decreto que no existe da el formulario vacío (nunca falla)", async () => {
    const { db } = baseFalsa();
    for (const cargar of ["basura", "FICTICIAA|ORDINARIO", "FICTICIAA|OTRO|2027-01-12", "FICTICIAZ|ORDINARIO|2027-01-12", "FICTICIAA|ORDINARIO|2027-13-45", ["a", "b"], ""]) {
      expect((await datosEdicionDecretos(db, { cargar })).formulario.existente, JSON.stringify(cargar)).toBe(false);
    }
  });

  it("las cuotas por anular son las vigentes sin anular, con sus valores y su versión", async () => {
    const d = await datosEdicionDecretos(baseFalsa().db, {});
    expect(d.anulables.map((a) => [a.etiqueta, a.cuota.versionBase])).toEqual([["FICTICIAA ord. 1 · v2", 2], ["FICTICIAA ord. 2 · v1", 1], ["FICTICIAB extra. 1 · v1", 1]]);
    expect(d.anulables[0]).toMatchObject({ decreto: { especie: "FICTICIAA", tipo: "ORDINARIO", fechaAnuncio: "2027-01-12", moneda: "COP", referencia: "sfc:ficticio-000001" }, cuota: { cuota: 1, valor: "44", fechaEx: "2027-03-15", fechaPago: "2027-03-29" } });
  });

  it("?guardada=: «1» y «sin-cambios» se reconocen; cualquier otra cosa, nada", async () => {
    const { db } = baseFalsa();
    expect((await datosEdicionDecretos(db, { guardada: "1" })).guardada).toBe("GUARDADA");
    expect((await datosEdicionDecretos(db, { guardada: "sin-cambios" })).guardada).toBe("SIN_CAMBIOS");
    for (const guardada of [undefined, "", "2", "<b>", ["1", "1"]]) expect((await datosEdicionDecretos(db, { guardada })).guardada, JSON.stringify(guardada)).toBeNull();
  });

  it("solo lee: no escribe nada", async () => {
    const { db, escrituras } = baseFalsa();
    await datosEdicionDecretos(db, { cargar: LISTA, guardada: "1" });
    expect(escrituras).toEqual([]);
  });
});

describe("datos de /edicion/decretos · decretos en USD (DIV-USD): se ven sin convertir, con su unidad", () => {
  const USD = [
    v({ id: "u1", instrumentoId: "i-b", instrumento: { nemotecnico: "FICTICIAB" }, moneda: "USD", valorPorAccion: new Prisma.Decimal("0.2"), fechaAnuncio: dia("2027-02-02"), referenciaOficial: "sfc:ficticio-usd-1" }),
    v({ id: "u2", instrumentoId: "i-b", instrumento: { nemotecnico: "FICTICIAB" }, moneda: "USD", cuota: 2, valorPorAccion: new Prisma.Decimal("1234.123456"), fechaAnuncio: dia("2027-02-02"), referenciaOficial: "sfc:ficticio-usd-1" }),
  ];

  it("el historial dice «US$ 0,20» y «US$ 1.234,123456» (exacto, sin convertir); los de pesos siguen «$ 44»", async () => {
    const d = await datosEdicionDecretos(baseFalsa([...FILAS, ...USD]).db, {});
    const valor = (id: string) => d.historial.find((h) => h.id === id)!.valor;
    expect([valor("u1"), valor("u2"), valor("a1v2"), valor("a2v1")]).toEqual(["US$ 0,20", "US$ 1.234,123456", "$ 44", "$ 1.234,5"]);
  });

  it("?cargar= de un decreto en USD trae su moneda y el valor como se escribe (es-CO) en el formulario", async () => {
    const d = await datosEdicionDecretos(baseFalsa([...FILAS, ...USD]).db, { cargar: "FICTICIAB|ORDINARIO|2027-02-02" });
    expect(d.formulario).toMatchObject({ especie: "FICTICIAB", moneda: "USD", existente: true });
    expect(d.formulario.cuotas.map((c) => [c.cuota, c.valor])).toEqual([[1, "0,2"], [2, "1.234,123456"]]);
  });

  it("las cuotas por anular llevan la moneda de su decreto, para que la anulación no la cambie a COP", async () => {
    const d = await datosEdicionDecretos(baseFalsa([...FILAS, ...USD]).db, {});
    expect(d.anulables.find((a) => a.id === "u1")!.decreto.moneda).toBe("USD");
    expect(d.anulables.find((a) => a.id === "a1v2")!.decreto.moneda).toBe("COP");
  });
});
