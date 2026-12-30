/** El sobre AES-256-GCM y el llavero de la clave maestra. Las claves son inventadas o generadas al vuelo. */
import { createCipheriv, randomBytes } from "node:crypto";
import { describe, expect, test } from "vitest";
import { obtenerLlavero } from "@/cifrado/llavero";
import { cifrar, descifrar, esSobre } from "@/cifrado/sobre";

const clave = () => randomBytes(32);
const AAD = "vs010|dato|cliente-inventado|1";
const enClaro = Buffer.from("texto inventado", "utf8");

describe("sobre", () => {
  test("va y vuelve, con IV nuevo cada vez y sin el texto a la vista", () => {
    const k = clave();
    const uno = cifrar(enClaro, AAD, k, "v1");
    const otro = cifrar(enClaro, AAD, k, "v1");
    expect(descifrar(uno, AAD, k)).toEqual(enClaro);
    expect(uno.iv).not.toBe(otro.iv);
    expect(Object.keys(uno).sort()).toEqual(["ct", "iv", "kid", "tag", "v"]);
    expect(JSON.stringify(uno)).not.toContain("inventado");
  });

  // Vector armado aparte: fija el algoritmo, los largos y que el AAD es exactamente la cadena dada.
  test("abre un vector inventado hecho con AES-256-GCM", () => {
    const k = Buffer.alloc(32, 7);
    const iv = Buffer.alloc(12, 3);
    const cifrador = createCipheriv("aes-256-gcm", k, iv, { authTagLength: 16 });
    cifrador.setAAD(Buffer.from(AAD, "utf8"));
    const ct = Buffer.concat([cifrador.update(enClaro), cifrador.final()]);
    const vector = { v: 1, kid: "v1", iv: iv.toString("base64"), tag: cifrador.getAuthTag().toString("base64"), ct: ct.toString("base64") };
    expect(descifrar(vector, AAD, k)).toEqual(enClaro);
  });

  test.each([
    ["otra clave", (s: object, k: Buffer) => [s, AAD, clave(), k] as const],
    ["otro AAD", (s: object, k: Buffer) => [s, `${AAD}x`, k] as const],
    ["texto alterado", (s: object, k: Buffer) => [{ ...s, ct: Buffer.from("otra cosa").toString("base64") }, AAD, k] as const],
    ["etiqueta recortada", (s: object, k: Buffer) => [{ ...s, tag: Buffer.alloc(4).toString("base64") }, AAD, k] as const],
    ["versión de sobre ajena", (s: object, k: Buffer) => [{ ...s, v: 2 }, AAD, k] as const],
    ["una llave de más", (s: object, k: Buffer) => [{ ...s, extra: 1 }, AAD, k] as const],
    ["base64 floja", (s: object, k: Buffer) => [{ ...s, iv: "no es base64" }, AAD, k] as const],
    ["AAD vacío", (s: object, k: Buffer) => [s, "", k] as const],
  ])("no abre con %s", (_caso, alterar) => {
    const k = clave();
    const [sobre, aad, conClave] = alterar(cifrar(enClaro, AAD, k, "v1"), k);
    expect(() => descifrar(sobre, aad, conClave)).toThrow(/sobre|AAD|autenticar/i);
  });

  test("no cifra sin AAD, ni con un kid que no sea una versión, ni con una clave corta", () => {
    expect(() => cifrar(enClaro, "", clave(), "v1")).toThrow(/AAD/);
    expect(() => cifrar(enClaro, AAD, clave(), "maestra")).toThrow(/versión/);
    expect(() => cifrar(enClaro, AAD, randomBytes(16), "v1")).toThrow(/clave/i);
  });

  test.each([null, undefined, "", 1, [], {}])("%o no es un sobre", (valor) => {
    expect(esSobre(valor)).toBe(false);
    expect(() => descifrar(valor, AAD, clave())).toThrow(/sobre/i);
  });
});

describe("llavero de la clave maestra", () => {
  const b64 = () => clave().toString("base64");

  test("carga la activa y las anteriores; una variable vacía no cuenta", () => {
    const llavero = obtenerLlavero({
      VIGIA_CLAVE_MAESTRA_ACTIVA: "v2",
      VIGIA_CLAVE_MAESTRA_V1: b64(),
      VIGIA_CLAVE_MAESTRA_V2: b64(),
      VIGIA_CLAVE_MAESTRA_V3: "",
      VIGIA_CLAVE_MIGRADOR: "otra cosa que no es del llavero",
    });
    expect(llavero.activa).toBe("v2");
    expect([...llavero.claves.keys()]).toEqual(["v1", "v2"]);
  });

  test.each([
    ["sin la activa", {}, /VIGIA_CLAVE_MAESTRA_ACTIVA/],
    ["con la activa mal escrita", { VIGIA_CLAVE_MAESTRA_ACTIVA: "1" }, /VIGIA_CLAVE_MAESTRA_ACTIVA/],
    ["sin la clave de la activa", { VIGIA_CLAVE_MAESTRA_ACTIVA: "v1" }, /VIGIA_CLAVE_MAESTRA_V1/],
    ["con un nombre mal formado", { VIGIA_CLAVE_MAESTRA_ACTIVA: "v1", VIGIA_CLAVE_MAESTRA_V01: "x" }, /nombre/],
  ])("falla %s", (_caso, entorno, motivo) => {
    expect(() => obtenerLlavero(entorno)).toThrow(motivo);
  });

  test.each([
    ["no es base64", "clave en claro inventada"],
    ["es corta", randomBytes(16).toString("base64")],
    ["es larga", randomBytes(33).toString("base64")],
    ["trae bits sobrantes", `${"A".repeat(42)}B=`],
  ])("falla si una clave %s, sin repetir su valor", (_caso, valor) => {
    let mensaje = "";
    try {
      obtenerLlavero({ VIGIA_CLAVE_MAESTRA_ACTIVA: "v1", VIGIA_CLAVE_MAESTRA_V1: valor });
    } catch (error) {
      mensaje = (error as Error).message;
    }
    expect(mensaje).toMatch(/v1/);
    expect(mensaje).not.toContain(valor);
  });

  test("sin argumento lee el entorno del proceso", () => {
    expect(() => obtenerLlavero()).toThrow(/VIGIA_CLAVE_MAESTRA_ACTIVA/);
  });
});
