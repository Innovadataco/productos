/**
 * Candado de la preparación de la base (roles, dueño, migraciones y privilegios): se niega ANTES de conectar si el
 * destino no es seguro, fuera de local exige las tres claves y nunca las muestra. Se prueba el script real en otro
 * proceso, contra el puerto 1: no hay ningún servidor al que hacerle daño.
 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

const MS_POR_SEGUNDO = 1e3;
const SEGUNDOS_POR_CASO = 30;
const PLAZO = { timeout: SEGUNDOS_POR_CASO * MS_POR_SEGUNDO };
const SCRIPT = fileURLToPath(new URL("../../../scripts/preparar-base.mjs", import.meta.url));
const CLAVE_DE_ARRANQUE = "arranque-inventada";
const VARIABLES = ["VIGIA_CLAVE_MIGRADOR", "VIGIA_CLAVE_APP", "VIGIA_CLAVE_AGENTE"];
const TRES_CLAVES: Record<string, string> = {
  VIGIA_CLAVE_MIGRADOR: "secreta-del-migrador",
  VIGIA_CLAVE_APP: "secreta-de-la-app",
  VIGIA_CLAVE_AGENTE: "secreta-del-agente",
};
const INTENTA_CONECTAR = /No se pudo preparar la base/;
const NO_TOCA = /No se toca la base/;

const url = (host: string, base: string, resto = ""): string =>
  `postgresql://u:${CLAVE_DE_ARRANQUE}@${host}:1/${base}${resto}`;

function correr(destino: string, claves: Record<string, string> = {}): { codigo: number | null; salida: string } {
  const r = spawnSync(process.execPath, [SCRIPT], {
    encoding: "utf8",
    env: { PATH: process.env.PATH ?? "", NODE_ENV: "test", VIGIA_URL_PREPARAR: destino, ...claves },
    timeout: SEGUNDOS_POR_CASO * MS_POR_SEGUNDO,
  });
  return { codigo: r.status, salida: `${r.stdout}${r.stderr}` };
}

function sinClaves(salida: string, claves: Record<string, string> = {}): void {
  for (const clave of [CLAVE_DE_ARRANQUE, ...Object.values(claves)]) if (clave) expect(salida).not.toContain(clave);
  expect(salida).not.toMatch(/desarrollo-vs010/);
}

describe("candados de scripts/preparar-base.mjs", () => {
  test.each([
    ["la base de desarrollo termina en _test", url("127.0.0.1", "vigia_test"), /_test/],
    ["la base es de otro producto", url("127.0.0.1", "otro_dev"), /debe ser de 010/],
    ["el nombre trae comillas", url("localhost", "vigia%22x"), /debe ser de 010/],
    ["un parámetro cambia el host", url("127.0.0.1", "vigia_dev", "?host=base.example"), /parámetro/],
    ["la URL no se puede leer", "no-es-una-url", /no es una URL/],
  ])("se niega si %s", PLAZO, (_caso, destino, motivo) => {
    const { codigo, salida } = correr(destino, TRES_CLAVES);
    expect(salida).toMatch(motivo);
    expect(salida).toMatch(NO_TOCA);
    sinClaves(salida, TRES_CLAVES);
    expect(codigo).toBe(1);
  });

  test.each(VARIABLES)("fuera de local se niega si falta %s, sin conectarse", PLAZO, (falta) => {
    const claves = { ...TRES_CLAVES, [falta]: "" };
    const { codigo, salida } = correr(url("base.example", "vigia"), claves);
    expect(salida).toContain(falta);
    expect(salida).toMatch(NO_TOCA);
    expect(salida).not.toMatch(INTENTA_CONECTAR);
    sinClaves(salida, claves);
    expect(codigo).toBe(1);
  });

  test.each([
    ["la clave de omisión de desarrollo, que es pública", "desarrollo-vs010-app"],
    ["una clave con caracteres fuera de ASCII imprimible", "clave-con-eñe"],
  ])("fuera de local se niega con %s", PLAZO, (_caso, clave) => {
    const { codigo, salida } = correr(url("base.example", "vigia"), { ...TRES_CLAVES, VIGIA_CLAVE_APP: clave });
    expect(salida).toContain("VIGIA_CLAVE_APP");
    expect(salida).toMatch(NO_TOCA);
    expect(salida).not.toContain(clave);
    expect(codigo).toBe(1);
  });

  test("con NODE_ENV=production no hay omisión, aunque el host sea local", PLAZO, () => {
    const { codigo, salida } = correr(url("127.0.0.1", "vigia"), { NODE_ENV: "production" });
    for (const variable of VARIABLES) expect(salida).toContain(variable);
    expect(salida).toMatch(NO_TOCA);
    expect(codigo).toBe(1);
  });

  test.each(["localhost", "127.0.0.1", "[::1]"])("en %s, sin claves, usa la omisión de desarrollo", PLAZO, (host) => {
    const { codigo, salida } = correr(url(host, "vigia_dev"));
    expect(salida).toMatch(/omisión de desarrollo/);
    for (const variable of VARIABLES) expect(salida).toContain(variable);
    expect(salida).toMatch(INTENTA_CONECTAR);
    sinClaves(salida);
    expect(codigo).toBe(1);
  });

  test("con las tres claves intenta preparar y tampoco las muestra al fallar", PLAZO, () => {
    const { codigo, salida } = correr(url("127.0.0.1", "vigia_dev"), TRES_CLAVES);
    expect(salida).toMatch(INTENTA_CONECTAR);
    expect(salida).not.toMatch(/omisión de desarrollo/);
    sinClaves(salida, TRES_CLAVES);
    expect(codigo).toBe(1);
  });
});
