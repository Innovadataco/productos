// Campos opcionales · el precio escrito como lo muestra trii («$ 995,0»: «$», espacio, punto de miles y coma decimal) se lee por el MISMO camino en todos
// los puntos de entrada de un precio del formulario, y por su VALOR exacto (nunca 18,9 ni 189000). Datos inventados.
import { describe, expect, it } from "vitest";
import { leerPedidoSimulacion } from "@/operar/pantalla/entrada";
import { avisoDePrecio, textoAvisoPrecio } from "@/operar/pantalla/aviso-precio";
import { precioSugerido } from "@/operar/pantalla/precio-sugerido";
import { leerPunta } from "@/operar/pantalla/punta";

const CASOS: readonly (readonly [string, string])[] = [
  ["$ 18.900,0", "18900"],
  ["$ 1.005,0", "1005"],
  ["$ 995,0", "995"],
  ["18.900", "18900"],
  ["$ 18.900,0", "18900"],
];
const INVALIDOS = ["18.9", "1.2.3", "abc", "$$18.900", "US$ 18.900", "18.900 $"];

const cuerpo = (cambios: Record<string, unknown>) => ({
  instrumentoId: "id-ficticia-a", lado: "COMPRAR", cantidad: "3", precioLimite: "4.613,27", comisionista: "TRII", saldoComisionista: "", precioActual: "", ...cambios,
});
const pedido = (cambios: Record<string, unknown>) => {
  const r = leerPedidoSimulacion(cuerpo(cambios));
  if (r === null) throw new Error("el pedido no se leyó");
  return r;
};

describe("la punta lee el precio como lo muestra trii", () => {
  it.each(CASOS)("compra y venta %j valen %s", (texto, valor) => {
    const compra = leerPunta(texto, "1.000.000", "");
    const venta = leerPunta("1", texto, "");
    expect(compra).toMatchObject({ estado: "OK" });
    expect(venta).toMatchObject({ estado: "OK" });
    if (compra?.estado !== "OK" || venta?.estado !== "OK") return;
    expect(compra.punta.compra.toFixed()).toBe(valor);
    expect(venta.punta.venta.toFixed()).toBe(valor);
    expect(compra.punta.compra.toFixed()).not.toBe("18.9");
    expect(compra.punta.compra.toFixed()).not.toBe("189000");
  });
  it.each(INVALIDOS)("%j se ignora con NO_VALIDA en la compra y en la venta", (t) => {
    expect(leerPunta(t, "1.000.000", "")).toEqual({ estado: "IGNORADA", motivo: "NO_VALIDA" });
    expect(leerPunta("1", t, "")).toEqual({ estado: "IGNORADA", motivo: "NO_VALIDA" });
  });
});

describe("el pedido lee el precio límite y el precio actual con el mismo valor", () => {
  it.each(CASOS)("%j vale %s en precioLimite y precioActual", (texto, valor) => {
    const r = pedido({ precioLimite: texto, precioActual: texto });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valor.operacion.precioLimite.toFixed()).toBe(valor);
    expect(r.valor.precioActual?.toFixed()).toBe(valor);
    expect(r.valor.precioActual?.toFixed()).not.toBe("18.9");
    expect(r.valor.precioActual?.toFixed()).not.toBe("189000");
  });
  it.each(INVALIDOS)("%j se rechaza igual en precio límite y precio actual", (t) => {
    for (const campo of ["precioLimite", "precioActual"]) {
      const r = pedido({ [campo]: t });
      expect(r.ok, campo).toBe(false);
      if (!r.ok) expect(r.campos, campo).toContain(campo);
    }
  });
});

describe("la sugerencia y el aviso leen el texto escrito con el mismo valor", () => {
  it.each(CASOS)("precioSugerido con escrito %j toma la fuente trii", (texto) => {
    expect(precioSugerido({ escritoActual: texto })).toMatchObject({ fuente: "trii", valor: texto });
  });
  it.each(INVALIDOS)("precioSugerido con escrito %j no lo toma como trii", (t) => {
    expect(precioSugerido({ escritoActual: t })?.fuente).not.toBe("trii");
  });
  it("«$ 25.000,0» contra la referencia «18.900» avisa; «$ 18.900,0» no", () => {
    const referencia = { valor: "18.900", fuente: "trii" as const };
    expect(avisoDePrecio({ precio: "$ 25.000,0", cantidad: "10", referencia })).toMatchObject({ tipo: "lejos", ultimo: "18.900" });
    expect(avisoDePrecio({ precio: "$ 18.900,0", cantidad: "10", referencia })).toBeNull();
  });
  it("la referencia escrita con «$» también se lee: «$ 18.900,0» contra «$ 25.000,0» avisa y contra «$ 18.900,0» no", () => {
    expect(avisoDePrecio({ precio: "$ 18.900,0", cantidad: "10", referencia: { valor: "$ 25.000,0", fuente: "trii" } })).not.toBeNull();
    expect(avisoDePrecio({ precio: "$ 18.900,0", cantidad: "10", referencia: { valor: "$ 18.900,0", fuente: "trii" } })).toBeNull();
  });
  it.each(INVALIDOS)("%j como precio no avisa (de validar se ocupa el servidor)", (t) => {
    expect(avisoDePrecio({ precio: t, cantidad: "10", referencia: { valor: "18.900", fuente: "trii" } })).toBeNull();
  });
});

describe("el texto del aviso no repite el «$» de la referencia escrita", () => {
  const REFERENCIAS: readonly (readonly [string, string])[] = [
    ["$ 18.900,0", "$ 18.900,0"],
    ["$18.900,0", "$ 18.900,0"],
    ["$\u00a018.900,0", "$ 18.900,0"],
    ["  $  18.900,0  ", "$ 18.900,0"],
    ["18.900", "$ 18.900"],
  ];
  it.each(REFERENCIAS)("referencia %j: tipo total dice «¿Quiso decir %s por acción?»", (ref, mostrado) => {
    const aviso = avisoDePrecio({ precio: "189.000", cantidad: "10", referencia: { valor: ref, fuente: "trii" } });
    expect(aviso).toMatchObject({ tipo: "total" });
    const t = textoAvisoPrecio(aviso!);
    expect(t).toContain(`¿Quiso decir ${mostrado} por acción?`);
    expect(t).not.toContain("$ $");
    expect(t).not.toMatch(/\$\s{2,}|\$\u00a0/);
  });
  it.each(REFERENCIAS)("referencia %j: tipo lejos dice «(%s). ¿Es correcto?»", (ref, mostrado) => {
    const aviso = avisoDePrecio({ precio: "25.000", cantidad: "10", referencia: { valor: ref, fuente: "trii" } });
    expect(aviso).toMatchObject({ tipo: "lejos" });
    const t = textoAvisoPrecio(aviso!);
    expect(t).toContain(`(${mostrado}). ¿Es correcto?`);
    expect(t).not.toContain("$ $");
    expect(t).not.toMatch(/\$\s{2,}|\$\u00a0/);
  });
  it("lo que se compara no cambia: «$ 18.900,0» y «18.900» avisan igual", () => {
    for (const ref of ["$ 18.900,0", "18.900"]) expect(avisoDePrecio({ precio: "25.000", cantidad: "1", referencia: { valor: ref, fuente: "trii" } })).not.toBeNull();
  });
});

describe("el largo: sugerencia y aviso miden el texto crudo como el servidor (32 como máximo, con los espacios)", () => {
  const relleno = (n: number) => `${" ".repeat(n)}18.900`;
  it("32 caracteres se aceptan en el pedido y en la sugerencia; 33 se rechazan en los dos", () => {
    for (const [n, acepta] of [[26, true], [27, false]] as const) {
      const t = relleno(n);
      expect(t.length).toBe(n + 6);
      const r = leerPedidoSimulacion({ instrumentoId: "id-ficticia-a", lado: "COMPRAR", cantidad: "3", precioLimite: "4.613,27", comisionista: "TRII", saldoComisionista: "", precioActual: t });
      expect(r?.ok === true && r.valor.precioActual !== null, `pedido ${n}`).toBe(acepta);
      expect(precioSugerido({ escritoActual: t })?.fuente === "trii", `sugerido ${n}`).toBe(acepta);
    }
  });
  it("el aviso no lee un precio ni una referencia de más de 32 caracteres (no avisa, como un texto que no se lee)", () => {
    const largo = relleno(27);
    expect(avisoDePrecio({ precio: "25.000", cantidad: "10", referencia: { valor: relleno(26), fuente: "trii" } })).not.toBeNull();
    expect(avisoDePrecio({ precio: "25.000", cantidad: "10", referencia: { valor: largo, fuente: "trii" } })).toBeNull();
    expect(avisoDePrecio({ precio: `${" ".repeat(27)}25.000`, cantidad: "10", referencia: { valor: "18.900", fuente: "trii" } })).toBeNull();
  });
  it("la cantidad de más de 32 caracteres tampoco se lee: no hay aviso de «total»", () => {
    const aviso = avisoDePrecio({ precio: "189.000", cantidad: `${" ".repeat(32)}10`, referencia: { valor: "18.900", fuente: "trii" } });
    expect(aviso).toMatchObject({ tipo: "lejos" });
  });
});
