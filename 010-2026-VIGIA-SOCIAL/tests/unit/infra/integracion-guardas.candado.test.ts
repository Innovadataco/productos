/**
 * Candado del script de integración: borra y recrea su base, así que se niega ANTES de conectar si la URL no es
 * local o la base no es una base de pruebas de 010. Se prueba el script real en otro proceso.
 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

const MS_POR_SEGUNDO = 1e3;
const SEGUNDOS_POR_CASO = 15;
const SCRIPT = fileURLToPath(new URL("../../../scripts/integracion.mjs", import.meta.url));
// Puerto 1: aunque un candado faltara, no hay ningún servidor al que hacerle daño.
const url = (host: string, base: string, resto = ""): string => `postgresql://u:clave-inventada@${host}:1/${base}${resto}`;

function correr(destino: string): { codigo: number | null; salida: string } {
  const r = spawnSync(process.execPath, [SCRIPT], {
    encoding: "utf8",
    env: { PATH: process.env.PATH ?? "", NODE_ENV: "test", DATABASE_URL_TEST: destino },
    timeout: SEGUNDOS_POR_CASO * MS_POR_SEGUNDO,
  });
  return { codigo: r.status, salida: `${r.stdout}${r.stderr}` };
}

describe("candados de scripts/integracion.mjs", () => {
  test.each([
    ["el host no es local", url("base.example", "vigia_test"), /debe ser local/],
    ["la base no termina en _test", url("127.0.0.1", "vigia_dev"), /_test/],
    ["la base de pruebas es de otro producto", url("127.0.0.1", "otro_test"), /debe ser de 010/],
    ["el nombre trae comillas", url("localhost", "vigia%22x_test"), /_test/],
    ["un parámetro cambia el host", url("127.0.0.1", "vigia_test", "?host=base.example"), /parámetro/],
    ["la URL no se puede leer", "no-es-una-url", /no es una URL/],
  ])("se niega si %s", (_caso, destino, motivo) => {
    const { codigo, salida } = correr(destino);
    expect(salida).toMatch(motivo);
    expect(salida).not.toContain("clave-inventada");
    expect(codigo).toBe(1);
  });

  // Sus guardas (host local y base _test) le permiten poner la señal que preparar-base exige: el CI no la define.
  test("sin VIGIA_ENTORNO ni claves pone la señal él mismo y llega a conectar", () => {
    const { salida } = correr(url("127.0.0.1", "vigia_test"));
    expect(salida).toMatch(/se usa la omisión de desarrollo/);
    expect(salida).not.toMatch(/No se toca la base/);
  });

  test("con la señal puesta no se salta el candado de host local", () => {
    const { salida } = correr(url("base.example", "vigia_test"));
    expect(salida).toMatch(/debe ser local/);
    expect(salida).not.toMatch(/omisión de desarrollo/);
  });
});
