/** El sobre del reto (§3.1): firmado, con propósito, vencimiento y RP ID; solo lo abre quien lo selló. */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import * as modulo from "@/acceso/sobre-reto";
import { abrirReto, sellarReto, VIDA_DEL_RETO_MS } from "@/acceso/sobre-reto";

vi.mock("node:crypto", async (original) => {
  const real = await original<typeof import("node:crypto")>();
  return { ...real, timingSafeEqual: vi.fn(real.timingSafeEqual) };
});

const AHORA = Date.parse("2030-01-01T00:00:00.000Z");
const enlace = Buffer.alloc(32, 1);
const identificador = Buffer.alloc(32, 2);

function configurar(rpId: string | undefined, origen: string | undefined) {
  vi.stubEnv("VIGIA_RP_ID", rpId);
  vi.stubEnv("VIGIA_ORIGEN", origen);
}

beforeEach(() => configurar("vigia.example", "https://vigia.example"));
afterEach(() => void vi.unstubAllEnvs());

const deEntrada = () => sellarReto({ proposito: "entrada" }, AHORA);
const deRegistro = () => sellarReto({ proposito: "registro", enlace, identificador }, AHORA);
const partes = (sobre: string) => sobre.split(".") as [string, string];
const datosDe = (sobre: string) => JSON.parse(Buffer.from(partes(sobre)[0], "base64url").toString("utf8"));
const codificar = (datos: unknown) => Buffer.from(JSON.stringify(datos)).toString("base64url");

/** Cambia los bits sin uso del último carácter: otro texto que decodifica a los mismos bytes. */
function otraForma(texto: string): string {
  const letras = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const otro = texto.slice(0, -1) + letras[letras.indexOf(texto.slice(-1)) ^ 1];
  expect(Buffer.from(otro, "base64url")).toEqual(Buffer.from(texto, "base64url"));
  return otro;
}

describe("sellar y abrir", () => {
  test("de entrada: reto de 32 bytes, 5 minutos y el RP ID activo", () => {
    const { sobre, reto, venceEn } = deEntrada();

    expect(VIDA_DEL_RETO_MS).toBe(5 * 60 * 1000);
    expect(reto).toHaveLength(32);
    expect(venceEn).toEqual(new Date(AHORA + VIDA_DEL_RETO_MS));
    expect(sobre).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/);
    expect(abrirReto(sobre, "entrada", AHORA)).toEqual({ proposito: "entrada", reto, venceEn, rpId: "vigia.example" });
  });

  test("de registro: además la huella del enlace y el identificador", () => {
    const { sobre, reto, venceEn } = deRegistro();

    expect(abrirReto(sobre, "registro", AHORA)).toEqual({
      proposito: "registro",
      reto,
      venceEn,
      rpId: "vigia.example",
      enlace,
      identificador,
    });
  });

  test("el reto no se repite", () => {
    expect(deEntrada().reto).not.toEqual(deEntrada().reto);
  });

  test("con el RP ID y el identificador más largos cabe y se abre", () => {
    const rpId = [63, 63, 63, 61].map((n) => "a".repeat(n)).join(".");
    configurar(rpId, `https://${rpId}`);
    expect(abrirReto(deRegistro().sobre, "registro", AHORA)).toMatchObject({ rpId });
  });
});

describe("lo que no abre", () => {
  test("uno de registro para entrar, y al revés", () => {
    expect(abrirReto(deRegistro().sobre, "entrada", AHORA)).toBeNull();
    expect(abrirReto(deEntrada().sobre, "registro", AHORA)).toBeNull();
  });

  test("vence a los 5 minutos justos", () => {
    const { sobre } = deEntrada();
    expect(abrirReto(sobre, "entrada", AHORA + VIDA_DEL_RETO_MS - 1)).not.toBeNull();
    expect(abrirReto(sobre, "entrada", AHORA + VIDA_DEL_RETO_MS)).toBeNull();
    expect(abrirReto(sobre, "entrada", AHORA + VIDA_DEL_RETO_MS + 1)).toBeNull();
  });

  test.each([
    ["cambió el RP ID", "app.vigia.example", "https://app.vigia.example"],
    ["no hay configuración", undefined, undefined],
    ["la configuración no sirve", "otro.example", "https://vigia.example"],
  ])("si %s", (_caso, rpId, origen) => {
    const { sobre } = deEntrada();
    configurar(rpId, origen);
    expect(abrirReto(sobre, "entrada", AHORA)).toBeNull();
  });

  test("datos cambiados con la firma de antes", () => {
    const { sobre } = deEntrada();
    const [, firma] = partes(sobre);
    const alargado = codificar({ ...datosDe(sobre), v: AHORA + 10 * VIDA_DEL_RETO_MS });
    expect(abrirReto(`${alargado}.${firma}`, "entrada", AHORA)).toBeNull();
  });

  test("firmado con otra llave", () => {
    const [cuerpo] = partes(deEntrada().sobre);
    const firma = createHmac("sha256", randomBytes(32)).update(cuerpo).digest("base64url");
    expect(abrirReto(`${cuerpo}.${firma}`, "entrada", AHORA)).toBeNull();
  });

  test("la firma escrita de una forma que no es la canónica", () => {
    const [cuerpo, firma] = partes(deEntrada().sobre);
    expect(abrirReto(`${cuerpo}.${otraForma(firma)}`, "entrada", AHORA)).toBeNull();
  });

  test.each([
    ["null", () => null],
    ["vacío", () => ""],
    ["sin firma", (s: string) => partes(s)[0]],
    ["con firma vacía", (s: string) => `${partes(s)[0]}.`],
    ["con firma corta", (s: string) => s.slice(0, -1)],
    ["con firma larga", (s: string) => `${s}A`],
    ["con relleno", (s: string) => `${s}=`],
    ["con una parte de más", (s: string) => `${s}.x`],
    ["enorme", (s: string) => `${"A".repeat(100_000)}.${partes(s)[1]}`],
    ["que no es texto", () => 7 as unknown as string],
  ])("un sobre %s", (_caso, hacer) => {
    expect(abrirReto(hacer(deEntrada().sobre), "entrada", AHORA)).toBeNull();
  });

  test("la firma se compara en tiempo constante", () => {
    const { sobre } = deEntrada();
    vi.mocked(timingSafeEqual).mockClear();
    abrirReto(sobre, "entrada", AHORA);
    expect(timingSafeEqual).toHaveBeenCalledTimes(1);
  });

  test("sellar sin configuración lanza", () => {
    configurar(undefined, undefined);
    expect(deEntrada).toThrow(/configuración/);
  });
});

describe("la llave del sobre", () => {
  const enGlobal = () => (globalThis as Record<symbol, unknown>)[Symbol.for("vigia.acceso.llave-del-reto")];

  test("la comparten dos cargas del módulo", async () => {
    const { sobre } = deEntrada();
    vi.resetModules();
    const otra = await import("@/acceso/sobre-reto");

    expect(otra.abrirReto).not.toBe(abrirReto);
    expect(otra.abrirReto(sobre, "entrada", AHORA)).not.toBeNull();
  });

  test("en el global hay quien firma, no los bytes", () => {
    deEntrada();
    expect(typeof enGlobal()).toBe("function");
    expect(Object.keys(enGlobal() as object)).toEqual([]);
    expect(inspect(enGlobal(), { depth: 5, showHidden: true })).not.toMatch(/Buffer|Uint8Array|KeyObject/);
    expect(JSON.stringify({ llave: enGlobal() })).toBe("{}");
  });

  test("no se puede cambiar, borrar ni listar", () => {
    deEntrada();
    const simbolo = Symbol.for("vigia.acceso.llave-del-reto");
    expect(Object.getOwnPropertyDescriptor(globalThis, simbolo)).toMatchObject({
      writable: false,
      configurable: false,
      enumerable: false,
    });
  });

  test("el módulo no exporta nada que la entregue", () => {
    expect(Object.keys(modulo).sort()).toEqual(["VIDA_DEL_RETO_MS", "abrirReto", "sellarReto"]);
  });
});
