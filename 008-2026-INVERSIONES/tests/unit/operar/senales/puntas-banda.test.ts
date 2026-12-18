// E3b (a) · A2 · señal 7: la banda del precio de trii (ESPECIFICACION-SENALES-SIMULADOR-D039, «Reglas de la banda en T4»). Rojo primero. Datos FICTICIOS (.ficticio.).
// Reglas: límites = precio × (1 ± banda); una punta coincide con un límite si |punta − límite| ≤ límite × tolerancia / 100 (tolerancia 0: solo la igualdad exacta);
// cada punta contra los DOS límites; orden: libro cruzado (IGNORADA) → coincidencia (SIN_DATO LIMITES_DE_BANDA) → AVISO o SIN_AVISO + banda REVISADA.
// Solo cuenta el precio con la marca positiva «escrito por Jelk»; sin ella (o sin precio) la banda es SIN_PRECIO_TRII y el veredicto es el de siempre (D3).
// La banda y la tolerancia salen de la fila de umbrales, nunca del código.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { leerPunta, type LecturaPunta } from "@/operar/pantalla/punta";
import { senalPuntas } from "@/operar/senales/puntas";
import { D } from "./apoyo/tarifas.ficticio";
import { filaDe } from "./apoyo/umbrales.ficticio";

/** Precio de trii ficticio 1000 con banda 1 %: límites 990 y 1010. La tolerancia 0,5 deja 4,95 en el de abajo y 5,05 en el de arriba. */
const PRECIO = "1000";
interface Caso {
  readonly banda?: number;
  readonly tolerancia?: number;
  readonly diferencia?: number;
  readonly precioTrii?: unknown;
}
const OK = (compra: string, venta: string): LecturaPunta => ({ estado: "OK", punta: { compra: D(compra), venta: D(venta), hora: null } });
const marcado = (precio: string = PRECIO) => ({ precio: D(precio), escritoPorJelk: true as const });
const conBanda = async (punta: LecturaPunta | null, c: Caso = {}) =>
  senalPuntas({
    punta,
    cantidad: 100n,
    precioTrii: ("precioTrii" in c ? c.precioTrii : marcado()) as never,
    umbrales: await filaDe({ puntasBandaPct: c.banda ?? 1, puntasBandaToleranciaPct: c.tolerancia ?? 0.5, puntasDiferenciaPctAviso: c.diferencia ?? 2 }),
  });
const esLimites = (s: { readonly estado: string; readonly motivoSinDato: string | null }) => s.estado === "SIN_DATO" && s.motivoSinDato === "LIMITES_DE_BANDA";

describe("señal 7 · banda · LIMITES_DE_BANDA", () => {
  it("una punta sobre un límite sale SIN_DATO LIMITES_DE_BANDA: sin valor, neutro, con el umbral de la fila", async () => {
    const s = await conBanda(OK("990", "1000"));
    expect(s).toMatchObject({ clave: "puntas", estado: "SIN_DATO", color: "NEUTRO", valor: null, motivoSinDato: "LIMITES_DE_BANDA", umbral: { clave: "puntas", valor: "2", unidad: "%" } });
  });
  it.each([
    ["la compra sobre el límite de abajo (990)", "990", "1000"],
    ["la compra sobre el límite de arriba (1010)", "1010", "1020"],
    ["la venta sobre el límite de abajo (990)", "980", "990"],
    ["la venta sobre el límite de arriba (1010)", "1000", "1010"],
  ])("cada punta contra los DOS límites: %s", async (_n, compra, venta) => {
    expect(esLimites(await conBanda(OK(compra, venta), { diferencia: 20 }))).toBe(true);
  });
  it("control: puntas lejos de los dos límites (1000 / 1001) se revisan y no coinciden", async () => {
    const s = await conBanda(OK("1000", "1001"));
    expect(s.estado).toBe("SIN_AVISO");
    expect(s.valor).toMatchObject({ banda: "REVISADA" });
  });
  it("el límite sale de la banda de la fila, con la compra y la venta del mismo lado: banda 5 % mueve los límites a 950 y 1050", async () => {
    expect(esLimites(await conBanda(OK("950", "960"), { banda: 5 }))).toBe(true);
    expect(esLimites(await conBanda(OK("1040", "1050"), { banda: 5 }))).toBe(true);
    // con banda 1 % esas mismas puntas ya no coinciden
    expect(esLimites(await conBanda(OK("950", "960"), { banda: 1 }))).toBe(false);
  });
  it("la banda se lee de la fila: la misma punta coincide con banda 1 % y se revisa con banda 5 %", async () => {
    expect(esLimites(await conBanda(OK("990", "1000"), { banda: 1 }))).toBe(true);
    const s = await conBanda(OK("990", "1000"), { banda: 5 });
    expect(s.estado).not.toBe("SIN_DATO");
    expect(s.valor).toMatchObject({ banda: "REVISADA" });
  });
  it("la banda sale de la fila y no del precio: otro precio de trii mueve los límites (2000 con banda 1 % → 1980 y 2020)", async () => {
    expect(esLimites(await conBanda(OK("1980", "2000"), { precioTrii: marcado("2000"), diferencia: 20 }))).toBe(true);
    expect(esLimites(await conBanda(OK("990", "1000"), { precioTrii: marcado("2000"), diferencia: 20 }))).toBe(false);
  });
});

describe("señal 7 · banda · la tolerancia de «coinciden»", () => {
  it("tolerancia 0: solo la igualdad exacta (990 coincide; 990,01 y 989,99 no)", async () => {
    expect(esLimites(await conBanda(OK("990", "1000"), { tolerancia: 0 }))).toBe(true);
    expect(esLimites(await conBanda(OK("990.01", "1000"), { tolerancia: 0 }))).toBe(false);
    expect(esLimites(await conBanda(OK("989.99", "1000"), { tolerancia: 0 }))).toBe(false);
    expect(esLimites(await conBanda(OK("1000", "1010"), { tolerancia: 0 }))).toBe(true);
    expect(esLimites(await conBanda(OK("1000", "1010.01"), { tolerancia: 0, diferencia: 20 }))).toBe(false);
  });
  it("borde del límite de abajo: |punta − 990| = 990 × 0,5 / 100 = 4,95 coincide; una unidad mínima más, no", async () => {
    expect(esLimites(await conBanda(OK("985.05", "1000")))).toBe(true);
    expect(esLimites(await conBanda(OK("994.95", "1000")))).toBe(true);
    expect(esLimites(await conBanda(OK("985.049999999999", "1000")))).toBe(false);
    expect(esLimites(await conBanda(OK("994.950000000001", "1000")))).toBe(false);
  });
  it("borde del límite de arriba: |punta − 1010| = 1010 × 0,5 / 100 = 5,05 coincide; una unidad mínima más, no", async () => {
    expect(esLimites(await conBanda(OK("1004.95", "1020"), { diferencia: 20 }))).toBe(true);
    expect(esLimites(await conBanda(OK("1000", "1015.05"), { diferencia: 20 }))).toBe(true);
    expect(esLimites(await conBanda(OK("1004.949999999999", "1020"), { diferencia: 20 }))).toBe(false);
    expect(esLimites(await conBanda(OK("1000", "1015.050000000001"), { diferencia: 20 }))).toBe(false);
  });
  it("la tolerancia viene de la fila: la misma punta (981 contra 990) coincide con 1 % y no con 0,5 % ni con 0", async () => {
    expect(esLimites(await conBanda(OK("981", "1000"), { tolerancia: 1 }))).toBe(true);
    expect(esLimites(await conBanda(OK("981", "1000"), { tolerancia: 0.5 }))).toBe(false);
    expect(esLimites(await conBanda(OK("981", "1000"), { tolerancia: 0 }))).toBe(false);
  });
  it("la cuenta es exacta en Decimal, sin flotante: un límite de 24 cifras exactas coincide con tolerancia 0 y un 1e-10 más no", async () => {
    const Ancho = Prisma.Decimal.clone({ precision: 80 });
    const precio = "99999999999999.999999";
    const arriba = new Ancho(precio).mul(new Ancho(1).plus(new Ancho("33.33").div(100))).toFixed();
    expect(arriba.replace(".", "").length).toBeGreaterThan(20);
    const caso = { precioTrii: marcado(precio), banda: 33.33, tolerancia: 0, diferencia: 50 };
    expect(esLimites(await conBanda(OK("1", arriba), caso))).toBe(true);
    expect(esLimites(await conBanda(OK("1", new Ancho(arriba).plus("0.0000000001").toFixed()), caso))).toBe(false);
  });
  it("0,1 % de tolerancia sobre 0,1 de precio no se tuerce con el flotante (límite 0,099 con tolerancia 0 coincide)", async () => {
    expect(esLimites(await conBanda(OK("0.099", "0.1"), { precioTrii: marcado("0.1"), tolerancia: 0, diferencia: 50 }))).toBe(true);
  });
});

describe("señal 7 · banda · el orden de las reglas", () => {
  it("libro cruzado gana sobre la banda: aunque las dos puntas estén en los límites, sale COMPRA_MAYOR_QUE_VENTA", async () => {
    const cruzada = leerPunta("1010", "990", "");
    expect(cruzada?.estado).toBe("IGNORADA");
    const s = await conBanda(cruzada);
    expect(s).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "COMPRA_MAYOR_QUE_VENTA", valor: null });
  });
  it("sin puntas escritas con precio de trii: PUNTAS_NO_ESCRITAS (no hay banda que mirar)", async () => {
    expect(await conBanda(null)).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "PUNTAS_NO_ESCRITAS" });
  });
  it("sin fila de umbrales gana SIN_UMBRALES aunque haya precio de trii y punta en el límite", () => {
    const s = senalPuntas({ punta: OK("990", "1000"), cantidad: 1n, precioTrii: marcado(), umbrales: null });
    expect(s).toMatchObject({ estado: "SIN_DATO", motivoSinDato: "SIN_UMBRALES", umbral: null, valor: null });
  });
  it("la coincidencia gana sobre el aviso: una diferencia de 3 % (que avisaría) con una punta en el límite sale LIMITES_DE_BANDA", async () => {
    const s = await conBanda(OK("990", "1020.6"), { diferencia: 2 });
    expect(s.motivoSinDato).toBe("LIMITES_DE_BANDA");
  });
  it("sin coincidencia, el aviso sigue siendo el de la diferencia (AVISO rojo y SIN_AVISO neutro) con banda REVISADA", async () => {
    const aviso = await conBanda(OK("1000", "1030"));
    expect(aviso).toMatchObject({ estado: "AVISO", color: "ROJO", valor: { banda: "REVISADA" } });
    const sin = await conBanda(OK("1000", "1001"));
    expect(sin).toMatchObject({ estado: "SIN_AVISO", color: "NEUTRO", valor: { banda: "REVISADA" } });
  });
});

describe("señal 7 · banda · SIN_PRECIO_TRII (D3: el veredicto no cambia)", () => {
  const SIN_MARCA: ReadonlyArray<readonly [string, unknown]> = [
    ["precioTrii null", null],
    ["precioTrii ausente (undefined)", undefined],
    ["el precio sin la marca (el campo prellenado con Yahoo, sin instante de Yahoo)", { precio: D(PRECIO) }],
    ["la marca en false", { precio: D(PRECIO), escritoPorJelk: false }],
    ["la marca como texto «true»", { precio: D(PRECIO), escritoPorJelk: "true" }],
    ["la marca como 1", { precio: D(PRECIO), escritoPorJelk: 1 }],
  ];
  it.each(SIN_MARCA)("%s: nunca LIMITES_DE_BANDA, aunque las puntas estén en los límites, y la banda es SIN_PRECIO_TRII", async (_n, precioTrii) => {
    const s = await conBanda(OK("990", "1010"), { precioTrii, diferencia: 1 });
    expect(esLimites(s)).toBe(false);
    expect(s.estado).toBe("AVISO");
  });
  it.each(SIN_MARCA)("%s: el veredicto es el de hoy (AVISO/SIN_AVISO según la diferencia) con banda SIN_PRECIO_TRII", async (_n, precioTrii) => {
    const aviso = await conBanda(OK("990", "1010"), { precioTrii, diferencia: 1 });
    expect(aviso).toMatchObject({ estado: "AVISO", color: "ROJO", valor: { banda: "SIN_PRECIO_TRII", compra: "990", venta: "1010" } });
    const sin = await conBanda(OK("990", "1010"), { precioTrii, diferencia: 2 });
    expect(sin).toMatchObject({ estado: "SIN_AVISO", color: "NEUTRO", valor: { banda: "SIN_PRECIO_TRII" } });
  });
  it("sin marca, el resultado es idéntico al de hoy salvo `banda`: sin entrada nueva y con precioTrii null dan lo mismo", async () => {
    const fila = await filaDe();
    const hoy = senalPuntas({ punta: leerPunta("15120", "15520", "10:35"), cantidad: 100n, umbrales: fila });
    const conNull = senalPuntas({ punta: leerPunta("15120", "15520", "10:35"), cantidad: 100n, precioTrii: null, umbrales: fila });
    expect(conNull).toEqual(hoy);
    expect(hoy.valor).toEqual({ compra: "15120", venta: "15520", diferencia: "400", medio: "15320", diferenciaPct: expect.any(String), hora: "10:35", banda: "SIN_PRECIO_TRII" });
    expect(hoy.estado).toBe("AVISO");
  });
  it("con marca y sin coincidencia, el valor es el mismo de sin marca salvo `banda` (la banda no cambia la diferencia ni el aviso)", async () => {
    const con = await conBanda(OK("1000", "1030"));
    const sin = await conBanda(OK("1000", "1030"), { precioTrii: null });
    expect(con.estado).toBe(sin.estado);
    expect(con.umbral).toEqual(sin.umbral);
    expect({ ...con.valor, banda: "X" }).toEqual({ ...sin.valor, banda: "X" });
    expect([con.valor?.banda, sin.valor?.banda]).toEqual(["REVISADA", "SIN_PRECIO_TRII"]);
  });
  it("la banda no se lee ni se valida cuando no hay precio marcado: una fila con banda NaN no lanza sin precio de trii", async () => {
    const fila = await filaDe({ puntasBandaPct: Number.NaN });
    expect(senalPuntas({ punta: OK("990", "1010"), cantidad: 1n, umbrales: fila }).valor).toMatchObject({ banda: "SIN_PRECIO_TRII" });
  });
});

describe("señal 7 · banda · defectos de quien llama", () => {
  it.each([["cero", "0"], ["negativo", "-5"]])("el precio de trii marcado %s lanza RangeError", async (_n, precio) => {
    await expect(conBanda(OK("990", "1000"), { precioTrii: marcado(precio) })).rejects.toThrow(RangeError);
  });
  it("el precio de trii marcado que no es Decimal (o no es finito) lanza RangeError", async () => {
    await expect(conBanda(OK("990", "1000"), { precioTrii: { precio: 1000, escritoPorJelk: true } })).rejects.toThrow(RangeError);
    await expect(conBanda(OK("990", "1000"), { precioTrii: { precio: new Prisma.Decimal(Number.POSITIVE_INFINITY), escritoPorJelk: true } })).rejects.toThrow(RangeError);
  });
  it.each([["NaN", Number.NaN], ["negativa", -1], ["cero", 0], ["100 o más", 100]])("la banda de la fila %s lanza RangeError al revisarla", async (_n, banda) => {
    await expect(conBanda(OK("990", "1000"), { banda })).rejects.toThrow(RangeError);
  });
  it.each([["NaN", Number.NaN], ["negativa", -0.5]])("la tolerancia de la fila %s lanza RangeError al revisar la banda", async (_n, tolerancia) => {
    await expect(conBanda(OK("990", "1000"), { tolerancia })).rejects.toThrow(RangeError);
  });
});
