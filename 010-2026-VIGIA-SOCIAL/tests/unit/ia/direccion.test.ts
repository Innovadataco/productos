import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import { validarDireccion } from "@/ia/direccion";

function errorDe(texto: string): Error & { codigo?: string } {
  try {
    validarDireccion(texto);
  } catch (error) {
    return error as Error;
  }
  throw new Error(`se admitió: ${texto}`);
}

describe("direcciones admitidas", () => {
  it.each([
    "http://localhost:11435", "https://LOCALHOST", "http://localhost:11435/", "http://[::1]:11435",
    "http://127.0.0.1", "http://127.255.255.254", "http://10.0.0.1", "http://172.16.0.1", "http://172.31.255.254",
    "http://192.168.0.1", "http://100.64.0.1", "http://100.127.255.254",
  ])("%s", (texto) => {
    expect(validarDireccion(texto)).toBeInstanceOf(URL);
  });

  it.each(["http://0x7f000001", "http://2130706433", "http://127.1", "http://127.0.0.1."])(
    "%s es otra escritura del propio equipo y sale normalizada",
    (texto) => {
      expect(validarDireccion(texto).hostname).toBe("127.0.0.1");
    },
  );
});

describe("direcciones rechazadas", () => {
  it.each([
    "http://ejemplo.example", "http://localhost.ejemplo.example", "http://10.0.0.1.ejemplo.example",
    "http://localhost.", "http://ejemplo.example.", "http://172.15.0.1", "http://172.32.0.1", "http://100.63.0.1",
    "http://100.128.0.1", "http://192.169.0.1", "http://192.167.0.1", "http://11.0.0.1", "http://169.254.169.254",
    "http://0.0.0.0", "http://8.8.8.8", "http://[::ffff:8.8.8.8]", "http://[::]", "http://[::2]",
    "ftp://localhost", "file:///localhost", "localhost:11435", "//localhost", "", "no es una url",
    "http://usuario@localhost", "http://:clave@localhost", "http://usuario:clave@localhost",
    "http://localhost/api", "http://localhost?a=1", "http://localhost?", "http://localhost#a", "http://localhost#",
  ])("%j", (texto) => {
    expect(errorDe(texto).codigo).toBe("DIRECCION_NO_PERMITIDA");
  });

  it("rechaza lo que no es texto", () => {
    expect(errorDe(undefined as unknown as string).codigo).toBe("DIRECCION_NO_PERMITIDA");
  });

  it("el error no repite la dirección", () => {
    for (const texto of ["http://secreto.ejemplo.example:1234", "secreto sin forma"]) {
      expect(inspect(errorDe(texto))).not.toContain("secreto");
    }
  });
});
