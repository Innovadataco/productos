/** La comprobación de la clave maestra: un texto fijo sellado que solo abre la misma clave, en su versión. */
import { randomBytes } from "node:crypto";
import { describe, expect, test } from "vitest";
import { abreComprobacion, sellarComprobacion } from "@/cifrado/comprobacion";
import { ErrorClaveMaestraAusente } from "@/cifrado/errores";
import { generarLlaveCliente } from "@/cifrado/llave-cliente";
import type { Llavero } from "@/cifrado/llavero";
import { cifrar, descifrar } from "@/cifrado/sobre";

const CLAVE = randomBytes(32);
const llaveroDe = (clave: Buffer, version = "v1"): Llavero => ({ activa: version, claves: new Map([[version, clave]]) });
const LLAVERO = llaveroDe(CLAVE);

describe("comprobación de la clave maestra", () => {
  test("la misma clave la abre; otra con la misma versión, no", () => {
    const sobre = sellarComprobacion("v1", LLAVERO);
    expect(sobre.kid).toBe("v1");
    expect(abreComprobacion("v1", sobre, LLAVERO)).toBe(true);
    expect(abreComprobacion("v1", sobre, llaveroDe(randomBytes(32)))).toBe(false);
  });

  test("el AAD es el suyo, con la versión", () => {
    const abierto = descifrar(sellarComprobacion("v1", LLAVERO), "vs010|clave_maestra|v1", CLAVE);
    expect(abierto.length).toBeGreaterThan(0);
  });

  test("va atada a su versión y a su uso", () => {
    const dos = { activa: "v1", claves: new Map([["v1", CLAVE], ["v2", CLAVE]]) };
    const sobre = sellarComprobacion("v1", dos);
    expect(abreComprobacion("v2", sobre, dos)).toBe(false);
    expect(abreComprobacion("v2", { ...sobre, kid: "v2" }, dos)).toBe(false);
    expect(() => descifrar(sobre, "vs010|llave_cliente|clave_maestra|v1", CLAVE)).toThrow(/autenticar/);
    const cliente = "00000000-0000-4000-8000-000000000001";
    expect(abreComprobacion("v1", generarLlaveCliente(cliente, 1, LLAVERO).sobre, LLAVERO)).toBe(false);
  });

  test("otro texto sellado con la misma clave y el mismo AAD no vale", () => {
    const otro = cifrar(Buffer.from("otra cosa"), "vs010|clave_maestra|v1", CLAVE, "v1");
    expect(abreComprobacion("v1", otro, LLAVERO)).toBe(false);
  });

  test.each([null, {}, "texto", 7])("lo que no es un sobre (%j) no abre", (sobre) => {
    expect(abreComprobacion("v1", sobre, LLAVERO)).toBe(false);
  });

  test("una versión que no está cargada no es «no abre»", () => {
    const sobre = sellarComprobacion("v1", LLAVERO);
    expect(() => abreComprobacion("v3", sobre, LLAVERO)).toThrow(ErrorClaveMaestraAusente);
    expect(() => sellarComprobacion("v3", LLAVERO)).toThrow(ErrorClaveMaestraAusente);
  });
});
