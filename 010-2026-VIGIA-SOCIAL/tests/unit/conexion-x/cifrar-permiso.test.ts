import { randomBytes } from "node:crypto";
import { inspect } from "node:util";
import { describe, expect, test } from "vitest";
import { abrirCifradorDePermiso } from "@/conexion-x/cifrar-permiso";
import { ErrorCifrado } from "@/cifrado/errores";
import { cifrarDato, abrirLlaveCliente, generarLlaveCliente } from "@/cifrado/llave-cliente";
import type { Llavero } from "@/cifrado/llavero";
import { Secreto } from "@/x/secreto";

const llavero: Llavero = { activa: "v1", claves: new Map([["v1", randomBytes(32)]]) };
const CLIENTE_A = "00000000-0000-4000-8000-00000000000a";
const CLIENTE_B = "00000000-0000-4000-8000-00000000000b";
const FILA = "00000000-0000-4000-8000-000000000001";
const OTRA = "00000000-0000-4000-8000-000000000002";

const llaveDe = (clienteId: string, version = 1) => ({
  clienteId,
  version,
  sobre: generarLlaveCliente(clienteId, version, llavero).sobre as unknown,
  llavero,
});
const LLAVE_A = llaveDe(CLIENTE_A);
const cifrador = () => abrirCifradorDePermiso(LLAVE_A);
const permiso = () => ({ acceso: new Secreto("centinela-acceso"), renovacion: new Secreto("centinela-renovacion") });

function errorDe(f: () => unknown): Error {
  try {
    f();
  } catch (e) {
    return e as Error;
  }
  throw new Error("no lanzó");
}

describe("permiso cifrado", () => {
  test("ida y vuelta, con los dos tokens en un solo sobre que no los muestra", () => {
    const c = cifrador();
    const sobre = c.cifrarPermiso(FILA, permiso());
    expect(JSON.stringify(sobre)).not.toContain("centinela");
    const abierto = c.abrirPermiso(FILA, sobre);
    expect([abierto.acceso.revelar(), abierto.renovacion.revelar()]).toEqual([
      "centinela-acceso",
      "centinela-renovacion",
    ]);
    expect(inspect(abierto) + JSON.stringify(abierto)).not.toContain("centinela");
    expect(c.version).toBe(1);
  });

  test("el verificador va y vuelve", () => {
    const c = cifrador();
    const sobre = c.cifrarVerificador(FILA, new Secreto("centinela-verificador"));
    expect(c.abrirVerificador(FILA, sobre).revelar()).toBe("centinela-verificador");
  });

  test("movido de fila, de cliente o de versión no abre", () => {
    const sobre = cifrador().cifrarPermiso(FILA, permiso());
    expect(() => cifrador().abrirPermiso(OTRA, sobre)).toThrow(ErrorCifrado);
    expect(() => abrirCifradorDePermiso(llaveDe(CLIENTE_B)).abrirPermiso(FILA, sobre)).toThrow(ErrorCifrado);
    // La misma llave envuelta presentada como de otro cliente tampoco abre.
    expect(() => abrirCifradorDePermiso({ ...LLAVE_A, clienteId: CLIENTE_B })).toThrow(ErrorCifrado);
    expect(() => abrirCifradorDePermiso({ ...LLAVE_A, version: 2 })).toThrow(ErrorCifrado);
  });

  test("un sobre de verificador no pasa por permiso, ni al revés", () => {
    const c = cifrador();
    expect(() => c.abrirPermiso(FILA, c.cifrarVerificador(FILA, new Secreto("v")))).toThrow(ErrorCifrado);
    expect(() => c.abrirVerificador(FILA, c.cifrarPermiso(FILA, permiso()))).toThrow(ErrorCifrado);
  });

  test("con la llave destruida no hay cifrador", () => {
    expect(() => abrirCifradorDePermiso({ ...LLAVE_A, sobre: null })).toThrow(ErrorCifrado);
  });

  test.each(["centinela-no-es-json", '{"a":"centinela"}', '{"a":1,"r":"centinela"}', "null"])(
    "un contenido mal formado (%s) da un error propio que no lo repite",
    (contenido) => {
      const llave = abrirLlaveCliente(CLIENTE_A, 1, LLAVE_A.sobre, llavero);
      const lugar = { clienteId: CLIENTE_A, version: 1, tabla: "x_autorizacion", campo: "permiso_sobre", filaId: FILA };
      const sobre = cifrarDato(contenido, lugar, llave);
      const error = errorDe(() => cifrador().abrirPermiso(FILA, sobre));
      expect(error).toBeInstanceOf(ErrorCifrado);
      expect(inspect(error, { depth: 5 })).not.toContain("centinela");
      expect(error.cause).toBeUndefined();
    },
  );
});
