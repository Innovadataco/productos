// El pedido de /edicion/decretos (D1, R2): claves EXACTAS (el autor sale de la sesión, nunca del cuerpo), de 1 a 12
// cuotas sin números repetidos, tipos estrictos, tope del cuerpo derivado de los topes de los campos; los errores llevan
// solo campo y código, nunca el valor. Las reglas del dominio (valor, fechas, referencia) son del espejo del CSV. Puro.
import { describe, expect, it } from "vitest";
import { leerPedidoDecretos, MAX_CUERPO_DECRETOS } from "@/app/edicion/decretos/pedido-decretos";

const CUOTA = { cuota: 1, valorPorAccion: "44", fechaEx: "2027-03-15", fechaPago: "2027-03-29", versionBase: 0, anulada: false, nota: null };
const PEDIDO = {
  especie: "FICTICIAA", tipo: "ORDINARIO", fechaAnuncio: "2027-01-12", moneda: "COP", referencia: "sfc:ficticio-000001", nota: null,
  cuotas: [CUOTA, { ...CUOTA, cuota: 2, valorPorAccion: "48" }],
};
const errores = (v: unknown) => {
  const r = leerPedidoDecretos(v);
  return r.ok ? [] : r.errores.map((e) => `${e.campo}:${e.codigo}`);
};

describe("pedido de decretos · lo que acepta", () => {
  it("un pedido válido sale tal cual, con el texto vacío de la nota convertido en nulo", () => {
    const r = leerPedidoDecretos({ ...PEDIDO, nota: "  " });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.pedido).toEqual({ ...PEDIDO, nota: null });
    expect(r.pedido.cuotas).toHaveLength(2);
  });

  it("una cuota anulada lleva su nota; una nota vacía de una cuota normal es nula", () => {
    const r = leerPedidoDecretos({ ...PEDIDO, cuotas: [{ ...CUOTA, anulada: true, nota: "duplicado" }, { ...CUOTA, cuota: 2, nota: "" }] });
    expect(r.ok && r.pedido.cuotas.map((c) => [c.anulada, c.nota])).toEqual([[true, "duplicado"], [false, null]]);
  });

  it("12 cuotas caben; el tope del cuerpo cubre el pedido más grande posible", () => {
    const cuotas = Array.from({ length: 12 }, (_, i) => ({ ...CUOTA, cuota: i + 1, anulada: true, nota: "ñ".repeat(500) }));
    expect(errores({ ...PEDIDO, cuotas })).toEqual([]);
    const grande = JSON.stringify({ ...PEDIDO, referencia: "ñ".repeat(500), nota: "ñ".repeat(500), cuotas });
    expect(new TextEncoder().encode(grande).length).toBeLessThanOrEqual(MAX_CUERPO_DECRETOS);
    expect(MAX_CUERPO_DECRETOS).toBeLessThan(128 * 1024);
  });
});

describe("pedido de decretos · DIV-USD", () => {
  it("la moneda USD se lee como texto y llega al pedido tal cual (la regla de qué monedas valen es la del CSV, en leerFormulario)", () => {
    const r = leerPedidoDecretos({ ...PEDIDO, moneda: "USD" });
    expect(r.ok && r.pedido.moneda).toBe("USD");
  });
});

describe("pedido de decretos · lo que rechaza", () => {
  it("el cuerpo debe ser un objeto con EXACTAMENTE sus claves: ni de menos ni de más (nunca el autor)", () => {
    for (const v of [null, [], "x", 3, {}, { ...PEDIDO, registradoPorId: "otro" }, { ...PEDIDO, usuarioId: "otro" }]) expect(errores(v), JSON.stringify(v)).toEqual(["cuerpo:FORMATO_INVALIDO"]);
    const { moneda: _m, ...sinMoneda } = PEDIDO;
    expect(errores(sinMoneda)).toEqual(["cuerpo:FORMATO_INVALIDO"]);
  });

  it("cada cuota con EXACTAMENTE sus claves", () => {
    expect(errores({ ...PEDIDO, cuotas: [{ ...CUOTA, extra: 1 }] })).toEqual(["cuotas[0]:FORMATO_INVALIDO"]);
    const { versionBase: _v, ...sinBase } = CUOTA;
    expect(errores({ ...PEDIDO, cuotas: [CUOTA, sinBase] })).toEqual(["cuotas[1]:FORMATO_INVALIDO"]);
    expect(errores({ ...PEDIDO, cuotas: [null] })).toEqual(["cuotas[0]:FORMATO_INVALIDO"]);
  });

  it("de 1 a 12 cuotas, y sin números repetidos", () => {
    expect(errores({ ...PEDIDO, cuotas: [] })).toEqual(["cuotas:CUOTAS_VACIAS"]);
    expect(errores({ ...PEDIDO, cuotas: "x" })).toEqual(["cuotas:FORMATO_INVALIDO"]);
    expect(errores({ ...PEDIDO, cuotas: Array.from({ length: 13 }, (_, i) => ({ ...CUOTA, cuota: i + 1 })) })).toEqual(["cuotas:CUOTAS_DEMASIADAS"]);
    expect(errores({ ...PEDIDO, cuotas: [CUOTA, CUOTA] })).toEqual(["cuota1.cuota:DECRETO_REPETIDO"]);
  });

  it("tipos estrictos: textos donde van textos, número entero en la cuota y en la versión de partida, booleano en anulada", () => {
    expect(errores({ ...PEDIDO, especie: 4 })).toEqual(["especie:FORMATO_INVALIDO"]);
    expect(errores({ ...PEDIDO, moneda: null })).toEqual(["moneda:FORMATO_INVALIDO"]);
    expect(errores({ ...PEDIDO, referencia: "a\u0000b" })).toEqual(["referencia:FORMATO_INVALIDO"]);
    expect(errores({ ...PEDIDO, nota: 5 })).toEqual(["nota:FORMATO_INVALIDO"]);
    expect(errores({ ...PEDIDO, tipo: "OTRO" })).toEqual(["tipo:TIPO_DESCONOCIDO"]);
    expect(errores({ ...PEDIDO, cuotas: [{ ...CUOTA, cuota: "1" }] })).toEqual(["cuotas[0].cuota:FORMATO_INVALIDO"]);
    expect(errores({ ...PEDIDO, cuotas: [{ ...CUOTA, cuota: 1.5 }] })).toEqual(["cuotas[0].cuota:FORMATO_INVALIDO"]);
    expect(errores({ ...PEDIDO, cuotas: [{ ...CUOTA, versionBase: -1 }] })).toEqual(["cuota1.versionBase:FORMATO_INVALIDO"]);
    expect(errores({ ...PEDIDO, cuotas: [{ ...CUOTA, versionBase: 1.5 }] })).toEqual(["cuota1.versionBase:FORMATO_INVALIDO"]);
    expect(errores({ ...PEDIDO, cuotas: [{ ...CUOTA, anulada: "NO" }] })).toEqual(["cuota1.anulada:FORMATO_INVALIDO"]);
    expect(errores({ ...PEDIDO, cuotas: [{ ...CUOTA, valorPorAccion: 44 }] })).toEqual(["cuota1.valorPorAccion:FORMATO_INVALIDO"]);
    expect(errores({ ...PEDIDO, cuotas: [{ ...CUOTA, fechaEx: null }] })).toEqual(["cuota1.fechaEx:FORMATO_INVALIDO"]);
  });

  it("una nota solo va en una cuota anulada; los textos tienen tope", () => {
    expect(errores({ ...PEDIDO, cuotas: [{ ...CUOTA, nota: "algo" }] })).toEqual(["cuota1.nota:NOTA_SOLO_ANULADA"]);
    expect(errores({ ...PEDIDO, nota: "x".repeat(2001) })).toEqual(["nota:DEMASIADO_LARGO"]);
    expect(errores({ ...PEDIDO, cuotas: [{ ...CUOTA, valorPorAccion: "1".repeat(65) }] })).toEqual(["cuota1.valorPorAccion:DEMASIADO_LARGO"]);
  });

  it("los errores no repiten ningún valor recibido", () => {
    const r = leerPedidoDecretos({ ...PEDIDO, especie: 4613, referencia: "x\u0000valor-secreto-4613", cuotas: [{ ...CUOTA, valorPorAccion: 4613 }] });
    expect(r.ok).toBe(false);
    expect(r.ok ? 0 : r.errores.length).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(r)).not.toContain("4613");
  });
});
