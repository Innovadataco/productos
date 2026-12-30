import { describe, expect, test } from "vitest";
import { NIVEL_LOG_OMISION, PUERTO_OMISION, VERSION_OMISION, leerEntorno } from "@/config/entorno";

describe("leerEntorno", () => {
  test("sin variables usa las omisiones documentadas", () => {
    expect(leerEntorno({})).toEqual({ puerto: 5010, nivelLog: "info", version: "local" });
    expect([PUERTO_OMISION, NIVEL_LOG_OMISION, VERSION_OMISION]).toEqual([5010, "info", "local"]);
  });

  test("trata la cadena vacía como ausente", () => {
    expect(leerEntorno({ VIGIA_PUERTO: "", VIGIA_NIVEL_LOG: "", APP_VERSION: "" })).toEqual(leerEntorno({}));
  });

  test("lee los valores del entorno", () => {
    const entorno = leerEntorno({ VIGIA_PUERTO: "7010", VIGIA_NIVEL_LOG: "debug", APP_VERSION: "version-de-prueba" });
    expect(entorno).toEqual({ puerto: 7010, nivelLog: "debug", version: "version-de-prueba" });
  });

  test.each(["1", "65535"])("acepta el puerto límite %s", (puerto) => {
    expect(leerEntorno({ VIGIA_PUERTO: puerto }).puerto).toBe(Number(puerto));
  });

  test.each(["0", "65536", "-1", "80.5", "abc", "1e3", "0x50", " ", "５０１０"])("rechaza el puerto %j", (puerto) => {
    expect(() => leerEntorno({ VIGIA_PUERTO: puerto })).toThrow(/VIGIA_PUERTO/);
  });

  test.each(["raro", "INFO", "toString"])("rechaza el nivel %j", (nivel) => {
    expect(() => leerEntorno({ VIGIA_NIVEL_LOG: nivel })).toThrow(/VIGIA_NIVEL_LOG.*debug.*info.*warn.*error/);
  });

  test("el mensaje de error no vuelca el resto del entorno", () => {
    const env = { VIGIA_PUERTO: "malo", SECRETO_FICTICIO: "valor-que-no-debe-salir" };
    expect(() => leerEntorno(env)).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining("valor-que-no-debe-salir") }),
    );
  });

  test("el resultado es inmutable", () => {
    expect(Object.isFrozen(leerEntorno({}))).toBe(true);
  });
});
