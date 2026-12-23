// INV-SPEC-18 · F3a (ROJO) · los privilegios REALES (docker/migrador/privilegios.sql aplicado tal cual, más los roles de scripts/crear-roles-prod.sh) sobre
// `movimiento_esperado` y `parametro_esperados_version`, contra PostgreSQL con SET LOCAL ROLE, todo en ROLLBACK (mismo patrón que umbrales-senales-privilegios.test.ts).
// Decisión aprobada (Fábrica Inv y Líder): permisos por columna SOLO para inv_dueno (dueño) e inv_app; inv_app = SELECT (el general) + INSERT por columna + UPDATE("reemplazadoEn");
// NADA para inv_precios (aún), inv_alertas, inv_ia ni inv_lectura (ni SELECT); nadie tiene DELETE, TRUNCATE ni REFERENCES. El parámetro: inv_app solo SELECT.
// Rojo hoy por TABLA AUSENTE (la migración es de la F3b): la primera prueba lo dice, las demás fallan con «relation does not exist» en vez de dar 42501/éxito.
// Base: solo *_test; los roles son de todo el clúster: cada caso compara pg_roles, pg_auth_members y pg_db_role_setting antes y después. Datos inventados.
import { createHash } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { funcion, leer008, ruta008 } from "../unit/produccion/falsos";

const db = new PrismaClient();
const T_MOV = "movimiento_esperado";
const T_PAR = "parametro_esperados_version";
const SERVICIOS = ["inv_precios", "inv_ia", "inv_alertas", "inv_lectura"] as const;
const corrida = Date.now().toString(36);
class Deshacer extends Error {}
type Tx = Pick<PrismaClient, "$executeRawUnsafe" | "$queryRawUnsafe">;

/** Parte un SQL (sin comentarios) en sentencias, sin cortar dentro de un cuerpo $$ … $$. */
function sentencias(texto: string): string[] {
  const limpio = texto.replace(/--.*$/gm, "");
  const salida: string[] = [];
  let actual = "";
  let dentro = false;
  for (let i = 0; i < limpio.length; i += 1) {
    if (limpio.startsWith("$$", i)) {
      dentro = !dentro;
      actual += "$$";
      i += 1;
    } else if (limpio[i] === ";" && !dentro) {
      if (actual.trim() !== "") salida.push(actual.trim());
      actual = "";
    } else actual += limpio[i];
  }
  if (actual.trim() !== "") salida.push(actual.trim());
  return salida;
}

const sqlDeRol = (funcionDelScript: string): string => {
  const r = funcion(ruta008("scripts/crear-roles-prod.sh"), funcionDelScript, { PATH: process.env.PATH });
  if (r.status !== 0) throw new Error(`${funcionDelScript}: ${r.stderr}`);
  return r.stdout;
};
const SQL_ROLES = ["sql_rol_precios", "sql_rol_ia", "sql_rol_alertas", "sql_rol_lectura"].map(sqlDeRol);
const SQL_PRIVILEGIOS = leer008("docker/migrador/privilegios.sql");

async function correr(tx: Tx, texto: string): Promise<void> {
  for (const s of sentencias(texto)) await tx.$executeRawUnsafe(s);
}

/** Corre `sentencia` en un SAVEPOINT y devuelve el SQLSTATE si falló (la transacción sigue viva), o null. */
async function intentar(tx: Tx, sentencia: string): Promise<string | null> {
  await tx.$executeRawUnsafe("SAVEPOINT intento");
  try {
    if (/^\s*SELECT/i.test(sentencia)) await tx.$queryRawUnsafe(sentencia);
    else await tx.$executeRawUnsafe(sentencia);
    await tx.$executeRawUnsafe("RELEASE SAVEPOINT intento");
    return null;
  } catch (e) {
    await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT intento");
    const meta = (e as { meta?: { code?: string } }).meta;
    return meta?.code ?? (e instanceof Error ? e.message : String(e));
  }
}

async function instantanea(): Promise<string> {
  const roles = await db.$queryRawUnsafe<{ j: string }[]>("SELECT to_jsonb(r)::text AS j FROM pg_roles r ORDER BY rolname");
  const miembros = await db.$queryRawUnsafe<{ j: string }[]>("SELECT jsonb_build_array(roleid::regrole::text, member::regrole::text, grantor::regrole::text, admin_option)::text AS j FROM pg_auth_members ORDER BY 1");
  const ajustes = await db.$queryRawUnsafe<{ j: string }[]>("SELECT jsonb_build_array(setdatabase, setrole::regrole::text, setconfig)::text AS j FROM pg_db_role_setting ORDER BY 1");
  return JSON.stringify([roles.map((r) => r.j), miembros.map((r) => r.j), ajustes.map((r) => r.j)]);
}

/**
 * Una transacción que siempre se deshace, con los cuatro roles de servicio y inv_app creados (si faltan) y privilegios.sql aplicado tal cual, más una fila
 * que `semilla()` siembra por el dueño en `movimiento_esperado` (con su especie, su carga y su decreto), para que haya algo que leer, retirar y NO editar ni borrar.
 */
type Semilla = { id: string; instrumentoId: string; decretoId: string };
async function enRollback(pasos: (tx: Tx, semilla: () => Promise<Semilla>) => Promise<void>): Promise<void> {
  const antes = await instantanea();
  try {
    await db.$transaction(
      async (tx) => {
        const t = tx as unknown as Tx;
        await t.$executeRawUnsafe("DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'inv_app') THEN CREATE ROLE inv_app NOLOGIN; END IF; END $$");
        for (const sql of SQL_ROLES) await correr(t, sql);
        await correr(t, SQL_PRIVILEGIOS);
        await t.$executeRawUnsafe("GRANT USAGE ON SCHEMA public TO inv_app");
        await pasos(t, () => sembrar(tx));
        throw new Deshacer();
      },
      { timeout: 120_000, maxWait: 30_000 },
    );
  } catch (e) {
    if (!(e instanceof Deshacer)) throw e;
  }
  expect(await instantanea(), "pg_roles, pg_auth_members y pg_db_role_setting quedaron distintos").toBe(antes);
}

const COLUMNAS = [
  "id", "tipo", "clave", "version", "instrumentoId", "tipoDividendo", "fechaAnuncio", "cuota", "decretoId", "decretoVersion", "estado", "motivo", "fechaDerecho", "fechaPago",
  "cantidad", "cantidadFija", "monedaDecreto", "valorPorAccion", "bruto", "brutoCop", "retencionCop", "netoCop", "retencionOrigen", "retencionTasa", "trmValor", "trmDesde", "provisional",
] as const;
/**
 * La clave de las filas que inserta inv_app (cuota 2): la REAL, sha256 de ["DIVIDENDO", especie, tipo, anuncio, cuota]. Desde N1 la base rechaza a un no dueño una clave que no
 * corresponde a sus campos naturales (esperados-clave-natural.test.ts); la semilla del dueño sí puede traer la clave inventada «a» (cuota 1).
 */
const claveRealCuota2 = (instrumentoId: string): string => createHash("sha256").update(JSON.stringify(["DIVIDENDO", instrumentoId, "ORDINARIO", "2027-03-17", 2])).digest("hex");
/** Una fila válida (COP, ESPERADO, sin retención conocida); `clave` y `cuota` distintas de las de la semilla (la clave «a», cuota 1) para que no choquen con el índice de la clave natural de los vigentes. */
const valores = (b: { instrumentoId: string; decretoId: string }, id: string, clave: string): Record<(typeof COLUMNAS)[number], string> => ({
  id: `'${id}'`, tipo: "'DIVIDENDO'", clave: `'${clave === "a" ? clave.repeat(64) : claveRealCuota2(b.instrumentoId)}'`, version: "1", instrumentoId: `'${b.instrumentoId}'`, tipoDividendo: "'ORDINARIO'", fechaAnuncio: "'2027-03-17'", cuota: clave === "a" ? "1" : "2",
  decretoId: `'${b.decretoId}'`, decretoVersion: "1", estado: "'ESPERADO'", motivo: "NULL", fechaDerecho: "'2027-05-12'", fechaPago: "'2027-05-19'", cantidad: "100", cantidadFija: "true",
  monedaDecreto: "'COP'", valorPorAccion: "37.91", bruto: "3791.00", brutoCop: "3791.00", retencionCop: "NULL", netoCop: "3791.00", retencionOrigen: "'SIN_DATO'", retencionTasa: "NULL",
  trmValor: "NULL", trmDesde: "NULL", provisional: "false",
});
const insertar = (b: { instrumentoId: string; decretoId: string }, id: string, clave: string, extra = ""): string => {
  const v = valores(b, id, clave);
  return `INSERT INTO ${T_MOV} (${COLUMNAS.map((c) => `"${c}"`).join(", ")}${extra === "" ? "" : `, ${extra.split("=")[0]}`}) VALUES (${COLUMNAS.map((c) => v[c]).join(", ")}${extra === "" ? "" : `, ${extra.split("=")[1]}`})`;
};

/** Lo que siembra el dueño: usuario, especie, carga, fila de origen, decreto y UN esperado vigente. */
async function sembrar(tx: Pick<PrismaClient, "usuario" | "instrumento" | "cargaArchivo" | "filaFuente" | "$executeRawUnsafe" | "$queryRawUnsafe">): Promise<{ id: string; instrumentoId: string; decretoId: string }> {
  const existe = await tx.$queryRawUnsafe<{ ok: boolean }[]>(`SELECT to_regclass('public.${T_MOV}') IS NOT NULL AS ok`);
  if (!existe[0]!.ok) throw new Error(`la tabla ${T_MOV} no existe en la base de pruebas (la crea la migración de la F3b)`);
  const u = await tx.usuario.create({ data: { email: `esperados-priv-${corrida}@ejemplo.invalid`, rol: "DUENO" } });
  const instrumentoId = (await tx.instrumento.create({ data: { tipo: "ACCION", nemotecnico: `FICTP${corrida.toUpperCase()}`, nombre: "Acción ficticia" } })).id;
  const carga = await tx.cargaArchivo.create({ data: { tipoFuente: "REGISTRO_DECRETOS", nombreArchivo: "decretos.ficticio.csv", sha256: "c".repeat(64), estado: "CARGADO", cargadoPorId: u.id } });
  const fila = await tx.filaFuente.create({ data: { tipoFuente: "REGISTRO_DECRETOS", claveNatural: corrida.padStart(64, "0"), ocurrencia: 1, primeraCargaId: carga.id, primeraFilaNo: 2, crudo: { ficticio: true } } });
  const decretoId = `dd-priv-${corrida}`;
  await tx.$executeRawUnsafe(
    `INSERT INTO "dividendo_decretado" ("id", "instrumentoId", "tipo", "valorPorAccion", "fechaPago", "referenciaOficial", "filaFuenteId", "fechaAnuncio", "cuota", "fechaEx", "version", "anulada", "moneda")
     VALUES ('${decretoId}', '${instrumentoId}', 'ORDINARIO'::"TipoDividendo", 37.91, '2027-05-19', 'https://www.superfinanciera.gov.co/ficticio/decreto?id=1237', '${fila.id}', '2027-03-17', 1, '2027-05-12', 1, false, 'COP'::"Moneda")`,
  );
  const id = `esp-priv-${corrida}`;
  await tx.$executeRawUnsafe(insertar({ instrumentoId, decretoId }, id, "a"));
  return { id, instrumentoId, decretoId };
}

beforeAll(async () => {
  const base = (await db.$queryRawUnsafe<{ db: string }[]>("SELECT current_database() AS db"))[0]?.db ?? "";
  if (!base.endsWith("_test")) throw new Error(`Se negó a correr sobre «${base}»: solo bases *_test`);
  const yo = await db.$queryRawUnsafe<{ rolsuper: boolean }[]>("SELECT rolsuper FROM pg_roles WHERE rolname = current_user");
  if (yo[0]?.rolsuper !== true) throw new Error("la conexión de pruebas debe ser de superusuario (crea roles dentro de la transacción)");
});
afterAll(async () => {
  await db.$disconnect();
});

const columnas = async (tx: Tx, tabla: string): Promise<string[]> =>
  (await tx.$queryRawUnsafe<{ c: string }[]>(`SELECT column_name AS c FROM information_schema.columns WHERE table_schema = 'public' AND table_name = '${tabla}' ORDER BY ordinal_position`)).map((x) => x.c);
const tienePrivilegio = async (tx: Tx, rol: string, tabla: string, privilegio: string): Promise<boolean> =>
  (await tx.$queryRawUnsafe<{ ok: boolean }[]>(`SELECT has_table_privilege('${rol}', 'public.${tabla}', '${privilegio}') AS ok`))[0]!.ok;
const columnaTiene = async (tx: Tx, rol: string, tabla: string, columna: string, privilegio: string): Promise<boolean> =>
  (await tx.$queryRawUnsafe<{ ok: boolean }[]>(`SELECT has_column_privilege('${rol}', 'public.${tabla}', '${columna}', '${privilegio}') AS ok`))[0]!.ok;

describe("las dos tablas existen y las tiene el dueño", () => {
  it("existen en la base de pruebas, el dueño es el mismo de los decretos y ningún rol de servicio es miembro de ese dueño", async () => {
    await enRollback(async (tx) => {
      const filas = await tx.$queryRawUnsafe<{ mov: string | null; par: string | null; dueno_mov: string | null; dueno_par: string | null; dueno_decretos: string }[]>(
        `SELECT to_regclass('public.${T_MOV}')::text AS mov, to_regclass('public.${T_PAR}')::text AS par,
                (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid = to_regclass('public.${T_MOV}')) AS dueno_mov,
                (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid = to_regclass('public.${T_PAR}')) AS dueno_par,
                (SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid = 'public.dividendo_decretado'::regclass) AS dueno_decretos`,
      );
      expect(filas[0]!.mov, `la tabla ${T_MOV} no existe`).toBe(T_MOV);
      expect(filas[0]!.par, `la tabla ${T_PAR} no existe`).toBe(T_PAR);
      expect([filas[0]!.dueno_mov, filas[0]!.dueno_par]).toEqual([filas[0]!.dueno_decretos, filas[0]!.dueno_decretos]);
      const miembros = await tx.$queryRawUnsafe<{ rol: string }[]>(
        `SELECT r.rolname AS rol FROM pg_roles r WHERE r.rolname IN ('inv_app', 'inv_ia', 'inv_precios', 'inv_alertas', 'inv_lectura') AND pg_has_role(r.oid, '${filas[0]!.dueno_decretos}'::regrole, 'MEMBER')`,
      );
      expect(miembros).toEqual([]);
      expect(await tx.$queryRawUnsafe(`SELECT 1 FROM information_schema.role_table_grants WHERE grantee = 'PUBLIC' AND table_name IN ('${T_MOV}', '${T_PAR}')`)).toEqual([]);
    });
  });
});

describe(`inv_app sobre ${T_MOV}: SELECT, INSERT por columna y UPDATE solo de "reemplazadoEn"`, () => {
  it("lee e inserta una fila válida con sus columnas (sin calculadoEn ni reemplazadoEn), y retira con UPDATE de reemplazadoEn", async () => {
    await enRollback(async (tx, semilla) => {
      const s = await semilla();
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_app");
      expect(await intentar(tx, `SELECT * FROM ${T_MOV}`)).toBeNull();
      expect(await intentar(tx, insertar(s, `esp-app-${corrida}`, "b"))).toBeNull();
      expect(await intentar(tx, `UPDATE ${T_MOV} SET "reemplazadoEn" = now() WHERE id = '${s.id}'`)).toBeNull();
      await tx.$executeRawUnsafe("RESET ROLE");
    });
  });

  it("nombrar calculadoEn o reemplazadoEn en un INSERT da 42501 (los instantes los pone la base); editar cualquier otra columna también", async () => {
    await enRollback(async (tx, semilla) => {
      const s = await semilla();
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_app");
      expect(await intentar(tx, insertar(s, `esp-ce-${corrida}`, "c", `"calculadoEn"=now()`))).toBe("42501");
      expect(await intentar(tx, insertar(s, `esp-re-${corrida}`, "d", `"reemplazadoEn"=now()`))).toBe("42501");
      for (const [columna, valor] of [["cantidad", "999"], ["estado", "'ANULADO'"], ["netoCop", "1"], ["clave", `'${"e".repeat(64)}'`], ["calculadoEn", "now()"]] as const) {
        expect(await intentar(tx, `UPDATE ${T_MOV} SET "${columna}" = ${valor} WHERE id = '${s.id}'`), columna).toBe("42501");
      }
      await tx.$executeRawUnsafe("RESET ROLE");
    });
  });

  // F3c (revisión de base de datos B-5): nada escribe «retencionDividendoId» (el pago real del que se aprendió la tasa) hasta la SPEC 20; inv_app no la inserta ni con NULL.
  it("nombrar retencionDividendoId en un INSERT da 42501, aunque sea NULL (la columna se concede cuando la SPEC 20 la use); sin nombrarla, el INSERT entra", async () => {
    await enRollback(async (tx, semilla) => {
      const s = await semilla();
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_app");
      expect(await intentar(tx, insertar(s, `esp-rd-${corrida}`, "9", `"retencionDividendoId"=NULL`))).toBe("42501");
      expect(await intentar(tx, insertar(s, `esp-sin-rd-${corrida}`, "8"))).toBeNull();
      await tx.$executeRawUnsafe("RESET ROLE");
    });
  });

  it("DELETE y TRUNCATE dan 42501 (nadie borra un esperado)", async () => {
    await enRollback(async (tx, semilla) => {
      const s = await semilla();
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_app");
      expect(await intentar(tx, `DELETE FROM ${T_MOV} WHERE id = '${s.id}'`)).toBe("42501");
      expect(await intentar(tx, `TRUNCATE ${T_MOV}`)).toBe("42501");
      await tx.$executeRawUnsafe("RESET ROLE");
    });
  });

  it("columna por columna (has_column_privilege): INSERT en 29 de las 33 (todas menos calculadoEn, reemplazadoEn, movimientoRealId y retencionDividendoId); UPDATE solo en reemplazadoEn; a nivel de tabla, nadie DELETE, TRUNCATE ni REFERENCES", async () => {
    await enRollback(async (tx) => {
      const todas = await columnas(tx, T_MOV);
      expect(todas.length, `la tabla ${T_MOV} no existe`).toBe(33);
      const conInsert: string[] = [];
      for (const c of todas) {
        if (await columnaTiene(tx, "inv_app", T_MOV, c, "INSERT")) conInsert.push(c);
      }
      expect(todas.filter((c) => !conInsert.includes(c)).sort(), "las columnas SIN INSERT de inv_app").toEqual(["calculadoEn", "movimientoRealId", "reemplazadoEn", "retencionDividendoId"]);
      expect(conInsert, "las columnas con INSERT de inv_app").toHaveLength(29);
      for (const c of todas) expect(await columnaTiene(tx, "inv_app", T_MOV, c, "UPDATE"), `UPDATE ${c}`).toBe(c === "reemplazadoEn");
      for (const rol of ["inv_app", ...SERVICIOS]) {
        for (const p of ["DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"]) expect(await tienePrivilegio(tx, rol, T_MOV, p), `${rol} ${p}`).toBe(false);
      }
    });
  });
});

describe(`inv_app sobre ${T_PAR}: solo SELECT`, () => {
  it("lee la v1 sembrada y no puede insertar, editar, borrar ni vaciar (42501)", async () => {
    await enRollback(async (tx) => {
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_app");
      expect(await intentar(tx, `SELECT version, "toleranciaPct", "toleranciaPesos", "retencionPorDefectoPct" FROM ${T_PAR} WHERE version = 1`)).toBeNull();
      expect(await intentar(tx, `INSERT INTO ${T_PAR} (id, version) VALUES ('par-app-${corrida}', 9999)`)).toBe("42501");
      expect(await intentar(tx, `UPDATE ${T_PAR} SET "toleranciaPct" = 9 WHERE version = 1`)).toBe("42501");
      expect(await intentar(tx, `DELETE FROM ${T_PAR} WHERE version = 1`)).toBe("42501");
      expect(await intentar(tx, `TRUNCATE ${T_PAR}`)).toBe("42501");
      await tx.$executeRawUnsafe("RESET ROLE");
      for (const p of ["INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES"]) expect(await tienePrivilegio(tx, "inv_app", T_PAR, p), `inv_app ${p}`).toBe(false);
    });
  });
});

describe("inv_precios, inv_alertas, inv_ia e inv_lectura: SIN ningún acceso a las dos tablas (ni SELECT)", () => {
  it.each(SERVICIOS)("%s: SELECT, INSERT, UPDATE, DELETE y TRUNCATE dan 42501 en las dos tablas, y no tiene ningún privilegio de tabla ni de columna", async (rol) => {
    await enRollback(async (tx, semilla) => {
      const s = await semilla();
      await tx.$executeRawUnsafe(`SET LOCAL ROLE ${rol}`);
      for (const tabla of [T_MOV, T_PAR]) {
        expect(await intentar(tx, `SELECT * FROM ${tabla}`), `${rol} SELECT ${tabla}`).toBe("42501");
        expect(await intentar(tx, `SELECT count(*) FROM ${tabla}`), `${rol} count ${tabla}`).toBe("42501");
        expect(await intentar(tx, `DELETE FROM ${tabla}`), `${rol} DELETE ${tabla}`).toBe("42501");
        expect(await intentar(tx, `TRUNCATE ${tabla}`), `${rol} TRUNCATE ${tabla}`).toBe("42501");
      }
      expect(await intentar(tx, insertar(s, `esp-${rol}-${corrida}`, "f")), `${rol} INSERT`).toBe("42501");
      expect(await intentar(tx, `UPDATE ${T_MOV} SET "reemplazadoEn" = now() WHERE id = '${s.id}'`), `${rol} UPDATE`).toBe("42501");
      await tx.$executeRawUnsafe("RESET ROLE");
      for (const tabla of [T_MOV, T_PAR]) {
        for (const p of ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"]) expect(await tienePrivilegio(tx, rol, tabla, p), `${rol} ${p} ${tabla}`).toBe(false);
        const alguna = await tx.$queryRawUnsafe<{ ok: boolean }[]>(`SELECT has_any_column_privilege('${rol}', 'public.${tabla}', 'SELECT, INSERT, UPDATE, REFERENCES') AS ok`);
        expect(alguna[0]!.ok, `${rol} no tiene ningún privilegio de columna sobre ${tabla}`).toBe(false);
      }
    });
  });
});
