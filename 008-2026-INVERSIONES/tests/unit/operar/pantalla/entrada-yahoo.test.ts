// D-038 R3 · el contrato del pedido de /operar suma una clave OPCIONAL, `instanteYahoo` (el puntero a la barra de Yahoo de la que salió el
// precio): el pedido es de 7, 8, 10 u 11 claves. El instante exige un precio actual escrito y un formato estricto; el carácter nulo se
// rechaza en cualquier texto; `crudo` conserva las claves recibidas tal cual. Datos inventados (FICTICIA-*, 2027).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CLAVES_PUNTA, CLAVES_SIMULACION, CLAVES_YAHOO, leerPedidoSimulacion } from "@/operar/pantalla/entrada";
import { A, idDe } from "../simulador/apoyo/estado.ficticio";

const INSTANTE = "2027-03-12T15:42:00.000Z";
const base = (c: Record<string, unknown> = {}) => ({ instrumentoId: idDe(A), lado: "COMPRAR", cantidad: "3", precioLimite: "4.613,27", comisionista: "TRII", saldoComisionista: "", precioActual: "2.345,50", ...c });
const punta = { puntaCompra: "1.295", puntaVenta: "1.305", puntaHora: "10:35" };
const sinClave = (o: Record<string, unknown>, k: string) => Object.fromEntries(Object.entries(o).filter(([c]) => c !== k));

describe("CLAVES_YAHOO", () => {
  it("es solo `instanteYahoo`", () => {
    expect(CLAVES_YAHOO).toEqual(["instanteYahoo"]);
  });
});

describe("las combinaciones válidas: 7, 8, 10 y 11 claves", () => {
  it("siete (sin punta ni instante): el pedido de siempre, sin `punta`", () => {
    const r = leerPedidoSimulacion(base());
    expect(r?.ok).toBe(true);
    expect(r?.ok && "punta" in r.valor).toBe(false);
  });
  it("ocho (las siete y `instanteYahoo`)", () => {
    const r = leerPedidoSimulacion(base({ instanteYahoo: INSTANTE }));
    expect(r).toMatchObject({ ok: true });
    expect(r?.ok && Object.keys(r.valor.crudo)).toHaveLength(8);
  });
  it("diez (las siete y la punta)", () => {
    expect(leerPedidoSimulacion(base(punta))).toMatchObject({ ok: true, valor: { punta: { estado: "OK" } } });
  });
  it("once (las siete, la punta y `instanteYahoo`)", () => {
    const r = leerPedidoSimulacion(base({ ...punta, instanteYahoo: INSTANTE }));
    expect(r).toMatchObject({ ok: true, valor: { punta: { estado: "OK" } } });
    expect(r?.ok && Object.keys(r.valor.crudo)).toHaveLength(11);
  });
  it.each([
    ["nueve: las siete, dos de la punta e instante", base({ puntaCompra: "1", puntaVenta: "2", instanteYahoo: INSTANTE })],
    ["seis: sin el precio actual", sinClave(base(), "precioActual")],
    ["doce: una clave de más", base({ ...punta, instanteYahoo: INSTANTE, otra: "x" })],
    ["ocho con otra clave que no es `instanteYahoo`", base({ otra: "x" })],
  ])("%s: null (400)", (_n, c) => {
    expect(leerPedidoSimulacion(c)).toBeNull();
  });
});

describe("`instanteYahoo`", () => {
  it("exige un precioActual no vacío: sin precio (vacío o solo espacios) el pedido es inválido (null)", () => {
    expect(leerPedidoSimulacion(base({ precioActual: "", instanteYahoo: INSTANTE }))).toBeNull();
    expect(leerPedidoSimulacion(base({ precioActual: "   ", instanteYahoo: INSTANTE }))).toBeNull();
    expect(leerPedidoSimulacion(base({ ...punta, precioActual: "", instanteYahoo: INSTANTE }))).toBeNull();
  });
  it("un instante con formato válido pero que no existe en la base NO es inválido (el servidor decide y la fuente queda «escrito»); ni el contrato mira el calendario ni la hora", () => {
    for (const v of ["2027-03-12T03:00:00.000Z", "2000-01-01T00:00:00.000Z", "2099-12-31T23:59:00.000Z"]) {
      expect(leerPedidoSimulacion(base({ instanteYahoo: v }))).toMatchObject({ ok: true, valor: { instanteYahoo: v } });
    }
  });
  it("el contrato no distingue barra de negocio: el cliente manda solo `instanteYahoo` y no hay otra clave para eso", () => {
    expect(CLAVES_YAHOO).toHaveLength(1);
    expect(leerPedidoSimulacion(base({ instanteYahoo: INSTANTE, tablaYahoo: "BARRA" }))).toBeNull();
  });
  it.each([
    ["sin milisegundos", "2027-03-12T15:42:00Z"],
    ["con segundos distintos de cero", "2027-03-12T15:42:01.000Z"],
    ["con milisegundos distintos de cero", "2027-03-12T15:42:00.500Z"],
    ["con desfase en vez de Z", "2027-03-12T10:42:00.000-05:00"],
    ["sin hora", "2027-03-12"],
    ["con espacio al final", `${INSTANTE} `],
    ["con salto de línea al final", `${INSTANTE}\n`],
    ["vacío", ""],
    ["con dígitos de más", "22027-03-12T15:42:00.000Z"],
    ["con letras", "aaaa-bb-ccTdd:ee:00.000Z"],
  ])("el formato malo (%s) es inválido (null)", (_n, v) => {
    expect(leerPedidoSimulacion(base({ instanteYahoo: v }))).toBeNull();
  });
  it.each([
    ["un número", 1_773_330_120_000],
    ["null", null],
    ["un objeto", { a: 1 }],
    ["un arreglo", [INSTANTE]],
    ["un booleano", true],
  ])("que no sea texto (%s) es inválido (null)", (_n, v) => {
    expect(leerPedidoSimulacion(base({ instanteYahoo: v }))).toBeNull();
  });
});

describe("el carácter nulo (U+0000)", () => {
  it.each(["instrumentoId", "lado", "cantidad", "precioLimite", "comisionista", "saldoComisionista", "precioActual"])("en `%s` (o su campo) el pedido es inválido (null)", (k) => {
    const c = base();
    expect(leerPedidoSimulacion({ ...c, [k]: `${String(c[k as keyof typeof c])}\u0000` })).toBeNull();
  });
  it("en una clave de la punta es inválido (null)", () => {
    expect(leerPedidoSimulacion(base({ ...punta, puntaHora: "10:35\u0000" }))).toBeNull();
    expect(leerPedidoSimulacion(base({ ...punta, puntaCompra: "\u00001.295" }))).toBeNull();
  });
  it("en `instanteYahoo` es inválido (null)", () => {
    expect(leerPedidoSimulacion(base({ instanteYahoo: `${INSTANTE}\u0000` }))).toBeNull();
  });
  it("en un campo vacío o con espacios también (el saldo vacío con un nulo)", () => {
    expect(leerPedidoSimulacion(base({ saldoComisionista: "\u0000" }))).toBeNull();
  });
});

describe("`crudo`: las claves recibidas tal como llegaron", () => {
  it("con siete claves: exactamente esas siete, como texto", () => {
    const c = base({ cantidad: " 3.172 ", precioActual: "2.345,50" });
    const r = leerPedidoSimulacion(c);
    expect(r?.ok && r.valor.crudo).toEqual(c);
  });
  it("con once: las once, y el instante tal cual", () => {
    const c = base({ ...punta, instanteYahoo: INSTANTE });
    const r = leerPedidoSimulacion(c);
    expect(r?.ok && r.valor.crudo).toEqual(c);
    expect(r?.ok && Object.keys(r.valor.crudo).sort()).toEqual([...CLAVES_SIMULACION, ...CLAVES_PUNTA, ...CLAVES_YAHOO].sort());
  });
  it("sin `instanteYahoo` no hay clave `instanteYahoo` en `crudo`", () => {
    const r = leerPedidoSimulacion(base(punta));
    expect(r?.ok && Object.hasOwn(r.valor.crudo, "instanteYahoo")).toBe(false);
  });
  it("lo que no llega como texto va en su JSON (un valor no legible igual deja el pedido en campos inválidos, no en null)", () => {
    const r = leerPedidoSimulacion(base({ cantidad: 3, puntaCompra: 1295, puntaVenta: null, puntaHora: ["10:35"] }));
    expect(r).toMatchObject({ ok: false });
    const v = leerPedidoSimulacion(base({ puntaCompra: 1295, puntaVenta: null, puntaHora: ["10:35"] }));
    expect(v).toMatchObject({ ok: true });
    expect(v?.ok && v.valor.crudo).toMatchObject({ puntaCompra: "1295", puntaVenta: "null", puntaHora: '["10:35"]' });
    for (const x of Object.values(v?.ok ? v.valor.crudo : {})) expect(typeof x).toBe("string");
  });
  it("no se comparte con la entrada: cambiar la entrada después no cambia `crudo`", () => {
    const c: Record<string, unknown> = base();
    const r = leerPedidoSimulacion(c);
    c["cantidad"] = "999";
    expect(r?.ok && r.valor.crudo["cantidad"]).toBe("3");
  });
});

describe("el tope del cuerpo (1 KiB) con las once claves al máximo", () => {
  it("las once claves con todos sus textos al largo máximo caben en 1 KiB, y el pedido sigue siendo válido", () => {
    const ruta = readFileSync("src/app/api/operar/simular/route.ts", "utf8");
    expect(ruta).toMatch(/CUERPO_MAX_BYTES = 1024;/);
    const maximo = base({
      instrumentoId: "a".repeat(64),
      cantidad: "9.999.999.999.999".slice(0, 20),
      precioLimite: "999.999,999999",
      saldoComisionista: "999.999.999.999,99",
      precioActual: "999.999,99",
      puntaCompra: "999.999,99",
      puntaVenta: "999.999,99",
      puntaHora: "23:59",
      instanteYahoo: INSTANTE,
    });
    expect(Object.keys(maximo)).toHaveLength(11);
    expect(Buffer.byteLength(JSON.stringify(maximo), "utf8")).toBeLessThanOrEqual(1024);
    expect(leerPedidoSimulacion(maximo)).not.toBeNull();
  });
  it("aun con CADA texto de las 11 claves al largo máximo de un número (MAX_LARGO_NUMERO), el cuerpo cabe en 1 KiB", async () => {
    const { MAX_LARGO_NUMERO } = await import("@/operar/pantalla/entrada");
    const relleno = "9".repeat(MAX_LARGO_NUMERO);
    const c = { instrumentoId: "a".repeat(64), lado: "COMPRAR", cantidad: relleno, precioLimite: relleno, comisionista: "TRII", saldoComisionista: relleno, precioActual: relleno, puntaCompra: relleno, puntaVenta: relleno, puntaHora: "23:59", instanteYahoo: INSTANTE };
    expect(Buffer.byteLength(JSON.stringify(c), "utf8")).toBeLessThanOrEqual(1024);
  });
});
