// El pedido de /edicion/senales (F6): lo que manda el formulario, leído con EXACTAMENTE sus tres claves {umbrales, motivo, versionBase} y los seis umbrales
// de las señales con EXACTAMENTE sus claves. Los rangos son los de RANGOS_UMBRALES_SENALES (una sola fuente, con su prueba espejo contra las CHECK de la base).
// Los errores llevan campo y código, nunca el valor ni las claves desconocidas. El autor no viaja aquí: sale de la sesión. Datos inventados.
import { describe, expect, it } from "vitest";
import { leerPedidoSenales, MAX_CUERPO_SENALES } from "@/app/edicion/senales/pedido-senales";
import { RANGOS_UMBRALES_SENALES, type CampoUmbralSenal } from "@/operar/senales/umbrales";

const UMBRALES = { dividendoDiasAviso: 20, comisionPctAviso: "1,5", historiaDistanciaPctAviso: 12, puntasDiferenciaPctAviso: "2,25", puntasBandaPct: 10, puntasBandaToleranciaPct: "0,5" };
const CUERPO = { umbrales: UMBRALES, motivo: "Umbrales ficticios de la prueba", versionBase: 1 };
const CAMPOS = Object.keys(RANGOS_UMBRALES_SENALES) as CampoUmbralSenal[];

const errores = (cuerpo: unknown) => {
  const r = leerPedidoSenales(cuerpo);
  return r.ok ? [] : r.errores;
};
const conUmbral = (campo: string, valor: unknown) => ({ ...CUERPO, umbrales: { ...UMBRALES, [campo]: valor } });

describe("leerPedidoSenales", () => {
  it("lee un pedido válido: umbrales en es-CO o números JSON, el motivo recortado y la versión de partida", () => {
    const r = leerPedidoSenales({ ...CUERPO, motivo: "  Subir el aviso  " });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.versionBase).toBe(1);
    expect(r.motivo).toBe("Subir el aviso");
    expect(r.umbrales).toEqual({ dividendoDiasAviso: 20, comisionPctAviso: 1.5, historiaDistanciaPctAviso: 12, puntasDiferenciaPctAviso: 2.25, puntasBandaPct: 10, puntasBandaToleranciaPct: 0.5 });
  });

  it("acepta los bordes de cada rango (los del código, no copias)", () => {
    for (const campo of CAMPOS) {
      const { min, max } = RANGOS_UMBRALES_SENALES[campo];
      expect(errores(conUmbral(campo, min)), `${campo} mínimo`).toEqual([]);
      expect(errores(conUmbral(campo, max)), `${campo} máximo`).toEqual([]);
    }
  });

  it("los bordes de la ficha: 1 a 60 días, comisión 0,1 a 5, historia 1 a 50, puntas 0,1 a 20, banda 1 a 50, tolerancia 0 a 1", () => {
    const bordes: Record<CampoUmbralSenal, readonly [number, number]> = {
      dividendoDiasAviso: [1, 60], comisionPctAviso: [0.1, 5], historiaDistanciaPctAviso: [1, 50], puntasDiferenciaPctAviso: [0.1, 20], puntasBandaPct: [1, 50], puntasBandaToleranciaPct: [0, 1],
    };
    for (const campo of CAMPOS) {
      const { min, max } = RANGOS_UMBRALES_SENALES[campo];
      expect([min, max], campo).toEqual(bordes[campo]);
    }
  });

  it.each([
    ["dividendoDiasAviso", 0], ["dividendoDiasAviso", 61], ["comisionPctAviso", "0,09"], ["comisionPctAviso", "5,01"], ["historiaDistanciaPctAviso", "0,99"], ["historiaDistanciaPctAviso", 51],
    ["puntasDiferenciaPctAviso", "0,09"], ["puntasDiferenciaPctAviso", "20,01"], ["puntasBandaPct", "0,99"], ["puntasBandaPct", 51], ["puntasBandaToleranciaPct", -0.01], ["puntasBandaToleranciaPct", "1,01"],
  ])("%s = %j está fuera de rango", (campo, valor) => {
    expect(errores(conUmbral(campo, valor))).toEqual([{ campo, codigo: "FUERA_DE_RANGO" }]);
  });

  it.each([
    ["comisionPctAviso", "1,555", "DECIMALES_DE_MAS"],
    ["puntasBandaToleranciaPct", 0.555, "DECIMALES_DE_MAS"],
    ["dividendoDiasAviso", 20.5, "DEBE_SER_ENTERO"],
    ["dividendoDiasAviso", "20,5", "DEBE_SER_ENTERO"],
    ["comisionPctAviso", "uno", "FORMATO_INVALIDO"],
    ["comisionPctAviso", "$2", "FORMATO_INVALIDO"],
    ["comisionPctAviso", "2 M", "FORMATO_INVALIDO"],
    ["puntasBandaToleranciaPct", "-0,01", "FORMATO_INVALIDO"],
    ["comisionPctAviso", "", "FORMATO_INVALIDO"],
    ["puntasBandaPct", null, "FORMATO_INVALIDO"],
    ["puntasBandaPct", true, "FORMATO_INVALIDO"],
    ["puntasBandaPct", Number.NaN, "FORMATO_INVALIDO"],
    ["historiaDistanciaPctAviso", "1".repeat(40), "FORMATO_INVALIDO"],
  ])("%s = %j → %s", (campo, valor, codigo) => {
    expect(errores(conUmbral(campo, valor))).toEqual([{ campo, codigo }]);
  });

  it("si falta un umbral, lo dice por campo (FALTA) y no lo rellena", () => {
    const { puntasBandaPct: _quitado, ...cinco } = UMBRALES;
    expect(errores({ ...CUERPO, umbrales: cinco })).toEqual([{ campo: "puntasBandaPct", codigo: "FALTA" }]);
  });

  it("si sobra un umbral, lo dice en «umbrales» sin repetir su nombre ni su valor", () => {
    const e = errores({ ...CUERPO, umbrales: { ...UMBRALES, hackeoNombreRaro: 987654 } });
    expect(e).toEqual([{ campo: "umbrales", codigo: "CLAVES_DESCONOCIDAS" }]);
    expect(JSON.stringify(e)).not.toMatch(/hackeo|987654/);
  });

  it("acumula los errores de varios campos y nunca repite el valor", () => {
    const e = errores({ ...CUERPO, umbrales: { ...UMBRALES, comisionPctAviso: "77", dividendoDiasAviso: 0, extraRaro: 1 }, motivo: "" });
    expect(e.map((x) => x.campo).sort()).toEqual(["comisionPctAviso", "dividendoDiasAviso", "motivo", "umbrales"]);
    expect(JSON.stringify(e)).not.toMatch(/77|extraRaro/);
  });

  it("el motivo: recortado, no vacío, hasta 2000 caracteres (2000 pasa, 2001 no) y texto", () => {
    expect(errores({ ...CUERPO, motivo: "   " })).toEqual([{ campo: "motivo", codigo: "VACIO" }]);
    expect(errores({ ...CUERPO, motivo: "x".repeat(2000) })).toEqual([]);
    expect(errores({ ...CUERPO, motivo: "x".repeat(2001) })).toEqual([{ campo: "motivo", codigo: "DEMASIADO_LARGO" }]);
    expect(errores({ ...CUERPO, motivo: 4613 })).toEqual([{ campo: "motivo", codigo: "FORMATO_INVALIDO" }]);
    expect(errores({ ...CUERPO, motivo: "con\u0000nulo" })).toEqual([{ campo: "motivo", codigo: "FORMATO_INVALIDO" }]);
  });

  it.each([[0], [-1], [1.5], ["1"], [null], [1_000_000_000], [Number.NaN]])("versionBase = %j no es un entero ≥ 1", (valor) => {
    expect(errores({ ...CUERPO, versionBase: valor })).toEqual([{ campo: "versionBase", codigo: "FORMATO_INVALIDO" }]);
  });

  it("versionBase 1 y 999999999 pasan", () => {
    expect(errores({ ...CUERPO, versionBase: 1 })).toEqual([]);
    expect(errores({ ...CUERPO, versionBase: 999_999_999 })).toEqual([]);
  });

  it.each([
    ["con una clave de más (el autor no viaja)", { ...CUERPO, autorId: "otro" }],
    ["sin motivo", { umbrales: UMBRALES, versionBase: 1 }],
    ["sin versionBase", { umbrales: UMBRALES, motivo: "x" }],
    ["sin umbrales", { motivo: "x", versionBase: 1 }],
    ["con los umbrales planos (la forma de las alertas)", { ...UMBRALES, motivo: "x", versionBase: 1 }],
    ["un arreglo", []],
    ["nulo", null],
    ["un texto", "x"],
  ])("un cuerpo %s es FORMATO_INVALIDO en «cuerpo»", (_n, cuerpo) => {
    expect(errores(cuerpo)).toEqual([{ campo: "cuerpo", codigo: "FORMATO_INVALIDO" }]);
  });

  it.each([["un arreglo", []], ["nulo", null], ["un texto", "x"], ["un número", 3]])("«umbrales» como %s es FORMATO_INVALIDO en «umbrales»", (_n, valor) => {
    expect(errores({ ...CUERPO, umbrales: valor })).toEqual([{ campo: "umbrales", codigo: "FORMATO_INVALIDO" }]);
  });

  it("el tope del cuerpo cabe el motivo más largo y lo demás, y no se pasa", () => {
    expect(MAX_CUERPO_SENALES).toBeGreaterThanOrEqual(2000 * 4 + 512);
    expect(MAX_CUERPO_SENALES).toBeLessThan(1_000_000);
  });

  it("no toca el objeto de entrada (inmutable) y devuelve valores congelados", () => {
    const entrada = JSON.parse(JSON.stringify(CUERPO)) as typeof CUERPO;
    const copia = JSON.stringify(entrada);
    const r = leerPedidoSenales(entrada);
    expect(JSON.stringify(entrada)).toBe(copia);
    if (r.ok) expect(Object.isFrozen(r.umbrales)).toBe(true);
  });
});
