import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, test } from "vitest";
import { ErrorCifrado } from "@/cifrado/errores";
import { abrirLlaveCliente, descifrarDato, generarLlaveCliente } from "@/cifrado/llave-cliente";
import type { Llavero } from "@/cifrado/llavero";
import { abrirCifradorDeCliente } from "@/lectura/cifrar-publicacion";
import { huellaDe } from "@/lectura/huella";

const llavero: Llavero = { activa: "v1", claves: new Map([["v1", randomBytes(32)]]) };
const CLIENTE = "11111111-1111-4111-8111-111111111111";
const OTRO = "22222222-2222-4222-8222-222222222222";
const FILA = "33333333-3333-4333-8333-333333333333";
const OTRA_FILA = "44444444-4444-4444-8444-444444444444";
const SENUELO = "texto señuelo inventado";

function cifradorDe(clienteId: string) {
  const { sobre } = generarLlaveCliente(clienteId, 1, llavero);
  return { sobre, cifrador: abrirCifradorDeCliente({ clienteId, version: 1, sobre, llavero }) };
}

describe("cifrado de la publicación", () => {
  let llaveEnvuelta: unknown;
  let cifrador: ReturnType<typeof abrirCifradorDeCliente>;
  beforeEach(() => ({ sobre: llaveEnvuelta, cifrador } = cifradorDe(CLIENTE)));

  test("va y vuelve, sin el texto a la vista", () => {
    const sobre = cifrador.cifrarTexto(FILA, SENUELO);
    expect(JSON.stringify(sobre)).not.toContain("inventado");
    expect(cifrador.descifrarTexto(FILA, sobre)).toBe(SENUELO);
    expect(sobre.kid).toBe("v1");
  });

  test("un sobre movido a otra publicación no abre", () => {
    const sobre = cifrador.cifrarTexto(FILA, SENUELO);
    expect(() => cifrador.descifrarTexto(OTRA_FILA, sobre)).toThrow(ErrorCifrado);
  });

  test("ni con la llave de otro cliente", () => {
    const sobre = cifrador.cifrarTexto(FILA, SENUELO);
    expect(() => cifradorDe(OTRO).cifrador.descifrarTexto(FILA, sobre)).toThrow(ErrorCifrado);
  });

  // Con la llave correcta en la mano: solo el lugar correcto abre.
  test("el cliente, la tabla, el campo y la fila van atados al texto cifrado", () => {
    const sobre = cifrador.cifrarTexto(FILA, SENUELO);
    const llave = abrirLlaveCliente(CLIENTE, 1, llaveEnvuelta, llavero);
    const lugar = { clienteId: CLIENTE, version: 1, tabla: "publicacion", campo: "texto_sobre", filaId: FILA };
    expect(descifrarDato(sobre, lugar, llave)).toBe(SENUELO);
    for (const cambio of [{ clienteId: OTRO }, { tabla: "otra" }, { campo: "otro" }, { filaId: OTRA_FILA }]) {
      expect(() => descifrarDato(sobre, { ...lugar, ...cambio }, llave)).toThrow(ErrorCifrado);
    }
  });

  test("la huella sale de la llave del cliente", () => {
    const llave = abrirLlaveCliente(CLIENTE, 1, llaveEnvuelta, llavero);
    expect(cifrador.huella("100")).toEqual(huellaDe("100", llave));
    expect(cifradorDe(OTRO).cifrador.huella("100")).not.toEqual(cifrador.huella("100"));
  });

  test("con la llave destruida no hay cifrador", () => {
    expect(() => abrirCifradorDeCliente({ clienteId: CLIENTE, version: 1, sobre: null, llavero })).toThrow(/destruida/);
  });

  test("no expone la llave", () => {
    expect(Object.keys(cifrador).sort()).toEqual(["cifrarTexto", "clienteId", "descifrarTexto", "huella", "version"]);
    expect(Object.isFrozen(cifrador)).toBe(true);
  });
});
