/** §2.1: sin variables no hay omisión; una presente que no sirve lanza, nombrando la variable y no su valor. */
import { describe, expect, test } from "vitest";
import { leerConfiguracionDeAcceso } from "@/config/acceso";
import { ErrorMostrable } from "@/errores";

const leer = (VIGIA_RP_ID?: string, VIGIA_ORIGEN?: string) =>
  leerConfiguracionDeAcceso({ VIGIA_RP_ID, VIGIA_ORIGEN });

describe("cuando falta", () => {
  test.each([
    ["las dos", undefined, undefined, ["VIGIA_RP_ID", "VIGIA_ORIGEN"]],
    ["las dos vacías", "", "", ["VIGIA_RP_ID", "VIGIA_ORIGEN"]],
    ["el RP ID", undefined, "https://vigia.example", ["VIGIA_RP_ID"]],
    ["el origen", "vigia.example", undefined, ["VIGIA_ORIGEN"]],
  ])("%s: lo dice, sin omisión", (_caso, rpId, origen, variables) => {
    expect(leer(rpId, origen)).toEqual({ estado: "falta", variables });
  });

  test("ni en desarrollo pone localhost", () => {
    expect(leerConfiguracionDeAcceso({ NODE_ENV: "development" })).toMatchObject({ estado: "falta" });
  });
});

describe("parejas válidas", () => {
  test.each([
    ["localhost", "http://localhost:5011"],
    ["localhost", "http://localhost"],
    ["localhost", "https://localhost:5011"],
    ["vigia.example", "https://vigia.example"],
    ["vigia.example", "https://vigia.example:8443"],
    ["vigia.example", "https://app.vigia.example"],
    ["app.vigia.example", "https://app.vigia.example"],
    ["xn--viga-2pa.example", "https://xn--viga-2pa.example"],
  ])("RP ID %s con %s", (rpId, origen) => {
    expect(leer(rpId, origen)).toEqual({ estado: "lista", rpId, origen });
  });
});

const ORIGENES_MALOS = [
  "https://vigia.example/",
  "https://vigia.example/ruta",
  "https://vigia.example?a=1",
  "https://vigia.example#a",
  "https://persona@vigia.example",
  "https://vigia.example:443",
  "HTTPS://vigia.example",
  "https://VIGIA.example",
  "https://vigía.example",
  " https://vigia.example",
  "http://vigia.example",
  "http://app.localhost",
  "http://localhost.vigia.example",
  "ftp://vigia.example",
  "vigia.example",
  "null",
  "https://127.0.0.1",
  "http://127.0.0.1:5011",
  "https://[::1]",
  "https://vigia.example.",
  "https://vi_gia.example",
];

const RP_ID_MALOS = [
  "VIGIA.example",
  "vigia.example.",
  ".vigia.example",
  "vigia..example",
  "vigia.example:5011",
  "https://vigia.example",
  "vigía.example",
  "127.0.0.1",
  "example",
  "-vigia.example",
  `${"a".repeat(64)}.example`,
];

describe("valores que no sirven", () => {
  test.each(ORIGENES_MALOS)("origen %j", (origen) => {
    expect(() => leer("vigia.example", origen)).toThrow(/^VIGIA_ORIGEN /);
  });

  test.each(ORIGENES_MALOS)("origen %j aunque falte el RP ID", (origen) => {
    expect(() => leer(undefined, origen)).toThrow(/^VIGIA_ORIGEN /);
  });

  test.each(RP_ID_MALOS)("RP ID %j", (rpId) => {
    expect(() => leer(rpId, "https://app.vigia.example")).toThrow(/^VIGIA_RP_ID /);
    expect(() => leer(rpId, undefined)).toThrow(/^VIGIA_RP_ID /);
  });

  test.each([
    ["sin el punto", "vigia.example", "https://otravigia.example"],
    ["más largo que el host", "app.vigia.example", "https://vigia.example"],
    ["de otro dominio", "otro.example", "https://vigia.example"],
    ["localhost con un dominio", "localhost", "https://vigia.example"],
  ])("RP ID %s no corresponde al origen", (_caso, rpId, origen) => {
    expect(() => leer(rpId, origen)).toThrow(/^VIGIA_RP_ID /);
  });

  test("el error no repite el valor", () => {
    const mensaje = (accion: () => unknown) => {
      try {
        accion();
      } catch (error) {
        const { message, cause } = error as Error;
        expect(cause).toBeUndefined();
        return message;
      }
      throw new Error("no lanzó");
    };

    expect(mensaje(() => leer("vigia.example", "https://secreto.example/x"))).not.toContain("secreto");
    expect(mensaje(() => leer("vigia.example", "no es://secreto"))).not.toContain("secreto");
    expect(mensaje(() => leer("Secreto.example", undefined))).not.toMatch(/secreto/i);
    expect(mensaje(() => leer("secreto.example", "https://vigia.example"))).not.toContain("secreto");
  });
});

describe("el error de una variable que no sirve", () => {
  // Solo los mensajes propios se muestran al no arrancar y en los comandos: uno cualquiera perdería el nombre.
  test.each([
    { VIGIA_RP_ID: "Mayusculas.Example" },
    { VIGIA_ORIGEN: "vigia.example" },
    { VIGIA_RP_ID: "otro.example", VIGIA_ORIGEN: "https://vigia.example" },
  ])("es mostrable: %j", (env) => {
    expect(() => leerConfiguracionDeAcceso(env)).toThrow(ErrorMostrable);
  });
});
