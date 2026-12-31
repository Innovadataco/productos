import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";
import { huellaDeToken, nuevoToken, nuevoTokenConHuella } from "@/sesion/token";

const BYTES = 32;
const REPETICIONES = 500;
/** 32 bytes en cero: todo «A». El último carácter solo tiene 4 bits útiles; los otros 2 deben ser cero. */
const CANONICO = Buffer.alloc(BYTES).toString("base64url");
const sinUltimo = CANONICO.slice(0, -1);

describe("nuevoToken", () => {
  test("son 32 bytes en base64url canónica, sin relleno", () => {
    const token = nuevoToken();
    const bytes = Buffer.from(token, "base64url");
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(bytes).toHaveLength(BYTES);
    expect(bytes.toString("base64url")).toBe(token);
  });

  test("no se repite", () => {
    const tokens = Array.from({ length: 200 }, nuevoToken);
    expect(new Set(tokens).size).toBe(tokens.length);
  });
});

describe("nuevoTokenConHuella", () => {
  test("da un token nuevo con su huella, juntos y congelados", () => {
    const uno = nuevoTokenConHuella();
    expect(uno.huella).toEqual(huellaDeToken(uno.token));
    expect(uno.token).not.toBe(nuevoTokenConHuella().token);
    expect(Object.isFrozen(uno)).toBe(true);
  });
});

describe("huellaDeToken", () => {
  test("es el SHA-256 del texto del token, no de sus bytes", () => {
    const token = nuevoToken();
    expect(huellaDeToken(token)).toEqual(createHash("sha256").update(token, "utf8").digest());
    expect(huellaDeToken(token)).toHaveLength(BYTES);
  });

  test("reconoce el token canónico de referencia", () => {
    expect(huellaDeToken(CANONICO)).not.toBeNull();
  });

  test.each([
    ["vacío", ""],
    ["corto", sinUltimo],
    ["largo", `${CANONICO}A`],
    ["de 31 bytes", Buffer.alloc(BYTES - 1).toString("base64url")],
    ["de 33 bytes", Buffer.alloc(BYTES + 1).toString("base64url")],
    ["con relleno", `${CANONICO}=`],
    ["no canónico (bits sobrantes)", `${sinUltimo}B`],
    ["con el alfabeto estándar (+)", `+${CANONICO.slice(1)}`],
    ["con el alfabeto estándar (/)", `/${CANONICO.slice(1)}`],
    ["con un espacio", ` ${CANONICO.slice(1)}`],
    ["con un salto de línea al final", `${CANONICO}\n`],
    ["con un carácter fuera del alfabeto", `${sinUltimo}ñ`],
    ["enorme", CANONICO.repeat(REPETICIONES)],
  ])("da null con un texto %s", (_caso, texto) => {
    expect(huellaDeToken(texto)).toBeNull();
  });

  test.each([undefined, null, 43, {}, [CANONICO]])("da null con un valor que no es texto: %j", (valor) => {
    expect(huellaDeToken(valor as never)).toBeNull();
  });
});
