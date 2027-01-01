/** El número de avisos: forma, cifrado y que ningún error lo repita. */
import { randomBytes } from "node:crypto";
import { describe, expect, test } from "vitest";
import { abrirNumero, cifrarNumero, normalizarNumero, REGLA_COLOMBIA, terminaEn } from "@/avisos/numero";
import { nacionalDePrueba, numeroDePrueba, REGLA_DE_PRUEBA } from "../../apoyo/numeros";

const N = nacionalDePrueba(12);
const CANONICO = numeroDePrueba(12);
const LLAVE = randomBytes(32);
const LUGAR = { clienteId: "00000000-0000-4000-8000-000000000001", usuarioId: "00000000-0000-4000-8000-000000000002", version: 1 };

describe("normalizarNumero", () => {
  test.each([
    ["nacional", N],
    ["con prefijo", CANONICO],
    ["con espacios, guiones y paréntesis", ` (${N.slice(0, 3)}) ${N.slice(3, 6)}-${N.slice(6)} `],
    ["con prefijo separado", `+999 ${N}`],
  ])("%s queda en la forma única", (_caso, texto) => {
    expect(normalizarNumero(texto, REGLA_DE_PRUEBA)).toBe(CANONICO);
  });

  test.each([
    ["vacío", ""],
    ["corto", N.slice(1)],
    ["largo", `${N}1`],
    ["con letras", `${N.slice(1)}a`],
    ["de otro país", `+998${N}`],
    ["con dos signos", `+${CANONICO}`],
    ["con dígitos de otro alfabeto", `${N.slice(1)}١`],
    ["con un salto en medio", `${N.slice(0, 5)}\n${N.slice(5)}`],
    ["sin texto", undefined as unknown as string],
  ])("rechaza el %s", (_caso, texto) => {
    expect(() => normalizarNumero(texto, REGLA_DE_PRUEBA)).toThrow("El número no es un celular válido.");
  });

  test("sin otra regla, solo admite celulares de Colombia", () => {
    expect(REGLA_COLOMBIA.prefijo).toBe("+57");
    expect(REGLA_COLOMBIA.nacional.source).toBe("^3[0-9]{9}$");
    expect(() => normalizarNumero(CANONICO)).toThrow("no es un celular válido");
    expect(() => normalizarNumero(N)).toThrow("no es un celular válido");
  });

  test("el error no repite lo escrito", () => {
    const escrito = `${N}9999`;
    try {
      normalizarNumero(escrito, REGLA_DE_PRUEBA);
      expect.unreachable();
    } catch (error) {
      expect(String((error as Error).stack)).not.toContain(N);
    }
  });
});

describe("el sobre del número", () => {
  test("va y vuelve, y no lleva el número en claro", () => {
    const sobre = cifrarNumero(CANONICO, LUGAR, LLAVE);
    expect(JSON.stringify(sobre)).not.toContain(N);
    expect(abrirNumero(sobre, LUGAR, LLAVE)).toBe(CANONICO);
  });

  test.each([
    ["otra persona", { ...LUGAR, usuarioId: "00000000-0000-4000-8000-000000000003" }],
    ["otro cliente", { ...LUGAR, clienteId: "00000000-0000-4000-8000-000000000003" }],
    ["otra versión de llave", { ...LUGAR, version: 2 }],
  ])("no abre para %s", (_caso, lugar) => {
    expect(() => abrirNumero(cifrarNumero(CANONICO, LUGAR, LLAVE), lugar, LLAVE)).toThrow("no se pudo autenticar");
  });

  test("lo visible son los dos últimos dígitos", () => {
    expect(terminaEn(CANONICO)).toBe("12");
  });
});
