// E3b (a) · A3 · D1 · la marca «precio de trii escrito por Jelk» en el PEDIDO: una clave explícita y opcional (`precioActualEscritoPorDueno`) que cuenta solo con el valor exacto «SI»
// Y con un precio actual escrito. Aquí: la lectura del pedido (con y sin la marca, en las combinaciones de claves) y la decisión PURA del cliente (`marcaDelPrecioEscrito`:
// solo el dueño, solo lo escrito, nunca lo prellenado con Yahoo). Datos inventados (FICTICIA-*, 2027).
import { describe, expect, it } from "vitest";
import { CLAVES_PUNTA, CLAVES_SIMULACION, CLAVES_YAHOO, leerPedidoSimulacion } from "@/operar/pantalla/entrada";
import { CLAVE_PRECIO_ESCRITO, CLAVES_PRECIO_ESCRITO, VALOR_PRECIO_ESCRITO } from "@/operar/pantalla/marca-precio-escrito";
import { marcaDelPrecioEscrito } from "@/operar/pantalla/marca-del-cliente";

const INSTANTE = "2027-03-12T15:42:00.000Z";
const base = (c: Record<string, unknown> = {}) => ({ instrumentoId: "id-ficticia-a", lado: "COMPRAR", cantidad: "3", precioLimite: "4.613,27", comisionista: "TRII", saldoComisionista: "", precioActual: "2.345,50", ...c });
const punta = { puntaCompra: "1.295", puntaVenta: "1.305", puntaHora: "10:35" };
const marca = { [CLAVE_PRECIO_ESCRITO]: VALOR_PRECIO_ESCRITO };
const valorDe = (r: ReturnType<typeof leerPedidoSimulacion>) => (r !== null && r.ok ? r.valor : null);
const conMarca = (r: ReturnType<typeof leerPedidoSimulacion>): boolean => { const v = valorDe(r); return v !== null && "precioEscritoPorDueno" in v && v.precioEscritoPorDueno === true; };

describe("las constantes de la marca (A0) que el pedido y el cliente comparten", () => {
  it("la clave es `precioActualEscritoPorDueno` y el único valor que cuenta es «SI»", () => {
    expect(CLAVES_PRECIO_ESCRITO).toEqual(["precioActualEscritoPorDueno"]);
    expect(CLAVE_PRECIO_ESCRITO).toBe("precioActualEscritoPorDueno");
    expect(VALOR_PRECIO_ESCRITO).toBe("SI");
  });
});

describe("leerPedidoSimulacion · la marca «escrito por Jelk»", () => {
  it("sin la clave: no hay marca (el pedido de siempre, sin la propiedad)", () => {
    const r = leerPedidoSimulacion(base());
    expect(r).toMatchObject({ ok: true });
    expect(conMarca(r)).toBe(false);
    expect(valorDe(r) !== null && "precioEscritoPorDueno" in valorDe(r)!).toBe(false);
  });
  it("con la clave en «SI» y un precio actual escrito: hay marca, y `crudo` conserva la clave tal cual llegó", () => {
    const r = leerPedidoSimulacion(base(marca));
    expect(r).toMatchObject({ ok: true });
    expect(conMarca(r)).toBe(true);
    expect(valorDe(r)!.crudo).toMatchObject(marca);
    expect(valorDe(r)!.precioActual?.toFixed()).toBe("2345.5");
  });
  it.each(["si", "Si", "SÍ", "NO", "true", "1", "", " SI", "SI ", "SI\n", "Sı"])("la clave con el valor %j NO es la marca (el pedido sigue siendo válido)", (v) => {
    const r = leerPedidoSimulacion(base({ [CLAVE_PRECIO_ESCRITO]: v }));
    expect(r).toMatchObject({ ok: true });
    expect(conMarca(r)).toBe(false);
  });
  it.each([true, 1, null, ["SI"], { SI: 1 }])("la clave con un valor que no es texto (%j) NO es la marca", (v) => {
    const r = leerPedidoSimulacion(base({ [CLAVE_PRECIO_ESCRITO]: v }));
    expect(r === null || (r.ok && !conMarca(r))).toBe(true);
    expect(conMarca(r)).toBe(false);
  });
  it.each(["", "   "])("la clave en «SI» pero SIN precio actual (%j): no hay marca", (precio) => {
    const r = leerPedidoSimulacion(base({ precioActual: precio, ...marca }));
    expect(r).toMatchObject({ ok: true });
    expect(conMarca(r)).toBe(false);
    expect(valorDe(r)!.precioActual).toBeNull();
  });
  it("la clave en «SI» con un precio actual que no se puede leer: el pedido se rechaza por ese campo, sin marca", () => {
    const r = leerPedidoSimulacion(base({ precioActual: "abc", ...marca }));
    expect(r).toEqual({ ok: false, campos: ["precioActual"] });
  });
  it("la marca no cambia nada más: el mismo pedido con y sin marca da la misma operación, el mismo precio actual y la misma punta", () => {
    const sin = valorDe(leerPedidoSimulacion(base(punta)))!;
    const con = valorDe(leerPedidoSimulacion(base({ ...punta, ...marca })))!;
    expect(con.operacion).toEqual(sin.operacion);
    expect(con.precioActual?.toFixed()).toBe(sin.precioActual?.toFixed());
    expect(con.punta).toEqual(sin.punta);
    expect(con.comisionista).toBe(sin.comisionista);
  });
});

describe("las combinaciones de claves con la marca: 7, 8, 10 u 11 claves, y una más con la marca", () => {
  it.each([
    ["las siete y la marca (8 claves)", base(marca), 8],
    ["las siete, la punta y la marca (11)", base({ ...punta, ...marca }), 11],
  ])("%s: es un pedido válido con marca", (_n, c, n) => {
    const r = leerPedidoSimulacion(c);
    expect(r).toMatchObject({ ok: true });
    expect(conMarca(r)).toBe(true);
    expect(Object.keys(valorDe(r)!.crudo)).toHaveLength(n);
  });
  // MEDIUM-2 · decisión fail-safe: con `instanteYahoo` el precio es de Yahoo; la combinación sigue siendo una FORMA válida (9 y 12 claves) pero la marca se IGNORA.
  it.each([
    ["las siete, `instanteYahoo` y la marca (9)", base({ instanteYahoo: INSTANTE, ...marca }), 9],
    ["las siete, la punta, `instanteYahoo` y la marca (12)", base({ ...punta, instanteYahoo: INSTANTE, ...marca }), 12],
  ])("%s: es un pedido válido, pero la marca ya no cuenta como marca", (_n, c, n) => {
    const r = leerPedidoSimulacion(c);
    expect(r).toMatchObject({ ok: true });
    expect(conMarca(r)).toBe(false);
    expect(valorDe(r) !== null && "precioEscritoPorDueno" in valorDe(r)!).toBe(false);
    expect(valorDe(r)!.instanteYahoo).toBe(INSTANTE);
    expect(Object.keys(valorDe(r)!.crudo)).toHaveLength(n);
  });
  it("el mismo pedido con `instanteYahoo` y SIN la marca no cambia en nada más que la propiedad de la marca", () => {
    const sin = valorDe(leerPedidoSimulacion(base({ instanteYahoo: INSTANTE })))!;
    const con = valorDe(leerPedidoSimulacion(base({ instanteYahoo: INSTANTE, ...marca })))!;
    expect(con.operacion).toEqual(sin.operacion);
    expect(con.precioActual?.toFixed()).toBe(sin.precioActual?.toFixed());
    expect(con.instanteYahoo).toBe(sin.instanteYahoo);
  });
  it.each([
    ["una clave ajena además de la marca", base({ ...marca, otra: "x" })],
    ["la marca y solo dos claves de la punta", base({ puntaCompra: "1", puntaVenta: "2", ...marca })],
    ["la marca sin el precio actual como clave (seis claves y la marca)", Object.fromEntries(Object.entries(base(marca)).filter(([k]) => k !== "precioActual"))],
    ["la marca con otro nombre de clave", base({ precioEscritoPorDueno: "SI" })],
  ])("%s: null (400)", (_n, c) => {
    expect(leerPedidoSimulacion(c)).toBeNull();
  });
  it("`instanteYahoo` sigue exigiendo precio actual escrito, también junto a la marca", () => {
    expect(leerPedidoSimulacion(base({ precioActual: "", instanteYahoo: INSTANTE, ...marca }))).toBeNull();
  });
  it("el carácter nulo en la marca invalida el pedido", () => {
    expect(leerPedidoSimulacion(base({ [CLAVE_PRECIO_ESCRITO]: "SI\u0000" }))).toBeNull();
  });
  it("las claves de siempre no cambian (siete, la punta y el instante)", () => {
    expect(CLAVES_SIMULACION).toHaveLength(7);
    expect(CLAVES_PUNTA).toEqual(["puntaCompra", "puntaVenta", "puntaHora"]);
    expect(CLAVES_YAHOO).toEqual(["instanteYahoo"]);
  });
});

describe("marcaDelPrecioEscrito · lo decide el CLIENTE: solo el dueño y solo lo que ESCRIBIÓ", () => {
  it("el dueño escribió un precio: viaja la clave con «SI»", () => {
    expect(marcaDelPrecioEscrito("2.400", true)).toEqual({ [CLAVE_PRECIO_ESCRITO]: VALOR_PRECIO_ESCRITO });
  });
  it("el dueño escribió el MISMO texto que Yahoo le había prellenado: sigue siendo escrito por él", () => {
    expect(marcaDelPrecioEscrito("2.345,50", true)).toEqual({ [CLAVE_PRECIO_ESCRITO]: VALOR_PRECIO_ESCRITO });
  });
  it("no escribió (null: el campo sigue a Yahoo o queda vacío): no viaja nada", () => {
    expect(marcaDelPrecioEscrito(null, true)).toEqual({});
  });
  it.each(["", "   ", "\t"])("escribió y borró (%j): el campo vuelve a no tener precio escrito, no viaja nada", (v) => {
    expect(marcaDelPrecioEscrito(v, true)).toEqual({});
  });
  it("la familia nunca la manda, escriba lo que escriba", () => {
    expect(marcaDelPrecioEscrito("2.400", false)).toEqual({});
  });
});
