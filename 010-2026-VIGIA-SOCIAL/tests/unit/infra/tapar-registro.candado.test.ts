/**
 * Candado del filtro del registro público del CI: tapa enlaces de registro, cookies de sesión, claves de base y
 * códigos largos. Todos los valores son inventados.
 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { tapar } from "../../../scripts/ci/tapar-registro.mjs";

const SCRIPT = fileURLToPath(new URL("../../../scripts/ci/tapar-registro.mjs", import.meta.url));
const LARGO = 43;
const CODIGO = "inventado_".repeat(5).slice(0, LARGO);
const COLOR = "\u001b[31m";
const FIN = "\u001b[39m";

describe("tapar", () => {
  test.each([
    ["un enlace de registro", "ir a http://localhost:5012/primera-vez#corto-inventado y", "ir a http://localhost:5012/primera-vez#[tapado] y"],
    ["un enlace entre comillas", 'goto "/primera-vez#abc123"', 'goto "/primera-vez#[tapado]"'],
    ["una cookie", "Set-Cookie: __Host-vigia_sesion=valor-inventado; Path=/", "Set-Cookie: __Host-vigia_sesion=[tapado]; Path=/"],
    [
      "dos cookies",
      "__Host-vigia_sesion=aaa; __Host-vigia_reto=bbb",
      "__Host-vigia_sesion=[tapado]; __Host-vigia_reto=[tapado]",
    ],
    [
      "la clave de una URL de base",
      "postgresql://vigia_ci:inventada@127.0.0.1:5440/vigia_entrada_test",
      "postgresql://vigia_ci:[tapado]@127.0.0.1:5440/vigia_entrada_test",
    ],
    ["una clave con arroba", "postgres://u:in@ven@localhost:1/x", "postgres://u:[tapado]@localhost:1/x"],
    ["un código suelto de 43", `reto: '${CODIGO}',`, "reto: '[tapado]',"],
    ["un código más largo", `x ${CODIGO}${CODIGO} y`, "x [tapado] y"],
    ["un código partido por colores", `${CODIGO.slice(0, 20)}${COLOR}${CODIGO.slice(20)}${FIN}`, "[tapado]"],
    ["un enlace partido por colores", `/primera-vez#${COLOR}abc${FIN}`, "/primera-vez#[tapado]"],
  ])("tapa %s", (_caso, entrada, salida) => {
    expect(tapar(entrada)).toBe(salida);
  });

  test.each([
    ["una línea normal", "  ok 1 [conectada] › recorrido.spec.ts:12:1 › registrar (1.2s)"],
    ["una corrida de 42", "a".repeat(LARGO - 1)],
    ["una raya de guiones", "-".repeat(LARGO * 2)],
    ["una raya de guiones bajos", "_".repeat(LARGO)],
    ["una URL de base sin clave", "postgresql://vigia_ci@127.0.0.1:5440/x"],
    ["el nombre de una cookie", "expect(cookie).toBe('__Host-vigia_sesion')"],
    ["una línea vacía", ""],
  ])("deja igual %s", (_caso, linea) => {
    expect(tapar(linea)).toBe(linea);
  });

  test("quita los colores", () => {
    expect(tapar(`${COLOR}falló${FIN}`)).toBe("falló");
  });
});

describe("como proceso", () => {
  const correr = (input: string) =>
    spawnSync(process.execPath, [SCRIPT], { input, encoding: "utf8", timeout: 15_000, env: { PATH: "", NODE_ENV: "test" } });

  test("filtra línea por línea, también la última sin salto final", () => {
    const r = correr(`uno ${CODIGO}\ndos\n__Host-vigia_sesion=valor-inventado`);
    expect(r.status).toBe(0);
    expect(r.stdout).toBe("uno [tapado]\ndos\n__Host-vigia_sesion=[tapado]\n");
  });

  test("sin entrada no escribe nada", () => {
    const r = correr("");
    expect(r.status).toBe(0);
    expect(r.stdout).toBe("");
  });

  test("con mucha entrada no pierde líneas", () => {
    const lineas = 20_000;
    const r = correr(`${CODIGO}\n`.repeat(lineas));
    expect(r.stdout).toBe("[tapado]\n".repeat(lineas));
  });
});
