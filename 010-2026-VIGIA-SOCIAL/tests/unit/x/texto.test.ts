import { describe, expect, it } from "vitest";
import { separarDestinatarios } from "@/x/texto";

describe("separarDestinatarios", () => {
  it("quita la tanda inicial de menciones de una respuesta y las devuelve sin arroba", () => {
    expect(separarDestinatarios("@cuenta_ejemplo @otra_2 hola", true)).toEqual({
      texto: "hola",
      destinatarios: ["cuenta_ejemplo", "otra_2"],
    });
  });

  it("no toca un texto que no es respuesta", () => {
    expect(separarDestinatarios("@cuenta_ejemplo hola", false)).toEqual({
      texto: "@cuenta_ejemplo hola",
      destinatarios: [],
    });
  });

  it("conserva las menciones de adentro", () => {
    expect(separarDestinatarios("@cuenta_ejemplo gracias a @otra_cuenta", true)).toEqual({
      texto: "gracias a @otra_cuenta",
      destinatarios: ["cuenta_ejemplo"],
    });
  });

  it("deja vacía una respuesta de solo menciones", () => {
    expect(separarDestinatarios("@cuenta_ejemplo\n@otra_cuenta ", true)).toEqual({
      texto: "",
      destinatarios: ["cuenta_ejemplo", "otra_cuenta"],
    });
  });

  it("acepta un usuario de 15 caracteres", () => {
    expect(separarDestinatarios("@abcdefghij12345 hola", true).destinatarios).toEqual(["abcdefghij12345"]);
  });

  it.each([
    "@nombre_demasiado_largo hola",
    "@abcdefghij123456 hola",
    "persona@ejemplo.invalid escribe",
    "@persona@ejemplo.invalid",
    "@ hola",
    "  sin menciones",
    "",
  ])("no parte %j", (texto) => {
    expect(separarDestinatarios(texto, true)).toEqual({ texto, destinatarios: [] });
  });

  it.each([
    ["muchas menciones", "@a ".repeat(33_334)],
    ["muchos espacios", `${" ".repeat(100_000)}x`],
    ["un usuario enorme", `@${"a".repeat(100_000)}`],
  ])("resuelve 100.000 caracteres sin retroceso exponencial: %s", (_caso, texto) => {
    const inicio = performance.now();
    const resultado = separarDestinatarios(texto, true);
    expect(performance.now() - inicio).toBeLessThan(1_000);
    expect(resultado.destinatarios).toHaveLength(texto.startsWith("@a ") ? 33_334 : 0);
  });
});
