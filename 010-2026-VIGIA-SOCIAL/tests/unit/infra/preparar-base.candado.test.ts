/**
 * Candado de la preparación de la base (roles, dueño, migraciones y privilegios): se niega ANTES de conectar si el
 * destino no es seguro, sin la señal de desarrollo (o fuera de local) exige las cuatro claves y nunca las muestra. Se prueba el script real en otro
 * proceso, contra el puerto 1: no hay ningún servidor al que hacerle daño.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { avisoDeMembresia, motivoNoDesechable } from "../../../scripts/preparar-base.mjs";

const MS_POR_SEGUNDO = 1e3;
const SEGUNDOS_POR_CASO = 30;
const PLAZO = { timeout: SEGUNDOS_POR_CASO * MS_POR_SEGUNDO };
const SCRIPT = fileURLToPath(new URL("../../../scripts/preparar-base.mjs", import.meta.url));
const CLAVE_DE_ARRANQUE = "arranque-inventada";
const VARIABLES = ["VIGIA_CLAVE_MIGRADOR", "VIGIA_CLAVE_APP", "VIGIA_CLAVE_AGENTE", "VIGIA_CLAVE_INGRESO"];
const CUATRO_CLAVES: Record<string, string> = {
  VIGIA_CLAVE_MIGRADOR: "secreta-del-migrador",
  VIGIA_CLAVE_APP: "secreta-de-la-app",
  VIGIA_CLAVE_AGENTE: "secreta-del-agente",
  VIGIA_CLAVE_INGRESO: "secreta-del-ingreso",
};
const INTENTA_CONECTAR = /No se pudo preparar la base/;
const NO_TOCA = /No se toca la base/;
const DESARROLLO = { VIGIA_ENTORNO: "desarrollo" };

const url = (host: string, base: string, resto = ""): string =>
  `postgresql://u:${CLAVE_DE_ARRANQUE}@${host}:1/${base}${resto}`;

function correr(
  destino: string,
  claves: Record<string, string> = {},
  script = SCRIPT,
): { codigo: number | null; salida: string } {
  const r = spawnSync(process.execPath, [script], {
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
    const { codigo, salida } = correr(destino, CUATRO_CLAVES);
    expect(salida).toMatch(motivo);
    expect(salida).toMatch(NO_TOCA);
    sinClaves(salida, CUATRO_CLAVES);
    expect(codigo).toBe(1);
  });

  test.each(VARIABLES)("fuera de local se niega si falta %s, sin conectarse", PLAZO, (falta) => {
    const claves = { ...CUATRO_CLAVES, [falta]: "" };
    const { codigo, salida } = correr(url("base.example", "vigia"), claves);
    expect(salida).toContain(falta);
    expect(salida).toMatch(NO_TOCA);
    expect(salida).not.toMatch(INTENTA_CONECTAR);
    sinClaves(salida, claves);
    expect(codigo).toBe(1);
  });

  test("fuera de local se niega con la omisión pública del ingreso", PLAZO, () => {
    const claves = { ...CUATRO_CLAVES, VIGIA_CLAVE_INGRESO: "desarrollo-vs010-ingreso" };
    const { codigo, salida } = correr(url("base.example", "vigia"), claves);
    expect(salida).toMatch(/VIGIA_CLAVE_INGRESO es la omisión pública/);
    expect(salida).not.toMatch(INTENTA_CONECTAR);
    sinClaves(salida, claves);
    expect(codigo).toBe(1);
  });

  test.each([
    ["la clave de omisión de desarrollo, que es pública", "desarrollo-vs010-app"],
    ["una clave con caracteres fuera de ASCII imprimible", "clave-con-eñe"],
  ])("fuera de local se niega con %s", PLAZO, (_caso, clave) => {
    const { codigo, salida } = correr(url("base.example", "vigia"), { ...CUATRO_CLAVES, VIGIA_CLAVE_APP: clave });
    expect(salida).toContain("VIGIA_CLAVE_APP");
    expect(salida).toMatch(NO_TOCA);
    expect(salida).not.toContain(clave);
    expect(codigo).toBe(1);
  });

  test.each(["localhost", "127.0.0.1", "base.example"])(
    "en %s, sin la señal de desarrollo y sin claves, se niega sin conectarse",
    PLAZO,
    (host) => {
      const { codigo, salida } = correr(url(host, "vigia_dev"));
      for (const variable of VARIABLES) expect(salida).toContain(variable);
      expect(salida).toMatch(NO_TOCA);
      expect(salida).not.toMatch(INTENTA_CONECTAR);
      expect(salida).not.toMatch(/omisión de desarrollo:/);
      sinClaves(salida);
      expect(codigo).toBe(1);
    },
  );

  test.each(["produccion", "Desarrollo", "desarrollo ", "1"])(
    "solo vale la señal exacta: con VIGIA_ENTORNO=«%s» se niega",
    PLAZO,
    (entorno) => {
      const { salida } = correr(url("localhost", "vigia_dev"), { VIGIA_ENTORNO: entorno });
      expect(salida).toMatch(NO_TOCA);
      expect(salida).not.toMatch(INTENTA_CONECTAR);
    },
  );

  test("con la señal, fuera de local y sin claves, se niega sin conectarse", PLAZO, () => {
    const { codigo, salida } = correr(url("base.example", "vigia"), DESARROLLO);
    for (const variable of VARIABLES) expect(salida).toContain(variable);
    expect(salida).toMatch(NO_TOCA);
    expect(salida).not.toMatch(INTENTA_CONECTAR);
    expect(codigo).toBe(1);
  });

  test("sin la señal, en local, tampoco admite la omisión escrita a mano", PLAZO, () => {
    const claves = { ...CUATRO_CLAVES, VIGIA_CLAVE_APP: "desarrollo-vs010-app" };
    const { salida } = correr(url("localhost", "vigia_dev"), claves);
    expect(salida).toMatch(/omisión pública/);
    expect(salida).not.toMatch(INTENTA_CONECTAR);
  });

  test.each(["localhost", "127.0.0.1", "[::1]"])("en %s, con la señal y sin claves, usa la omisión", PLAZO, (host) => {
    const { codigo, salida } = correr(url(host, "vigia_dev"), DESARROLLO);
    expect(salida).toMatch(/omisión de desarrollo/);
    for (const variable of VARIABLES) expect(salida).toContain(variable);
    expect(salida).toMatch(INTENTA_CONECTAR);
    sinClaves(salida);
    expect(codigo).toBe(1);
  });

  // Decisión S1c: decide la señal explícita y no NODE_ENV, que puede faltar o venir heredado.
  test("NODE_ENV ya no decide: con la señal y en local usa la omisión aunque diga production", PLAZO, () => {
    const { salida } = correr(url("127.0.0.1", "vigia_dev"), { ...DESARROLLO, NODE_ENV: "production" });
    expect(salida).toMatch(/omisión de desarrollo/);
    expect(salida).toMatch(INTENTA_CONECTAR);
  });

  test("el script db:preparar pone la señal de desarrollo", () => {
    const paquete = fileURLToPath(new URL("../../../package.json", import.meta.url));
    const { scripts } = JSON.parse(readFileSync(paquete, "utf8")) as { scripts: Record<string, string> };
    expect(scripts["db:preparar"]).toBe("VIGIA_ENTORNO=desarrollo node scripts/preparar-base.mjs");
  });

  test("con las cuatro claves intenta preparar y tampoco las muestra al fallar", PLAZO, () => {
    const { codigo, salida } = correr(url("127.0.0.1", "vigia_dev"), CUATRO_CLAVES);
    expect(salida).toMatch(INTENTA_CONECTAR);
    expect(salida).not.toMatch(/omisión de desarrollo/);
    sinClaves(salida, CUATRO_CLAVES);
    expect(codigo).toBe(1);
  });
});

describe("enlace simbólico", () => {
  test("invocado por un enlace también se ejecuta (y aquí se niega), no sale en silencio", PLAZO, () => {
    const carpeta = mkdtempSync(join(tmpdir(), "vs010-enlace-"));
    try {
      const enlace = join(carpeta, "preparar.mjs");
      symlinkSync(SCRIPT, enlace);
      const { codigo, salida } = correr(url("base.example", "vigia"), {}, enlace);
      expect(salida).toMatch(NO_TOCA);
      expect(codigo).toBe(1);
    } finally {
      rmSync(carpeta, { recursive: true, force: true });
    }
  });
});

describe("servidor desechable para las claves de omisión", () => {
  const PROPIAS = ["postgres", "template0", "template1", "vigia_dev", "vigia_test"];

  test.each(["vigia_dev", "vigia_ci"])("con %s y solo bases propias, sirve", (usuario) => {
    expect(motivoNoDesechable(usuario, PROPIAS)).toBeNull();
  });

  test.each(["postgres", "vs010_migrador", "vigia_dev2", ""])("con el usuario de sesión «%s», no", (usuario) => {
    expect(motivoNoDesechable(usuario, PROPIAS)).toMatch(/usuario de arranque desechable/);
  });

  test.each(["otra", "postgres2", "mi_vigia"])("con la base «%s» en el servidor, no", (base) => {
    expect(motivoNoDesechable("vigia_dev", [...PROPIAS, base])).toMatch(/bases ajenas/);
  });

  test("si el servidor no responde nada, falla cerrado", () => {
    expect(motivoNoDesechable(undefined, [])).toMatch(/usuario de arranque desechable/);
  });
});

describe("URL de ejemplo", () => {
  test.each([
    ["vs010_app", "8"],
    ["vs010_agente", "8"],
  ])("la de %s limita sus conexiones a %s", (rol, limite) => {
    const texto = readFileSync(fileURLToPath(new URL("../../../.env.example", import.meta.url)), "utf8");
    const linea = new RegExp(`^# DATABASE_URL=(postgresql://${rol}:\\S+)$`, "m").exec(texto);
    expect(new URL(linea![1]!).searchParams.get("connection_limit")).toBe(limite);
  });
});

describe("el aviso de las membresías que se revocan", () => {
  test("entre roles de 010, los nombra", () => {
    expect(avisoDeMembresia({ rol: "vs010_app", miembro: "vs010_ingreso" })).toBe(
      "Se revoca la membresía: vs010_app de vs010_ingreso.",
    );
  });

  test("un rol ajeno no se nombra: puede decir de quién es el servidor", () => {
    expect(avisoDeMembresia({ rol: "vs010_app", miembro: "Operación Ficticia" })).toBe(
      "Se revoca la membresía: vs010_app de otro rol.",
    );
    expect(avisoDeMembresia({ rol: "vs010_parecido", miembro: "vs010_app" })).toBe(
      "Se revoca la membresía: otro rol de vs010_app.",
    );
  });
});
