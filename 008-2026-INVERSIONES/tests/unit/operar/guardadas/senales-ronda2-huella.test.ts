// E2' · segunda ronda · #5 (ts #12) · `huellaDe` captura SOLO los errores del JSON canónico (TypeError de src/ia/hash.ts); cualquier otro se relanza. ROJO primero.
import { beforeEach, describe, expect, it, vi } from "vitest";

const huella = vi.hoisted(() => ({ falla: null as Error | null }));
vi.mock("@/operar/guardadas/huella", async (importarOriginal) => {
  const real = await importarOriginal<typeof import("@/operar/guardadas/huella")>();
  return { ...real, huellaSimulacion: (p: Parameters<typeof real.huellaSimulacion>[0]) => { if (huella.falla !== null) throw huella.falla; return real.huellaSimulacion(p); } };
});

import { ErrorCanonico } from "@/ia/hash";
import { ErrorFilaSimulacion } from "@/operar/guardadas/fila";
import { leerFilaGuardada } from "@/operar/guardadas/senales-guardadas";
import { filaConSenales } from "./apoyo/fila-v5.ficticio";

beforeEach(() => {
  huella.falla = null;
});

describe("#5 · el error de la huella", () => {
  it("CONTROL: sin fallo, la v5 se lee", () => {
    expect(() => leerFilaGuardada(filaConSenales())).not.toThrow();
  });
  it.each([
    "Valor sin forma JSON canónica.",
    "Valor demasiado profundo para el JSON canónico.",
    "Valor con ciclos: sin forma JSON canónica.",
    "Solo enteros seguros: los decimales van en texto.",
    "Arreglo con huecos o undefined.",
    "Solo objetos planos.",
  ])("el error del canónico «%s» da FORMA en «huella»", (mensaje) => {
    const fila = filaConSenales();
    huella.falla = new ErrorCanonico(mensaje);
    try {
      leerFilaGuardada(fila);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(ErrorFilaSimulacion);
      expect((e as ErrorFilaSimulacion).campo).toBe("huella");
    }
  });
  it("un TypeError de programación (otro mensaje) se relanza tal cual, no se vuelve FORMA", () => {
    const fila = filaConSenales();
    huella.falla = new TypeError("x is not a function");
    expect(() => leerFilaGuardada(fila)).toThrow("x is not a function");
    expect(() => leerFilaGuardada(fila)).not.toThrow(ErrorFilaSimulacion);
  });
  it("un TypeError SUELTO con el texto de un error del canónico NO se vuelve FORMA: se reconoce por la clase, no por el mensaje", () => {
    const fila = filaConSenales();
    huella.falla = new TypeError("Solo enteros seguros: los decimales van en texto.");
    expect(() => leerFilaGuardada(fila)).not.toThrow(ErrorFilaSimulacion);
    expect(() => leerFilaGuardada(fila)).toThrow(TypeError);
  });
  it("un error que no es TypeError tampoco se vuelve FORMA", () => {
    const fila = filaConSenales();
    huella.falla = new RangeError("otro");
    expect(() => leerFilaGuardada(fila)).toThrow(RangeError);
  });
});
