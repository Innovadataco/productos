// S-PUNTA · el borde: la punta opcional del pedido del simulador (compra, venta y hora de trii, como se escriben en la ficha). Sin punta,
// el pedido es el de siempre (siete claves, ni la propiedad `punta`); con ella, tres claves más; una punta mal escrita se IGNORA con su
// motivo y la simulación sigue. Datos inventados (FICTICIA-*, 2027).
import { describe, expect, it } from "vitest";
import { CLAVES_PUNTA, CLAVES_SIMULACION, PRECIO_ACTUAL_MAX, leerPedidoSimulacion } from "@/operar/pantalla/entrada";
import { PRECIO_MAX } from "@/operar/pantalla/precio-es";
import { leerPunta, puntaLeida, PUNTA_MAX } from "@/operar/pantalla/punta";
import { A, idDe } from "../simulador/apoyo/estado.ficticio";

const base = (c: Record<string, unknown> = {}) => ({ instrumentoId: idDe(A), lado: "COMPRAR", cantidad: "3", precioLimite: "4.613,27", comisionista: "TRII", saldoComisionista: "", precioActual: "", ...c });
const conPunta = (compra: unknown, venta: unknown, hora: unknown = "") => base({ puntaCompra: compra, puntaVenta: venta, puntaHora: hora });

describe("leerPunta", () => {
  it("las tres claves vacías (o solo espacios) no son una punta", () => {
    expect(leerPunta("", "", "")).toBeNull();
    expect(leerPunta("  ", " ", "  ")).toBeNull();
  });
  it("compra y venta como en la ficha, sin hora: la hora es null", () => {
    const r = leerPunta("1.295", "1.305,5", "");
    expect(r?.estado === "OK" && [r.punta.compra.toFixed(), r.punta.venta.toFixed(), r.punta.hora]).toEqual(["1295", "1305.5", null]);
  });
  it("la hora se acepta como H:MM o HH:MM y se guarda con dos dígitos", () => {
    const horas = ["9:05", "09:05"].map((h) => leerPunta("1295", "1305", h));
    for (const r of horas) expect(r?.estado === "OK" && r.punta.hora).toBe("09:05");
    expect(leerPunta("1295", "1305", "23:59")).toMatchObject({ estado: "OK", punta: { hora: "23:59" } });
  });
  it("compra igual a venta se acepta (spread cero)", () => {
    expect(leerPunta("1300", "1300", "")).toMatchObject({ estado: "OK" });
  });
  it("el tope es un millón, inclusive, y los centavos son dos", () => {
    expect(PUNTA_MAX.eq(PRECIO_ACTUAL_MAX)).toBe(true);
    expect(leerPunta("999.999,99", "1.000.000", "")).toMatchObject({ estado: "OK" });
    expect(leerPunta("1", "1.000.001", "")).toEqual({ estado: "IGNORADA", motivo: "NO_VALIDA" });
    expect(leerPunta("1,005", "2", "")).toEqual({ estado: "IGNORADA", motivo: "NO_VALIDA" });
  });
  it.each([
    ["solo la compra", "1295", "", ""],
    ["solo la venta", "", "1305", ""],
    ["solo la hora", "", "", "10:35"],
  ])("%s: se ignora con FALTA_UNA", (_n, c, v, h) => {
    expect(leerPunta(c, v, h)).toEqual({ estado: "IGNORADA", motivo: "FALTA_UNA" });
  });
  it.each([
    ["letras", "abc", "1305"],
    ["cero", "0", "1305"],
    ["negativa", "-5", "1305"],
    ["venta cero", "1295", "0"],
    ["muy larga", "9".repeat(33), "1305"],
    ["un número, no texto", 1295, "1305"],
    ["null", null, "1305"],
    ["emoji", "1295💥", "1305"],
    ["comillas SQL", "1'; DROP", "1305"],
  ])("%s: se ignora con NO_VALIDA", (_n, c, v) => {
    expect(leerPunta(c, v, "")).toEqual({ estado: "IGNORADA", motivo: "NO_VALIDA" });
  });
  it("la compra mayor que la venta se ignora con su motivo", () => {
    expect(leerPunta("1310", "1305", "")).toEqual({ estado: "IGNORADA", motivo: "COMPRA_MAYOR_QUE_VENTA" });
  });
  it.each(["25:00", "10:60", "10", "10:5", "ab:cd", "10:35:00", "-1:00", "10h35", "<b>1</b>"])("la hora %j se ignora con HORA_NO_VALIDA", (h) => {
    expect(leerPunta("1295", "1305", h)).toEqual({ estado: "IGNORADA", motivo: "HORA_NO_VALIDA" });
  });
  it("la hora que no es texto se ignora", () => {
    expect(leerPunta("1295", "1305", 1035)).toEqual({ estado: "IGNORADA", motivo: "HORA_NO_VALIDA" });
  });
});

describe("leerPedidoSimulacion con punta", () => {
  it("las claves de la punta son tres y las siete de siempre no cambian", () => {
    expect(CLAVES_PUNTA).toEqual(["puntaCompra", "puntaVenta", "puntaHora"]);
    expect(CLAVES_SIMULACION).toHaveLength(7);
  });
  it("igualdad: el pedido de siete claves da el mismo valor de siempre, sin la propiedad `punta`", () => {
    const r = leerPedidoSimulacion(base());
    expect(r?.ok).toBe(true);
    if (!r?.ok) return;
    // D-038 R3: el valor suma `crudo` (las claves recibidas); `punta` e `instanteYahoo` siguen sin aparecer si no llegaron.
    expect(Object.keys(r.valor).sort()).toEqual(["comisionista", "crudo", "operacion", "precioActual", "saldo"]);
    expect("punta" in r.valor).toBe(false);
  });
  it("con las tres claves vacías tampoco hay `punta`", () => {
    const r = leerPedidoSimulacion(conPunta("", "", ""));
    expect(r?.ok && "punta" in r.valor).toBe(false);
  });
  it("con la punta escrita, el pedido la trae leída", () => {
    const r = leerPedidoSimulacion(conPunta("1.295", "1.305", "10:35"));
    expect(r?.ok && r.valor.punta?.estado).toBe("OK");
    expect(r?.ok && r.valor.punta?.estado === "OK" && r.valor.punta.punta.hora).toBe("10:35");
  });
  it("una punta mala NO invalida el pedido: sigue ok y la punta queda ignorada con su motivo", () => {
    const r = leerPedidoSimulacion(conPunta("1310", "1305", ""));
    expect(r?.ok).toBe(true);
    expect(r?.ok && r.valor.punta).toEqual({ estado: "IGNORADA", motivo: "COMPRA_MAYOR_QUE_VENTA" });
    expect(r?.ok && r.valor.operacion.precioLimite.toFixed()).toBe("4613.27");
  });
  it("un error de los campos de siempre sigue siendo un error aunque la punta esté bien", () => {
    expect(leerPedidoSimulacion({ ...conPunta("1295", "1305"), cantidad: "1,5" })).toEqual({ ok: false, campos: ["cantidad"] });
  });
  it.each([
    ["una clave de la punta sola", { ...base(), puntaCompra: "1" }],
    ["dos claves de la punta", { ...base(), puntaCompra: "1", puntaVenta: "2" }],
    ["una clave inventada", { ...conPunta("1", "2"), extra: "x" }],
    ["falta una de las siete", (() => { const { precioActual: _q, ...s } = conPunta("1", "2"); return s; })()],
  ])("%s: cuerpo ilegible (null)", (_n, cuerpo) => {
    expect(leerPedidoSimulacion(cuerpo)).toBeNull();
  });
});

// ---- PUNTA-REV

describe("PUNTA-REV B1 · la hora: primero el trim, y el tope crudo es de 32", () => {
  it.each([[" 10:35 ", "10:35"], ["  9:05", "09:05"], ["23:59\t", "23:59"], [`${" ".repeat(27)}10:35`, "10:35"]])("la hora %j con espacios se lee como %s", (h, esperada) => {
    expect(leerPunta("1295", "1305", h)).toMatchObject({ estado: "OK", punta: { hora: esperada } });
  });
  it("pasado el tope crudo de 32 (con o sin espacios) se ignora", () => {
    expect(leerPunta("1295", "1305", `${" ".repeat(28)}10:35`)).toEqual({ estado: "IGNORADA", motivo: "HORA_NO_VALIDA" });
    expect(leerPunta("1295", "1305", "1".repeat(33))).toEqual({ estado: "IGNORADA", motivo: "HORA_NO_VALIDA" });
  });
  it("la hora de solo espacios es vacía: no es una hora mal escrita", () => {
    expect(leerPunta("1295", "1305", "     ")).toMatchObject({ estado: "OK", punta: { hora: null } });
  });
});

describe("PUNTA-REV B3 · la punta lee «$» y «M» igual que el precio actual (una sola fuente: leerMontoEs)", () => {
  it.each([["$1.295", "1295"], ["$ 1.295", "1295"], [" $1295", "1295"], ["0,5 M", "500000"], ["0,5M", "500000"], ["$0,5 M", "500000"]])("%j se lee como %s, en la compra y en la venta", (t, valor) => {
    const compra = leerPunta(t, PRECIO_MAX.toFixed(), "");
    const venta = leerPunta("1", t, "");
    expect(compra).toMatchObject({ estado: "OK", punta: { compra: expect.anything() } });
    expect(venta).toMatchObject({ estado: "OK", punta: { venta: expect.anything() } });
    expect((compra as { punta: { compra: { toFixed(): string } } }).punta.compra.toFixed()).toBe(valor);
    expect((venta as { punta: { venta: { toFixed(): string } } }).punta.venta.toFixed()).toBe(valor);
  });
  it("«0,001 M» (1000) también se lee: la «M» son millones; lo que no cabe en dos decimales o en el tope se sigue ignorando", () => {
    expect(leerPunta("0,001 M", "999999", "")).toMatchObject({ estado: "OK" });
    expect(leerPunta("0,0000000001 M", "999999", "")).toEqual({ estado: "IGNORADA", motivo: "NO_VALIDA" });
    expect(leerPunta("1,5 M", "999999", "")).toEqual({ estado: "IGNORADA", motivo: "NO_VALIDA" });
  });
  it("con espacios alrededor y como en la ficha («1.295», «1.305,5») se lee igual que antes", () => {
    expect(leerPunta(" 1.295 ", "1.305,5", "")).toMatchObject({ estado: "OK" });
  });
});

describe("PUNTA-REV B4 · candados de la lectura de la punta", () => {
  it.each([["notación científica", "1e3"], ["menos cero", "-0"], ["cero", "0"], ["cero con decimales", "0,00"], ["signo más", "+1295"], ["dígitos de ancho completo", "１２９５"], ["dígitos arábigos", "١٢٣"], ["dígitos devanagari", "१२३४"], ["el carácter nulo", "1295\u0000"], ["un espacio duro dentro", "1\u00a0295"], ["hexadecimal", "0x10"], ["infinito", "Infinity"], ["punto decimal anglosajón", "1295.5"]])("%s (%j) se ignora con NO_VALIDA", (_n, t) => {
    expect(leerPunta(t, "2000", "")).toEqual({ estado: "IGNORADA", motivo: "NO_VALIDA" });
    expect(leerPunta("1", t, "")).toEqual({ estado: "IGNORADA", motivo: "NO_VALIDA" });
  });
  it("la hora con dígitos unicode se ignora", () => {
    expect(leerPunta("1295", "1305", "１０:３５")).toEqual({ estado: "IGNORADA", motivo: "HORA_NO_VALIDA" });
  });
  const SIETE = { instrumentoId: idDe(A), lado: "COMPRAR", cantidad: "3", precioLimite: "4.613,27", comisionista: "TRII", saldoComisionista: "", precioActual: "" };
  /** Las siete claves más los pares dados, armados desde texto JSON (así `__proto__` y `constructor` quedan como claves PROPIAS, como llegan en un cuerpo real). */
  const ejemplo = (extra: readonly (readonly [string, string])[]) =>
    JSON.parse(JSON.stringify(SIETE).replace(/}$/, `,${extra.map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(",")}}`)) as unknown;
  it.each([
    ["__proto__ y constructor con una de la punta", [["__proto__", "x"], ["constructor", "y"], ["puntaHora", "10:35"]]],
    ["__proto__ en lugar de la hora", [["puntaCompra", "1295"], ["puntaVenta", "1305"], ["__proto__", "x"]]],
    ["constructor en lugar de la venta", [["puntaCompra", "1295"], ["constructor", "1305"], ["puntaHora", "10:35"]]],
    ["__proto__, constructor y prototype", [["__proto__", "x"], ["constructor", "y"], ["prototype", "z"]]],
    ["tres claves que no son las de la punta", [["a", "1"], ["b", "2"], ["c", "3"]]],
  ] as const)("con diez claves, %s: cuerpo ilegible (null)", (_n, extra) => {
    const cuerpo = ejemplo(extra);
    expect(Object.keys(cuerpo as object)).toHaveLength(10);
    expect(leerPedidoSimulacion(cuerpo)).toBeNull();
  });
  it("un pedido legible de diez claves no contamina el prototipo", () => {
    const r = leerPedidoSimulacion(ejemplo([["puntaCompra", "1295"], ["puntaVenta", "1305"], ["puntaHora", "10:35"]]));
    expect(r?.ok).toBe(true);
    expect(({} as Record<string, unknown>)["puntaCompra"]).toBeUndefined();
  });
  it("una clave repetida en el texto JSON: la última gana y el pedido sigue siendo de diez claves", () => {
    const texto = JSON.stringify(SIETE).replace(/}$/, ',"puntaCompra":"1","puntaVenta":"1305","puntaHora":"","puntaCompra":"1.295"}');
    const r = leerPedidoSimulacion(JSON.parse(texto));
    expect(r?.ok && r.valor.punta?.estado === "OK" && r.valor.punta.punta.compra.toFixed()).toBe("1295");
  });
  it("una clave repetida que deja nueve claves distintas es ilegible", () => {
    const texto = JSON.stringify(SIETE).replace(/}$/, ',"puntaCompra":"1","puntaVenta":"1305","puntaCompra":"1.295"}');
    expect(leerPedidoSimulacion(JSON.parse(texto))).toBeNull();
  });
});

describe("PUNTA-REV code B3 · puntaLeida(pedido)", () => {
  it("sin punta o con la punta ignorada no hay punta que usar", () => {
    expect(puntaLeida({})).toBeUndefined();
    expect(puntaLeida({ punta: { estado: "IGNORADA", motivo: "FALTA_UNA" } })).toBeUndefined();
  });
  it("con la punta leída devuelve la punta", () => {
    const lectura = leerPunta("1295", "1305", "10:35")!;
    expect(puntaLeida({ punta: lectura })).toBe(lectura.estado === "OK" ? lectura.punta : null);
    expect(puntaLeida({ punta: lectura })?.hora).toBe("10:35");
  });
});
