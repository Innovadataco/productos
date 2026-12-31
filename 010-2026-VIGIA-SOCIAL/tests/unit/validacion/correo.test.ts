import { describe, expect, test } from "vitest";
import { ErrorMostrable } from "@/errores";
import { FUENTE_FORMA_CORREO, normalizarCorreo } from "@/validacion/correo";
import { CORREOS_INVALIDOS, CORREOS_VALIDOS } from "../../apoyo/correos";

const errorDe = (texto: string): unknown => {
  try {
    normalizarCorreo(texto);
  } catch (error) {
    return error;
  }
  throw new Error("no lanzó");
};

describe("normalizarCorreo", () => {
  test.each(CORREOS_VALIDOS)("admite un correo $caso", ({ texto, ts }) => {
    expect(normalizarCorreo(texto)).toBe(ts);
  });

  test.each(CORREOS_INVALIDOS)("rechaza un correo $caso", ({ texto, ts }) => {
    expect(ts).toBeNull();
    expect(() => normalizarCorreo(texto)).toThrow(ErrorMostrable);
  });

  test("el error no repite el correo", () => {
    const error = errorDe("Valor-Que-No-Debe-Salir@@ejemplo.example") as Error;
    expect(error.message).toMatch(/correo/);
    expect(error.message.toLowerCase()).not.toContain("valor-que-no-debe-salir");
  });

  test("exporta la fuente de la expresión que usará el CHECK", () => {
    expect(FUENTE_FORMA_CORREO).toBe("^[!-?A-~]+@[!-?A-~]+$");
  });

  test("admite exactamente el ASCII imprimible sin espacio ni arroba, carácter por carácter", () => {
    const forma = new RegExp(FUENTE_FORMA_CORREO);
    for (let codigo = 0; codigo <= 0xff; codigo += 1) {
      const caracter = String.fromCharCode(codigo);
      const esperado = codigo > 0x20 && codigo < 0x7f && caracter !== "@";
      expect(forma.test(`${caracter}@b`), `código ${codigo}`).toBe(esperado);
    }
  });
});
