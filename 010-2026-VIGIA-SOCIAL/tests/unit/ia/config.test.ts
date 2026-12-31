import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import { MODELOS_ADMITIDOS, configDesde, rechazarModeloDeNube } from "@/ia/config";

function errorDe(env: Record<string, string>): Error & { codigo?: string } {
  try {
    configDesde(env);
  } catch (error) {
    return error as Error;
  }
  throw new Error("se admitió");
}

/** La segunda barrera se prueba sola: con la lista delante, ninguna prueba de extremo a extremo la alcanza. */
describe("rechazarModeloDeNube", () => {
  it.each(["algo:cloud", "algo:120b-cloud", "algo-cloud", "ALGO:120B-Cloud", "cloud", "algo-cloud:latest"])(
    "rechaza %s",
    (modelo) => {
      expect(() => rechazarModeloDeNube(modelo)).toThrow(
        expect.objectContaining({ message: "Fallo del modelo: CONFIG_INVALIDA (VIGIA_IA_MODELO)." }),
      );
    },
  );

  it.each(["cloud-inventado:1b", "algo:1b-local", ...MODELOS_ADMITIDOS])("deja pasar %s", (modelo) => {
    expect(() => rechazarModeloDeNube(modelo)).not.toThrow();
  });
});

describe("configDesde", () => {
  it("sin variables, o vacías, usa las omisiones", () => {
    for (const env of [{}, { VIGIA_IA_MODELO: "", VIGIA_IA_PLAZO_MS: "" }]) {
      const config = configDesde(env);
      expect(config).toMatchObject({ proveedor: "local", modelo: "gemma2:27b", plazoMs: 60_000, contexto: 4096 });
      expect(config.direccion.href).toBe("http://localhost:11435/");
      expect(Object.isFrozen(config)).toBe(true);
    }
  });

  it("toma lo que venga en el entorno recibido", () => {
    const config = configDesde({
      VIGIA_IA_PROVEEDOR: "local",
      VIGIA_IA_DIRECCION: "http://10.0.0.1:1234",
      VIGIA_IA_MODELO: "ornith:9b",
      VIGIA_IA_PLAZO_MS: "5000",
      VIGIA_IA_CONTEXTO: "6000",
    });
    expect(config).toMatchObject({ modelo: "ornith:9b", plazoMs: 5000, contexto: 6000 });
    expect(config.direccion.href).toBe("http://10.0.0.1:1234/");
  });

  it.each([
    ["VIGIA_IA_PLAZO_MS", "1000"], ["VIGIA_IA_PLAZO_MS", "600000"],
    ["VIGIA_IA_CONTEXTO", "2048"], ["VIGIA_IA_CONTEXTO", "8192"],
  ])("admite el borde %s=%s", (variable, valor) => {
    expect(() => configDesde({ [variable]: valor })).not.toThrow();
  });

  it.each([
    ["VIGIA_IA_PROVEEDOR", "proveedor-ajeno"], ["VIGIA_IA_MODELO", "modelo con espacio"],
    ["VIGIA_IA_MODELO", "m".repeat(129)],
    ["VIGIA_IA_PLAZO_MS", "999"], ["VIGIA_IA_PLAZO_MS", "600001"], ["VIGIA_IA_PLAZO_MS", "5e3"],
    ["VIGIA_IA_PLAZO_MS", "5000.5"], ["VIGIA_IA_PLAZO_MS", " 5000"], ["VIGIA_IA_PLAZO_MS", "-5000"],
    ["VIGIA_IA_CONTEXTO", "2047"], ["VIGIA_IA_CONTEXTO", "8193"], ["VIGIA_IA_CONTEXTO", "cuatro mil"],
  ])("%s=%j falla nombrando la variable y sin repetir el valor", (variable, valor) => {
    const error = errorDe({ [variable]: valor });
    expect(error.codigo).toBe("CONFIG_INVALIDA");
    expect(error.message).toBe(`Fallo del modelo: CONFIG_INVALIDA (${variable}).`);
    expect(inspect(error)).not.toContain(`'${valor}'`);
  });

  it("la lista de modelos es cerrada y está congelada", () => {
    expect([...MODELOS_ADMITIDOS]).toEqual(["gemma2:27b", "ornith:9b"]);
    expect(Object.isFrozen(MODELOS_ADMITIDOS)).toBe(true);
  });

  it.each([...MODELOS_ADMITIDOS])("admite %s", (modelo) => {
    expect(configDesde({ VIGIA_IA_MODELO: modelo }).modelo).toBe(modelo);
  });

  it.each([
    "algo:cloud", "modelo-desconocido:1b", "gemma2", "gemma2:9b", "GEMMA2:27B", " gemma2:27b", "gemma2:27b ",
    "gemma2:27b-cloud", "toString",
  ])("rechaza %j: la comparación es exacta", (modelo) => {
    const error = errorDe({ VIGIA_IA_MODELO: modelo });
    expect(error.message).toBe("Fallo del modelo: CONFIG_INVALIDA (VIGIA_IA_MODELO).");
  });

  it("una dirección de fuera falla cerrado, con la variable y sin la dirección", () => {
    const error = errorDe({ VIGIA_IA_DIRECCION: "http://secreto.ejemplo.example" });
    expect(error.codigo).toBe("DIRECCION_NO_PERMITIDA");
    expect(error.message).toBe("Fallo del modelo: DIRECCION_NO_PERMITIDA (VIGIA_IA_DIRECCION).");
    expect(inspect(error)).not.toContain("secreto");
  });
});
