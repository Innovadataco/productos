// INV-SPEC-18 · F3c (ROJO) · el guardián del esquema (scripts/verificar-esquema.sql) MUERDE sobre las dos tablas de los esperados, contra la base de PRUEBAS (revisión de base de datos M-3).
// Cada caso rompe algo DENTRO de una transacción, corre el guardián en esa misma transacción y la deshace siempre (apoyo/guardian.ts). Contrato que fija:
//   - toda columna NOT NULL de movimiento_esperado y de parametro_esperados_version (menos la `id`, que la llave primaria ya cubre) está en la lista `no_nulas`: quitarle el NOT NULL
//     hace abortar el guardián y su mensaje nombra la tabla y la columna (los CHECK de estado, provisional y monedaDecreto tratan NULL como válido: sin NOT NULL dejan de defender);
//   - la siembra v1 (id `parametro-esperados-v1`, version 1, sin autor): borrarla, cambiarle la versión o ponerle autor hace abortar el guardián (el mensaje nombra la tabla);
//   - lo nuevo de la F3c está en el guardián: el índice único parcial de la clave natural, los cinco CHECK nuevos de movimiento_esperado, el del autor del parámetro y el disparador de
//     la secuencia de la versión: quitar cualquiera aborta y el mensaje trae su nombre.
// F3c · N-4 (revisión de base de datos del delta e006a27ff): el guardián vigila los VALORES de la v1 sembrada, no solo que exista: toleranciaPct = 2.00, toleranciaPesos = 2000 y retencionPorDefectoPct IS NULL
//   (una retención por defecto con número haría que el módulo la aplicara sin que nadie la decidiera). F3c · N1: también el disparador `movimiento_esperado_clave_natural` y la función `inv_esperados_clave_natural`.
// NO se cubren (deuda heredada de todo el guardián): defaults, CHECK de más, columnas extra y RLS. Solo bases *_test; el rol que corre debe ser superusuario (como en guardian-esquema.test.ts).
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearGuardianTras } from "./apoyo/guardian";

const db = new PrismaClient();
const guardianTras = crearGuardianTras(db);

const T_MOV = "movimiento_esperado";
const T_PAR = "parametro_esperados_version";
const SIEMBRA = "parametro-esperados-v1";
/** Sin disparadores ni llaves en esta transacción (superusuario): el caso toca la fila v1 aunque algo la referencie. Se vuelve a «origin» antes de correr el guardián. */
const SIN_TRIGGERS = ["SET LOCAL session_replication_role = 'replica'"];
const CON_TRIGGERS = ["SET LOCAL session_replication_role = 'origin'"];

beforeAll(async () => {
  const nombreBase = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!nombreBase.endsWith("_test")) throw new Error(`Se negó a correr sobre «${nombreBase}»: solo bases *_test`);
});
afterAll(async () => {
  await db.$disconnect();
});

/** Las columnas NOT NULL de una tabla, salvo `id` (su NOT NULL no se puede quitar: es la llave primaria, y la cubre el guardián de llaves). */
const notNull = async (tabla: string): Promise<string[]> =>
  (await db.$queryRawUnsafe<{ c: string }[]>(`SELECT column_name AS c FROM information_schema.columns WHERE table_schema = 'public' AND table_name = '${tabla}' AND is_nullable = 'NO' AND column_name <> 'id' ORDER BY ordinal_position`)).map((x) => x.c);

describe("el guardián en la base recién migrada", () => {
  it("(control) pasa sin cambios", async () => {
    expect(await guardianTras([])).toBeNull();
  });
});

describe("el guardián ve un DROP NOT NULL en las dos tablas de los esperados (M-3)", () => {
  it.each([[T_MOV], [T_PAR]])("%s: quitar el NOT NULL de CUALQUIER columna aborta el guardián, y el mensaje nombra la tabla y la columna", async (tabla) => {
    const columnas = await notNull(tabla);
    expect(columnas.length, `la tabla ${tabla} no existe o no tiene columnas NOT NULL`).toBeGreaterThan(4);
    const noAborta: string[] = [];
    const sinNombrar: string[] = [];
    for (const columna of columnas) {
      const error = await guardianTras([`ALTER TABLE "${tabla}" ALTER COLUMN "${columna}" DROP NOT NULL`]);
      if (error === null) noAborta.push(columna);
      else if (!error.includes(tabla) || !error.includes(columna)) sinNombrar.push(columna);
    }
    expect(noAborta, `columnas de ${tabla} cuyo DROP NOT NULL el guardián NO vio`).toEqual([]);
    expect(sinNombrar, `columnas de ${tabla} cuyo aborto no nombra la tabla y la columna`).toEqual([]);
  });
});

describe("el guardián comprueba la siembra v1 del parámetro (M-3)", () => {
  it("(control) la v1 existe: id parametro-esperados-v1, version 1 y sin autor", async () => {
    const v1 = await db.$queryRawUnsafe<{ id: string; version: number; sin_autor: boolean }[]>(`SELECT id, version::int AS version, "autorId" IS NULL AS sin_autor FROM ${T_PAR} WHERE id = '${SIEMBRA}'`);
    expect(v1).toEqual([{ id: SIEMBRA, version: 1, sin_autor: true }]);
  });

  it("(control) los valores de la v1: toleranciaPct 2.00, toleranciaPesos 2000 y retencionPorDefectoPct nula", async () => {
    const v1 = await db.$queryRawUnsafe<{ pct: string; pesos: string; retencion: string | null }[]>(`SELECT "toleranciaPct"::text AS pct, "toleranciaPesos"::text AS pesos, "retencionPorDefectoPct"::text AS retencion FROM ${T_PAR} WHERE id = '${SIEMBRA}'`);
    expect(v1).toEqual([{ pct: "2.00", pesos: "2000.00", retencion: null }]);
  });

  it("borrar la v1 aborta el guardián y el mensaje nombra la tabla", async () => {
    const error = await guardianTras([...SIN_TRIGGERS, `DELETE FROM ${T_PAR} WHERE id = '${SIEMBRA}'`, ...CON_TRIGGERS]);
    expect(error, "el guardián NO vio que falta la v1").not.toBeNull();
    expect(error).toContain(T_PAR);
  });

  it("cambiarle el número de versión (la v1 deja de ser la versión 1) aborta el guardián", async () => {
    // Una versión >= 2 sin autor no cabe en parametro_esperados_version_autor_chk (los CHECK valen aun con los disparadores apagados): se quita en la misma transacción para poder
    // romper SOLO la siembra; el guardián la ve primero (su aborto es inmediato) y el mensaje nombra la tabla.
    const error = await guardianTras([...SIN_TRIGGERS, `ALTER TABLE ${T_PAR} DROP CONSTRAINT "parametro_esperados_version_autor_chk"`, `UPDATE ${T_PAR} SET version = 2 WHERE id = '${SIEMBRA}'`, ...CON_TRIGGERS]);
    expect(error, "el guardián NO vio que la v1 ya no es la versión 1").not.toBeNull();
    expect(error).toContain(T_PAR);
  });

  it("ponerle autor (la v1 sembrada es SIN autor) aborta el guardián", async () => {
    const error = await guardianTras([
      ...SIN_TRIGGERS,
      `INSERT INTO usuario (id, email, rol, "creadoEn") VALUES ('usr-mordida-v1', 'mordida-v1@ejemplo.invalid', 'DUENO', now())`,
      `UPDATE ${T_PAR} SET "autorId" = 'usr-mordida-v1' WHERE id = '${SIEMBRA}'`,
      ...CON_TRIGGERS,
    ]);
    expect(error, "el guardián NO vio que la v1 ya tiene autor").not.toBeNull();
    expect(error).toContain(T_PAR);
  });
});

describe("el guardián comprueba los VALORES de la v1 sembrada, no solo que exista (N-4)", () => {
  /** Edita la v1 con los disparadores apagados (el dueño o el modo réplica pueden: la tabla es de solo inserción) y corre el guardián con los disparadores de vuelta. */
  const editarV1 = (cambios: string) => guardianTras([...SIN_TRIGGERS, `UPDATE ${T_PAR} SET ${cambios} WHERE id = '${SIEMBRA}'`, ...CON_TRIGGERS]);

  it("(control) reescribir la v1 con los MISMOS valores (por el mismo camino que los casos de abajo) no aborta el guardián", async () => {
    expect(await editarV1(`"toleranciaPct" = 2.00, "toleranciaPesos" = 2000, "retencionPorDefectoPct" = NULL`)).toBeNull();
  });

  it.each([
    ["toleranciaPct = 3.50", `"toleranciaPct" = 3.50`],
    ["toleranciaPct = 99.99", `"toleranciaPct" = 99.99`],
    ["toleranciaPesos = 2468", `"toleranciaPesos" = 2468`],
    ["toleranciaPesos = 0", `"toleranciaPesos" = 0`],
    ["retencionPorDefectoPct = 50 (de «sin dato» a un número que nadie decidió)", `"retencionPorDefectoPct" = 50`],
    ["retencionPorDefectoPct = 0", `"retencionPorDefectoPct" = 0`],
  ])("alterar la v1 con %s aborta el guardián y el mensaje nombra parametro_esperados_version", async (_nombre, cambios) => {
    const error = await editarV1(cambios);
    expect(error, "el guardián NO vio que la v1 cambió de valor").not.toBeNull();
    expect(error).toContain(T_PAR);
  });
});

describe("lo nuevo de la F3c está en el guardián: quitarlo aborta y el mensaje trae su nombre", () => {
  /** El objeto debe EXISTIR antes de romperlo: si no, el caso rojo lo dice así (y no con el error de un DROP sobre algo ausente). */
  const existe = async (consulta: string, que: string): Promise<void> => {
    const filas = await db.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM (${consulta}) x`);
    expect(filas[0]!.n, `${que} no existe en la base (lo crea la migración corregida)`).toBe(1);
  };
  const indice = (nombre: string) => existe(`SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = '${nombre}'`, `el índice ${nombre}`);
  const restriccion = (nombre: string) => existe(`SELECT 1 FROM pg_constraint WHERE conname = '${nombre}'`, `la restricción ${nombre}`);
  const disparador = (nombre: string) => existe(`SELECT 1 FROM pg_trigger WHERE tgname = '${nombre}' AND NOT tgisinternal`, `el disparador ${nombre}`);

  it("el índice único parcial de la clave natural de los vigentes", async () => {
    await indice("movimiento_esperado_vigente_natural_key");
    const error = await guardianTras(['DROP INDEX "movimiento_esperado_vigente_natural_key"']);
    expect(error, "el guardián NO vio que falta el índice").not.toBeNull();
    expect(error).toContain("movimiento_esperado_vigente_natural_key");
  });

  it.each([
    "movimiento_esperado_cop_bruto_chk",
    "movimiento_esperado_pesos_centavos_chk",
    "movimiento_esperado_bruto_positivo_chk",
    "movimiento_esperado_tenencia_negativa_chk",
    "movimiento_esperado_version_tope_chk",
  ])("el CHECK %s", async (nombre) => {
    await restriccion(nombre);
    const error = await guardianTras([`ALTER TABLE "${T_MOV}" DROP CONSTRAINT "${nombre}"`]);
    expect(error, "el guardián NO vio que falta el CHECK").not.toBeNull();
    expect(error).toContain(nombre);
  });

  it("el CHECK del autor del parámetro", async () => {
    await restriccion("parametro_esperados_version_autor_chk");
    const error = await guardianTras([`ALTER TABLE "${T_PAR}" DROP CONSTRAINT "parametro_esperados_version_autor_chk"`]);
    expect(error, "el guardián NO vio que falta el CHECK").not.toBeNull();
    expect(error).toContain("parametro_esperados_version_autor_chk");
  });

  it("el disparador de la secuencia de la versión", async () => {
    await disparador("movimiento_esperado_version_secuencia");
    const error = await guardianTras([`DROP TRIGGER "movimiento_esperado_version_secuencia" ON "${T_MOV}"`]);
    expect(error, "el guardián NO vio que falta el disparador").not.toBeNull();
    expect(error).toContain("movimiento_esperado_version_secuencia");
  });

  it("el disparador de la secuencia deshabilitado (ALTER TABLE … DISABLE TRIGGER) aborta", async () => {
    await disparador("movimiento_esperado_version_secuencia");
    const error = await guardianTras([`ALTER TABLE "${T_MOV}" DISABLE TRIGGER "movimiento_esperado_version_secuencia"`]);
    expect(error, "el guardián NO vio el disparador deshabilitado").not.toBeNull();
    expect(error).toContain("movimiento_esperado_version_secuencia");
  });

  // F3c · N1: el disparador de la clave natural y su función.
  const funcion = (nombre: string) => existe(`SELECT 1 FROM pg_proc WHERE proname = '${nombre}' AND pronamespace = 'public'::regnamespace`, `la función ${nombre}`);
  const CUERPO_VACIO = `BEGIN RETURN NEW; END;`;

  it("el disparador de la clave natural", async () => {
    await disparador("movimiento_esperado_clave_natural");
    const error = await guardianTras([`DROP TRIGGER "movimiento_esperado_clave_natural" ON "${T_MOV}"`]);
    expect(error, "el guardián NO vio que falta el disparador de la clave natural").not.toBeNull();
    expect(error).toContain("movimiento_esperado_clave_natural");
  });

  it("el disparador de la clave natural deshabilitado (ALTER TABLE … DISABLE TRIGGER) aborta", async () => {
    await disparador("movimiento_esperado_clave_natural");
    const error = await guardianTras([`ALTER TABLE "${T_MOV}" DISABLE TRIGGER "movimiento_esperado_clave_natural"`]);
    expect(error, "el guardián NO vio el disparador de la clave natural deshabilitado").not.toBeNull();
    expect(error).toContain("movimiento_esperado_clave_natural");
  });

  it("la función de la clave natural con otro cuerpo (md5 distinto), sin su search_path o como SECURITY DEFINER aborta y el mensaje nombra la función", async () => {
    await funcion("inv_esperados_clave_natural");
    const reemplazo = `CREATE OR REPLACE FUNCTION "inv_esperados_clave_natural"() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$ ${CUERPO_VACIO} $$`;
    for (const [que, romper] of [
      ["el cuerpo", [reemplazo]],
      ["el search_path", [`ALTER FUNCTION "inv_esperados_clave_natural"() RESET search_path`]],
      ["SECURITY DEFINER", [`ALTER FUNCTION "inv_esperados_clave_natural"() SECURITY DEFINER`]],
    ] as const) {
      const error = await guardianTras(romper);
      expect(error, `el guardián NO vio que cambió ${que} de la función`).not.toBeNull();
      expect(error, que).toContain("inv_esperados_clave_natural");
    }
  });
});
