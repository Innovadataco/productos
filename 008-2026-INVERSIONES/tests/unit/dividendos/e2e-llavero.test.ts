// El e2e que siembra DESDE el proceso de la prueba (importarArchivoTrii y los decretos cifran la fila cruda) necesita las claves de cifrado de prueba en SU
// entorno, no solo en el del servidor web. playwright.config.ts las sortea UNA vez por corrida y las deja en process.env (como el secreto de la sesión): los
// procesos de las pruebas, que vuelven a leer el archivo, heredan las mismas y el servidor web usa esas mismas. Sin claves reales.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const NOMBRES = ["CIFRADO_CLAVE_ACTIVA", "CIFRADO_CLAVE_V1", "CIFRADO_CLAVE_V2", "E2E_CIFRADO_CLAVE_V1", "E2E_AUTH_SECRET", "E2E_HOY"] as const;
const guardado: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const n of NOMBRES) {
    guardado[n] = process.env[n];
    delete process.env[n];
  }
  vi.resetModules();
});
afterEach(() => {
  for (const n of NOMBRES) {
    if (guardado[n] === undefined) delete process.env[n];
    else process.env[n] = guardado[n];
  }
});

describe("playwright.config.ts · las claves de cifrado de prueba", () => {
  it("quedan en process.env (versión activa v1 y una clave v1 de 32 bytes en base64) y son las mismas que recibe el servidor web", async () => {
    const { default: config } = await import("../../../playwright.config");
    expect(process.env.CIFRADO_CLAVE_ACTIVA).toBe("v1");
    expect(Buffer.from(process.env.CIFRADO_CLAVE_V1 ?? "", "base64")).toHaveLength(32);
    const env = (config.webServer as { env: Record<string, string> }).env;
    expect(env.CIFRADO_CLAVE_ACTIVA).toBe(process.env.CIFRADO_CLAVE_ACTIVA);
    expect(env.CIFRADO_CLAVE_V1).toBe(process.env.CIFRADO_CLAVE_V1);
  });

  it("la clave de prueba es SIEMPRE la suya: si la terminal exporta una clave real (CIFRADO_CLAVE_V1) o otra versión activa (v2), el e2e las pisa y usa la aleatoria y v1", async () => {
    const real = Buffer.alloc(32, 9).toString("base64");
    process.env.CIFRADO_CLAVE_ACTIVA = "v2";
    process.env.CIFRADO_CLAVE_V1 = real;
    process.env.CIFRADO_CLAVE_V2 = real;
    const { default: config } = await import("../../../playwright.config");
    expect(process.env.CIFRADO_CLAVE_ACTIVA).toBe("v1");
    expect(process.env.CIFRADO_CLAVE_V1).not.toBe(real);
    expect(process.env.CIFRADO_CLAVE_V1).toBe(process.env.E2E_CIFRADO_CLAVE_V1);
    expect(process.env.CIFRADO_CLAVE_V2).toBe("");
    const env = (config.webServer as { env: Record<string, string> }).env;
    expect([env.CIFRADO_CLAVE_ACTIVA, env.CIFRADO_CLAVE_V1, env.CIFRADO_CLAVE_V2]).toEqual(["v1", process.env.E2E_CIFRADO_CLAVE_V1, ""]);
    const { obtenerLlavero } = await import("@/cifrado/llavero");
    expect(obtenerLlavero().activa).toBe("v1");
  });

  it("los workers (que heredan E2E_CIFRADO_CLAVE_V1) y el proceso que arranca el servidor comparten UNA clave aleatoria por corrida", async () => {
    const compartida = Buffer.alloc(32, 5).toString("base64");
    process.env.E2E_CIFRADO_CLAVE_V1 = compartida;
    process.env.CIFRADO_CLAVE_V1 = Buffer.alloc(32, 9).toString("base64");
    const { default: config } = await import("../../../playwright.config");
    expect(process.env.CIFRADO_CLAVE_V1).toBe(compartida);
    expect((config.webServer as { env: Record<string, string> }).env.CIFRADO_CLAVE_V1).toBe(compartida);
  });

  it("el llavero del código acepta esas claves (importarArchivoTrii ya no falla con «Falta CIFRADO_CLAVE_ACTIVA»)", async () => {
    await import("../../../playwright.config");
    const { obtenerLlavero } = await import("@/cifrado/llavero");
    expect(obtenerLlavero().activa).toBe("v1");
  });
});
