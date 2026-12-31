import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";
import { huellaDeSesionParaX, huellaDeState } from "@/conexion-x/huellas";

const sha = (t: string) => createHash("sha256").update(t).digest("hex");

describe("huellas", () => {
  test("la de sesión es la del plan y no sirve para entrar (no es el SHA del token solo)", () => {
    const h = huellaDeSesionParaX("token-inventado");
    expect(h.toString("hex")).toBe(sha("vs010|conexion-x|token-inventado"));
    expect(h.toString("hex")).not.toBe(sha("token-inventado"));
  });

  test("la del state mide 32 bytes y no coincide con la de sesión del mismo valor", () => {
    const h = huellaDeState("valor");
    expect(h).toHaveLength(32);
    expect(h.equals(huellaDeState("valor"))).toBe(true);
    expect(h.equals(huellaDeState("valor2"))).toBe(false);
    expect(h.equals(huellaDeSesionParaX("valor"))).toBe(false);
  });

  test.each([huellaDeState, huellaDeSesionParaX])("un valor vacío no tiene huella", (huella) => {
    expect(() => huella("")).toThrow("vacío");
  });
});
