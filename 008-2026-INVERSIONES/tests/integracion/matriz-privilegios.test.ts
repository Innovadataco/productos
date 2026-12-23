// Matriz-candado de privilegios (scripts/verificar-privilegios.sql) contra el catálogo REAL de PostgreSQL (T4). Las pruebas de unidad (tests/unit/produccion/
// verificar-privilegios.test.ts) solo ven TEXTO; aquí se arma lo que arma el migrador (los roles de crear-roles-prod.sql y .sh, el dueño inv_dueno y
// docker/migrador/privilegios.sql) y se rompe de a una cosa para ver que la matriz la nombra, o que deja pasar lo que debe dejar pasar.
//
// Base: SOLO *_test. Todo dentro de BEGIN … ROLLBACK (CREATE ROLE, ALTER … OWNER, GRANT y REVOKE son transaccionales): no queda ni un rol, ni un permiso, ni una
// ACL (cada caso compara pg_roles, pg_auth_members, pg_db_role_setting, la base y las ACL de public antes y después). Cada `it` es UNA transacción con su
// preludio; dentro, cada ruptura va en un SAVEPOINT que se deshace. La matriz corre con el rol del migrador (inv_dueno) y, como control de la prueba, dentro de SET TRANSACTION READ ONLY (el migrador la corre sin transacción).
// Se afirman SUBCADENAS y elementos de las listas «Sobran» y «Faltan», no el texto entero del encabezado. Solo nombres ficticios.
// Funciones, CONNECT/CREATE/TEMP de la base y esquemas ajenos: casos (t) a (z), al final.
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { consultasDeExtensiones, enRollback, listas, MATRIZ, matrizConAvisoComoError, probar, type Resultado } from "./apoyo/matriz-privilegios";

const db = new PrismaClient();

/** La matriz debía abortar con RAISE EXCEPTION (P0001): devuelve lo que sobra y lo que falta. */
function rojo(r: Resultado): ReturnType<typeof listas> {
  expect(r.error, "la matriz debía abortar y pasó").not.toBeNull();
  expect(r.codigo).toBe("P0001");
  return listas(r.error!);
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

describe("matriz de privilegios REAL contra PostgreSQL, todo en ROLLBACK", () => {
  it("(0) base limpia: el preludio de producción pasa y su aviso final dice «ninguno de más»; corre en READ ONLY y un INSERT agregado da 25006", async () => {
    await enRollback(db, async (tx) => {
      // La matriz tal cual: no aborta.
      expect(await probar(tx)).toEqual({ error: null, codigo: null });
      // Prisma no ve los NOTICE: con el aviso convertido en error se lee su texto (mismo SQL, una palabra distinta).
      const aviso = await probar(tx, [], { matriz: matrizConAvisoComoError() });
      expect(aviso.error).toContain("ninguno de más");
      const cifras = /(\d+) privilegios esperados y (\d+) presentes, ninguno de más, en (\d+) roles conocidos/.exec(aviso.error ?? "");
      expect(cifras, aviso.error ?? "").not.toBeNull();
      expect(Number(cifras![1])).toBeGreaterThan(0);
      expect(cifras![2]).toBe(cifras![1]);
      expect(cifras![3]).toBe("7");
      // También corre como superusuario y fuera de READ ONLY (la matriz no depende de quién la corre).
      expect(await probar(tx, [], { como: null, soloLectura: false })).toEqual({ error: null, codigo: null });

      // Control positivo de «de solo lectura»: la MISMA matriz con un INSERT agregado, en el mismo READ ONLY, da 25006 (la prueba sí distingue).
      const conInsert = MATRIZ.replace("  n_roles int;\nBEGIN\n", "  n_roles int;\nBEGIN\n  INSERT INTO public.usuario DEFAULT VALUES;\n");
      expect(conInsert).not.toBe(MATRIZ);
      const escribe = await probar(tx, [], { matriz: conInsert });
      expect(escribe.codigo).toBe("25006");
      expect(escribe.error).toContain("read-only transaction");
      // Y sin READ ONLY ese mismo INSERT sí llega a ejecutarse (falla por otra cosa, no por 25006): el control mide la solo-lectura y nada más.
      const sinCandado = await probar(tx, [], { matriz: conInsert, soloLectura: false });
      expect(sinCandado.codigo).not.toBe("25006");
    });
  });

  it("(a) privilegio de tabla de más: GRANT DELETE ON lote TO inv_app sobra", async () => {
    await enRollback(db, async (tx) => {
      const r = rojo(await probar(tx, ["GRANT DELETE ON lote TO inv_app"]));
      expect(r.sobran).toEqual(["inv_app DELETE en lote"]);
      expect(r.faltan).toEqual([]);
      expect(r.resumen).toContain("sobran 1 y faltan 0");
    });
  });

  it("(b) privilegio de columna de más: GRANT SELECT (\"claveHash\") ON usuario TO inv_ia sobra", async () => {
    await enRollback(db, async (tx) => {
      const r = rojo(await probar(tx, ['GRANT SELECT ("claveHash") ON usuario TO inv_ia']));
      expect(r.sobran).toEqual(['inv_ia SELECT ("claveHash") en usuario']);
      expect(r.faltan).toEqual([]);
    });
  });

  it("(c) INSERT por columna sobre codigo_recuperacion, cuyo INSERT inv_app ya tiene de TABLA: el GRANT de columna se ve (sobra); el REVOKE de columna no cambia nada y no da rojo", async () => {
    await enRollback(db, async (tx) => {
      // Medido: PostgreSQL anota el GRANT de columna en attacl aunque el de tabla ya lo cubra, y la matriz lo cuenta como de más.
      const mas = rojo(await probar(tx, ["GRANT INSERT (id) ON codigo_recuperacion TO inv_app"]));
      expect(mas.sobran).toEqual(["inv_app INSERT (id) en codigo_recuperacion"]);
      expect(mas.faltan).toEqual([]);
      // Y al revés: REVOKE INSERT (id) no le quita el INSERT de tabla (solo quita lo de la columna, que no hay): el privilegio efectivo es el mismo
      // y la matriz queda verde. NO es un hueco: nada cambió de lo que inv_app puede hacer (se comprueba abajo).
      const antes = await tx.$queryRawUnsafe<{ puede: boolean }[]>("SELECT has_column_privilege('inv_app', 'codigo_recuperacion', 'id', 'INSERT') AS puede");
      expect(antes).toEqual([{ puede: true }]);
      expect(await probar(tx, ["REVOKE INSERT (id) ON codigo_recuperacion FROM inv_app"])).toEqual({ error: null, codigo: null });
      await tx.$executeRawUnsafe("SAVEPOINT efectivo");
      await tx.$executeRawUnsafe("REVOKE INSERT (id) ON codigo_recuperacion FROM inv_app");
      const despues = await tx.$queryRawUnsafe<{ puede: boolean }[]>("SELECT has_column_privilege('inv_app', 'codigo_recuperacion', 'id', 'INSERT') AS puede");
      await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT efectivo");
      expect(despues).toEqual([{ puede: true }]);
      // El REVOKE de TABLA sí es rojo (falta el INSERT de tabla).
      const tabla = rojo(await probar(tx, ["REVOKE INSERT ON codigo_recuperacion FROM inv_app"]));
      expect(tabla.faltan).toEqual(["inv_app INSERT en codigo_recuperacion"]);
    });
  });

  it("(d) de menos, solo columna: REVOKE INSERT (motivo) a inv_app y REVOKE SELECT (\"instrumentoId\") a inv_precios faltan", async () => {
    await enRollback(db, async (tx) => {
      const una = rojo(await probar(tx, ["REVOKE INSERT (motivo) ON plan_version FROM inv_app"]));
      expect(una.faltan).toEqual(["inv_app INSERT (motivo) en plan_version"]);
      expect(una.sobran).toEqual([]);
      const dos = rojo(await probar(tx, ['REVOKE SELECT ("instrumentoId") ON lote FROM inv_precios']));
      expect(dos.faltan).toEqual(['inv_precios SELECT ("instrumentoId") en lote']);
      expect(dos.sobran).toEqual([]);
      // Las dos juntas: las dos aparecen.
      const juntas = rojo(await probar(tx, ["REVOKE INSERT (motivo) ON plan_version FROM inv_app", 'REVOKE SELECT ("instrumentoId") ON lote FROM inv_precios']));
      expect([...juntas.faltan].sort()).toEqual(['inv_app INSERT (motivo) en plan_version', 'inv_precios SELECT ("instrumentoId") en lote'].sort());
    });
  });

  it("(e) de menos, de tabla: INSERT de inv_app en intento_ingreso, DELETE de inv_precios en precio_intradia y SELECT de inv_lectura en simulacion_guardada faltan", async () => {
    await enRollback(db, async (tx) => {
      const casos: [string, string][] = [
        ["REVOKE INSERT ON intento_ingreso FROM inv_app", "inv_app INSERT en intento_ingreso"],
        ["REVOKE DELETE ON precio_intradia FROM inv_precios", "inv_precios DELETE en precio_intradia"],
        ["REVOKE SELECT ON simulacion_guardada FROM inv_lectura", "inv_lectura SELECT en simulacion_guardada"],
      ];
      for (const [romper, falta] of casos) {
        const r = rojo(await probar(tx, [romper]));
        expect(r.faltan, romper).toEqual([falta]);
        expect(r.sobran, romper).toEqual([]);
      }
      const juntas = rojo(await probar(tx, casos.map(([romper]) => romper)));
      expect([...juntas.faltan].sort()).toEqual(casos.map(([, falta]) => falta).sort());
    });
  });

  it("(f) secuencia: GRANT UPDATE de más y REVOKE USAGE de menos sobre simulacion_guardada_numero_seq", async () => {
    await enRollback(db, async (tx) => {
      const mas = rojo(await probar(tx, ["GRANT UPDATE ON SEQUENCE simulacion_guardada_numero_seq TO inv_app"]));
      expect(mas.sobran).toEqual(["inv_app UPDATE en simulacion_guardada_numero_seq"]);
      expect(mas.faltan).toEqual([]);
      const menos = rojo(await probar(tx, ["REVOKE USAGE ON SEQUENCE simulacion_guardada_numero_seq FROM inv_app"]));
      expect(menos.faltan).toEqual(["inv_app USAGE en simulacion_guardada_numero_seq"]);
      expect(menos.sobran).toEqual([]);
    });
  });

  it("(g) PUBLIC: de tabla, de columna, de secuencia y del esquema", async () => {
    await enRollback(db, async (tx) => {
      const casos: [string, string][] = [
        ["GRANT SELECT ON orden TO PUBLIC", "PUBLIC SELECT en orden"],
        ['GRANT SELECT ("claveHash") ON usuario TO PUBLIC', 'PUBLIC SELECT ("claveHash") en usuario'],
        ["GRANT USAGE ON SEQUENCE simulacion_guardada_numero_seq TO PUBLIC", "PUBLIC USAGE en simulacion_guardada_numero_seq"],
        ["GRANT USAGE ON SCHEMA public TO PUBLIC", "PUBLIC USAGE en esquema public"],
      ];
      for (const [romper, sobra] of casos) {
        const r = rojo(await probar(tx, [romper]));
        expect(r.sobran, romper).toEqual([sobra]);
        expect(r.faltan, romper).toEqual([]);
      }
    });
  });

  it("(h) rol desconocido creado en la transacción con un grant: se nombra y se marca como desconocido", async () => {
    await enRollback(db, async (tx) => {
      const crear = "CREATE ROLE inv_extrano NOLOGIN";
      const tabla = rojo(await probar(tx, [crear, "GRANT SELECT ON orden TO inv_extrano"]));
      expect(tabla.sobran).toEqual(["inv_extrano SELECT en orden (rol desconocido)"]);
      const columna = rojo(await probar(tx, [crear, 'GRANT UPDATE ("claveHash") ON usuario TO inv_extrano']));
      expect(columna.sobran).toEqual(['inv_extrano UPDATE ("claveHash") en usuario (rol desconocido)']);
      const esquema = rojo(await probar(tx, [crear, "GRANT USAGE ON SCHEMA public TO inv_extrano"]));
      expect(esquema.sobran).toEqual(["inv_extrano USAGE en esquema public (rol desconocido)"]);
      // El rol desconocido SIN ningún grant no es nada: la matriz no lo ve.
      expect(await probar(tx, [crear])).toEqual({ error: null, codigo: null });
    });
  });

  it("(i) WITH GRANT OPTION: un privilegio esperado, pero delegable, sobra; y uno otorgado por quien no es inv_dueno también", async () => {
    await enRollback(db, async (tx) => {
      const delegable = rojo(await probar(tx, ["GRANT SELECT ON lote TO inv_app WITH GRANT OPTION"]));
      expect(delegable.sobran).toEqual(["inv_app SELECT en lote con GRANT OPTION"]);
      expect(delegable.faltan).toEqual([]);
      const columna = rojo(await probar(tx, ['GRANT UPDATE ("claveHash") ON usuario TO inv_app WITH GRANT OPTION']));
      expect(columna.sobran).toEqual(['inv_app UPDATE ("claveHash") en usuario con GRANT OPTION']);
      // Otorgado por otro: inv_app, con la opción, le da SELECT en lote a inv_lectura (que no lo tiene): sobra el privilegio y sale su otorgante.
      const otorgante = rojo(
        await probar(tx, ["GRANT SELECT ON lote TO inv_app WITH GRANT OPTION", "SET LOCAL ROLE inv_app", "GRANT SELECT ON lote TO inv_lectura", "RESET ROLE"]),
      );
      expect(otorgante.sobran).toContain("inv_lectura SELECT en lote");
      expect(otorgante.sobran).toContain("inv_lectura SELECT en lote otorgado por inv_app (se espera inv_dueno)");
      expect(otorgante.sobran).toContain("inv_app SELECT en lote con GRANT OPTION");
    });
  });

  it("(j) otro dueño: una tabla ajena en public, orden con otro dueño y el esquema con otro dueño", async () => {
    await enRollback(db, async (tx) => {
      // Una tabla creada por el superusuario de la conexión (no por inv_dueno): dueño de más y, sin los privilegios por omisión, SELECT que le falta a inv_app.
      const intrusa = rojo(await probar(tx, ["CREATE TABLE public.intrusa (id integer)"]));
      expect(intrusa.sobran.some((s) => /^dueño de intrusa: \S+ \(se espera inv_dueno\)$/.test(s)), intrusa.sobran.join(" | ")).toBe(true);
      expect(intrusa.faltan).toContain("inv_app SELECT en intrusa");
      expect(intrusa.faltan).toContain("inv_respaldo SELECT en intrusa");

      // Una tabla que crea inv_dueno SÍ cuadra: los privilegios por omisión de crear-roles-prod.sql le dan SELECT a inv_app (el comodín '*tablas').
      expect(await probar(tx, ["SET LOCAL ROLE inv_dueno", "CREATE TABLE public.legitima (id integer)", "RESET ROLE"])).toEqual({ error: null, codigo: null });

      // ALTER TABLE orden OWNER TO un rol conocido y a uno nuevo.
      const aInvApp = rojo(await probar(tx, ["ALTER TABLE orden OWNER TO inv_app"]));
      expect(aInvApp.sobran).toContain("dueño de orden: inv_app (se espera inv_dueno)");
      const aOtro = rojo(await probar(tx, ["CREATE ROLE inv_otro_dueno NOLOGIN", "ALTER TABLE orden OWNER TO inv_otro_dueno"]));
      expect(aOtro.sobran).toContain("dueño de orden: inv_otro_dueno (se espera inv_dueno)");
      // Sus privilegios dejan de ser «del dueño»: aparecen como de más (los del nuevo dueño sobre su propia tabla).
      expect(aOtro.sobran.some((s) => s.startsWith("inv_otro_dueno ") && s.endsWith(" en orden (rol desconocido)"))).toBe(true);

      // Una secuencia con otro dueño. La única secuencia del esquema está ligada a su tabla (PostgreSQL no deja cambiarle el dueño sola, 0A000): se siembra una suelta.
      const suelta = rojo(await probar(tx, ["CREATE SEQUENCE public.suelta"]));
      expect(suelta.sobran.some((s) => /^dueño de suelta: \S+ \(se espera inv_dueno\)$/.test(s)), suelta.sobran.join(" | ")).toBe(true);
      expect(suelta.faltan).toContain("inv_app USAGE en suelta");
      expect(suelta.faltan).toContain("inv_respaldo SELECT en suelta");
      // Una secuencia que crea inv_dueno sí cuadra (el comodín '*secuencias' y los privilegios por omisión).
      expect(await probar(tx, ["SET LOCAL ROLE inv_dueno", "CREATE SEQUENCE public.suelta_legitima", "RESET ROLE"])).toEqual({ error: null, codigo: null });

      // El esquema public con otro dueño.
      const esquema = rojo(await probar(tx, ["ALTER SCHEMA public OWNER TO inv_app"]));
      expect(esquema.sobran).toContain("dueño del esquema public: inv_app (se espera inv_dueno)");
    });
  });

  it("(k) rol opcional ausente: sin él la matriz pasa y su nombre no sale en ningún mensaje", async () => {
    const opcionales = ["inv_precios", "inv_ia", "inv_alertas", "inv_lectura", "inv_respaldo"];
    await enRollback(db, async (tx) => {
      for (const rol of opcionales) {
        const quitar = [`DROP OWNED BY ${rol}`, `DROP ROLE ${rol}`];
        expect(await probar(tx, quitar), `sin ${rol}`).toEqual({ error: null, codigo: null });
        const aviso = await probar(tx, quitar, { matriz: matrizConAvisoComoError() });
        expect(aviso.error, `sin ${rol}`).toContain("ninguno de más, en 6 roles conocidos");
        expect(aviso.error, `sin ${rol}`).not.toContain(rol);
      }
      const todos = opcionales.flatMap((rol) => [`DROP OWNED BY ${rol}`, `DROP ROLE ${rol}`]);
      const aviso = await probar(tx, todos, { matriz: matrizConAvisoComoError() });
      expect(aviso.error).toContain("ninguno de más, en 2 roles conocidos");
      expect(aviso.error).not.toMatch(/inv_(precios|ia|alertas|lectura|respaldo)/);
    });
  });

  it("(l) inv_app ausente: «falta rol obligatorio inv_app» (y no se inunda con sus filas)", async () => {
    await enRollback(db, async (tx) => {
      const r = rojo(await probar(tx, ["DROP OWNED BY inv_app", "DROP ROLE inv_app"]));
      expect(r.faltan).toEqual(["falta rol obligatorio inv_app"]);
      expect(r.sobran).toEqual([]);
      // Lo mismo con inv_dueno (renombrado: no se puede borrar, es el dueño de todo; el nombre que busca la matriz deja de existir).
      const sinDueno = rojo(await probar(tx, ["ALTER ROLE inv_dueno RENAME TO inv_dueno_renombrado"], { como: null }));
      expect(sinDueno.faltan).toContain("falta rol obligatorio inv_dueno");
      expect(sinDueno.sobran).toContain("dueño de orden: inv_dueno_renombrado (se espera inv_dueno)");
    });
  });

  it("(m) esquema: GRANT CREATE a inv_lectura sobra; REVOKE USAGE a inv_alertas falta", async () => {
    await enRollback(db, async (tx) => {
      const mas = rojo(await probar(tx, ["GRANT CREATE ON SCHEMA public TO inv_lectura"]));
      expect(mas.sobran).toEqual(["inv_lectura CREATE en esquema public"]);
      expect(mas.faltan).toEqual([]);
      const menos = rojo(await probar(tx, ["REVOKE USAGE ON SCHEMA public FROM inv_alertas"]));
      expect(menos.faltan).toEqual(["inv_alertas USAGE en esquema public"]);
      expect(menos.sobran).toEqual([]);
    });
  });

  it("(n) membresías en pg_read_all_data / pg_write_all_data: de un rol conocido o de uno desconocido, sobra", async () => {
    await enRollback(db, async (tx) => {
      const lee = rojo(await probar(tx, ["GRANT pg_read_all_data TO inv_app"]));
      expect(lee.sobran).toEqual(["inv_app miembro de pg_read_all_data"]);
      expect(lee.faltan).toEqual([]);
      const escribe = rojo(await probar(tx, ["GRANT pg_write_all_data TO inv_lectura"]));
      expect(escribe.sobran).toEqual(["inv_lectura miembro de pg_write_all_data"]);
      const respaldo = rojo(await probar(tx, ["GRANT pg_read_all_data TO inv_respaldo"]));
      expect(respaldo.sobran).toEqual(["inv_respaldo miembro de pg_read_all_data"]);
      const otro = rojo(await probar(tx, ["CREATE ROLE inv_curioso NOLOGIN", "GRANT pg_read_all_data TO inv_curioso"]));
      expect(otro.sobran).toEqual(["inv_curioso miembro de pg_read_all_data"]);
    });
  });

  // HUECO 1. Medido en PostgreSQL 16: tras el preludio de producción (roles creados por un superusuario) NINGÚN rol conocido tiene una fila en
  // pg_auth_members, ni como miembro ni como rol otorgado: no hay excepciones que escribir. La única fila que PostgreSQL pone solo es el ADMIN OPTION
  // (inherit y set en falso) que recibe quien crea un rol SIN ser superusuario (CREATEROLE): el rol creado por el superusuario de arranque no la tiene.
  it("(p) membresías entre roles (hueco 1): GRANT inv_dueno TO inv_app, inv_lectura TO inv_app, inv_app TO inv_respaldo y a un rol desconocido sobran; sin excepciones", async () => {
    await enRollback(db, async (tx) => {
      const filas = await tx.$queryRawUnsafe<{ n: bigint }[]>(
        `SELECT count(*) AS n FROM pg_auth_members m WHERE m.member::regrole::text LIKE 'inv\\_%' OR m.roleid::regrole::text LIKE 'inv\\_%'`,
      );
      expect(Number(filas[0]!.n), "tras el preludio ningún rol inv_* tiene membresías").toBe(0);
      const casos: [string, string][] = [
        ["GRANT inv_dueno TO inv_app", "inv_app miembro de inv_dueno"],
        ["GRANT inv_lectura TO inv_app", "inv_app miembro de inv_lectura"],
        ["GRANT inv_app TO inv_respaldo", "inv_respaldo miembro de inv_app"],
        ["GRANT inv_app TO inv_dueno", "inv_dueno miembro de inv_app"],
        ["GRANT inv_ia TO inv_alertas WITH ADMIN OPTION", "inv_alertas miembro de inv_ia"],
        ["GRANT inv_precios TO inv_ia WITH INHERIT FALSE, SET FALSE", "inv_ia miembro de inv_precios"],
      ];
      for (const [romper, sobra] of casos) {
        const r = rojo(await probar(tx, [romper]));
        expect(r.sobran, romper).toEqual([sobra]);
        expect(r.faltan, romper).toEqual([]);
      }
      // Un rol desconocido como miembro de uno conocido (y al revés): también sobra.
      const aDesconocido = rojo(await probar(tx, ["CREATE ROLE inv_curioso NOLOGIN", "GRANT inv_app TO inv_curioso"]));
      expect(aDesconocido.sobran).toEqual(["inv_curioso miembro de inv_app"]);
      const deDesconocido = rojo(await probar(tx, ["CREATE ROLE inv_curioso NOLOGIN", "GRANT inv_curioso TO inv_app"]));
      expect(deDesconocido.sobran).toEqual(["inv_app miembro de inv_curioso"]);
      // Control negativo: una membresía entre dos roles que no son conocidos no es asunto de la matriz.
      expect(await probar(tx, ["CREATE ROLE inv_a NOLOGIN", "CREATE ROLE inv_b NOLOGIN", "GRANT inv_a TO inv_b"])).toEqual({ error: null, codigo: null });
      // La fila que PostgreSQL pone solo al creador sin superusuario cuenta como de más (no hay excepción): un CREATEROLE crea inv_respaldo.
      const creador = rojo(
        await probar(tx, [
          "DROP OWNED BY inv_respaldo",
          "DROP ROLE inv_respaldo",
          "CREATE ROLE inv_creador NOLOGIN CREATEROLE",
          "SET LOCAL ROLE inv_creador",
          "CREATE ROLE inv_respaldo NOLOGIN",
          "RESET ROLE",
        ]),
      );
      expect(creador.sobran).toContain("inv_creador miembro de inv_respaldo");
    });
  });

  // HUECO 2. La regla general del hueco 1 cubre cada rol de sistema; una prueba por cada uno que exista en esta versión (PG16 trae los doce primeros).
  it("(q) roles de sistema (hueco 2): ningún rol conocido es miembro de pg_execute_server_program, pg_read_server_files, pg_write_server_files, pg_signal_backend, pg_monitor, pg_read_all_settings, pg_read_all_stats, pg_stat_scan_tables, pg_checkpoint, pg_create_subscription, pg_use_reserved_connections, pg_maintain", async () => {
    await enRollback(db, async (tx) => {
      const sistema = [
        "pg_read_all_data", "pg_write_all_data", "pg_execute_server_program", "pg_read_server_files", "pg_write_server_files", "pg_signal_backend",
        "pg_monitor", "pg_read_all_settings", "pg_read_all_stats", "pg_stat_scan_tables", "pg_checkpoint", "pg_create_subscription",
        "pg_use_reserved_connections", "pg_maintain",
      ];
      const hay = new Set((await tx.$queryRawUnsafe<{ rolname: string }[]>("SELECT rolname::text AS rolname FROM pg_roles WHERE rolname LIKE 'pg\\_%'")).map((f) => f.rolname));
      const version = Number((await tx.$queryRawUnsafe<{ v: string }[]>("SELECT current_setting('server_version_num') AS v"))[0]!.v);
      const existentes = sistema.filter((r) => hay.has(r));
      // PostgreSQL 16 trae trece de los catorce (pg_maintain llega en 17): si falta uno de los trece, la prueba no mide lo que dice.
      if (version >= 160000) expect(existentes.length).toBeGreaterThanOrEqual(13);
      expect(existentes).toContain("pg_execute_server_program");
      for (const rol of existentes) {
        for (const miembro of ["inv_app", "inv_respaldo", "inv_dueno"]) {
          const r = rojo(await probar(tx, [`GRANT ${rol} TO ${miembro}`]));
          expect(r.sobran, `${rol} → ${miembro}`).toEqual([`${miembro} miembro de ${rol}`]);
        }
      }
      // pg_database_owner no cuenta: PostgreSQL no deja darlo (su membresía es implícita y no sale en pg_auth_members).
      await tx.$executeRawUnsafe("SAVEPOINT dueno_de_base");
      await expect(tx.$executeRawUnsafe("GRANT pg_database_owner TO inv_app")).rejects.toThrow();
      await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT dueno_de_base");
      await tx.$executeRawUnsafe("RELEASE SAVEPOINT dueno_de_base");
      // Un rol desconocido miembro de uno de sistema que NO es de datos (un rol de monitoreo, por ejemplo) no es asunto de la matriz.
      expect(await probar(tx, ["CREATE ROLE inv_monitoreo NOLOGIN", "GRANT pg_monitor TO inv_monitoreo"])).toEqual({ error: null, codigo: null });
    });
  });

  // HUECO 3. Atributos de pg_roles.
  it("(r) atributos de rol (hueco 3): SUPERUSER, BYPASSRLS, CREATEROLE, CREATEDB y REPLICATION de un rol conocido sobran; LOGIN según la matriz", async () => {
    await enRollback(db, async (tx) => {
      const atributos: [string, string][] = [
        ["SUPERUSER", "SUPERUSER"],
        ["BYPASSRLS", "BYPASSRLS"],
        ["CREATEROLE", "CREATEROLE"],
        ["CREATEDB", "CREATEDB"],
        ["REPLICATION", "REPLICATION"],
      ];
      for (const rol of ["inv_app", "inv_dueno", "inv_lectura", "inv_respaldo", "inv_precios"]) {
        for (const [dar, nombre] of atributos) {
          const r = rojo(await probar(tx, [`ALTER ROLE ${rol} ${dar}`]));
          expect(r.sobran, `${rol} ${dar}`).toEqual([`${rol} con ${nombre} (ningún rol conocido debe tenerlo)`]);
          expect(r.faltan, `${rol} ${dar}`).toEqual([]);
        }
      }
      // Dos a la vez: salen los dos, en orden.
      const dos = rojo(await probar(tx, ["ALTER ROLE inv_app CREATEDB CREATEROLE"]));
      expect(dos.sobran).toEqual(["inv_app con CREATEDB (ningún rol conocido debe tenerlo)", "inv_app con CREATEROLE (ningún rol conocido debe tenerlo)"]);
      // LOGIN: inv_lectura nunca; inv_dueno e inv_app siempre.
      const lectura = rojo(await probar(tx, ["ALTER ROLE inv_lectura LOGIN"]));
      expect(lectura.sobran).toEqual(["inv_lectura con LOGIN (se espera NOLOGIN)"]);
      expect(lectura.faltan).toEqual([]);
      const app = rojo(await probar(tx, ["ALTER ROLE inv_app NOLOGIN"]));
      expect(app.faltan).toEqual(["inv_app sin LOGIN (se espera LOGIN)"]);
      expect(app.sobran).toEqual([]);
      const dueno = rojo(await probar(tx, ["ALTER ROLE inv_dueno NOLOGIN"]));
      expect(dueno.faltan).toEqual(["inv_dueno sin LOGIN (se espera LOGIN)"]);
      // Los cuatro de secreto (LOGIN con clave, o sin él) pasan en los dos estados.
      for (const rol of ["inv_precios", "inv_ia", "inv_alertas", "inv_respaldo"]) {
        expect(await probar(tx, [`ALTER ROLE ${rol} LOGIN`]), `${rol} LOGIN`).toEqual({ error: null, codigo: null });
        expect(await probar(tx, [`ALTER ROLE ${rol} NOLOGIN`]), `${rol} NOLOGIN`).toEqual({ error: null, codigo: null });
      }
      // Un rol desconocido con atributos de más no es asunto de la matriz (un superusuario de la instalación, por ejemplo).
      expect(await probar(tx, ["CREATE ROLE inv_admin_ajeno SUPERUSER CREATEDB CREATEROLE REPLICATION BYPASSRLS LOGIN"])).toEqual({ error: null, codigo: null });
    });
  });

  // Relaciones que no son tablas (r, p) ni secuencias: vistas (v), vistas materializadas (m) y tablas foráneas (f) de public. Si 'v', 'm' o 'f' salieran de las listas
  // de relkind del SQL, una vista con SELECT a PUBLIC o de otro dueño pasaría sin ruido: cada lista (la de '*tablas', la de lo que hay y la del dueño) tiene su mutación.
  it("(s) vistas, vistas materializadas y tablas foráneas de public: la propia pasa; con GRANT a PUBLIC sobra; la ajena (otro dueño, sin privilegios por omisión) sobra y le faltan sus SELECT", async () => {
    await enRollback(db, async (tx) => {
      // Una tabla foránea necesita un servidor: un FDW sin handler y sin extensión basta para CREATE FOREIGN TABLE (nada se consulta). Todo se deshace con el ROLLBACK.
      const fdw = [
        "CREATE FOREIGN DATA WRAPPER fdw_ficticio",
        "CREATE SERVER srv_ficticio FOREIGN DATA WRAPPER fdw_ficticio",
        "GRANT USAGE ON FOREIGN SERVER srv_ficticio TO inv_dueno",
      ];
      const casos = [
        { tipo: "vista", nombre: "vista_ficticia", previa: [] as string[], crear: "CREATE VIEW public.vista_ficticia AS SELECT 1 AS a", cambiarDueno: "ALTER VIEW public.vista_ficticia" },
        {
          tipo: "vista materializada",
          nombre: "vistamat_ficticia",
          previa: [] as string[],
          crear: "CREATE MATERIALIZED VIEW public.vistamat_ficticia AS SELECT 1 AS a",
          cambiarDueno: "ALTER MATERIALIZED VIEW public.vistamat_ficticia",
        },
        {
          tipo: "tabla foránea",
          nombre: "foranea_ficticia",
          previa: fdw,
          crear: "CREATE FOREIGN TABLE public.foranea_ficticia (a integer) SERVER srv_ficticio",
          cambiarDueno: "ALTER FOREIGN TABLE public.foranea_ficticia",
        },
      ];
      for (const c of casos) {
        // La que crea inv_dueno cuadra: los privilegios por omisión de crear-roles-prod.sql le dan SELECT a inv_app y a inv_respaldo (el comodín '*tablas' la incluye).
        const propia = [...c.previa, "SET LOCAL ROLE inv_dueno", c.crear, "RESET ROLE"];
        expect(await probar(tx, propia), `${c.tipo} propia`).toEqual({ error: null, codigo: null });

        // La propia, con SELECT a PUBLIC (otorgado por inv_dueno, su dueño): es lo único que sobra.
        const publica = rojo(await probar(tx, [...c.previa, "SET LOCAL ROLE inv_dueno", c.crear, `GRANT SELECT ON public.${c.nombre} TO PUBLIC`, "RESET ROLE"]));
        expect(publica.sobran, `${c.tipo} a PUBLIC`).toEqual([`PUBLIC SELECT en ${c.nombre}`]);
        expect(publica.faltan, `${c.tipo} a PUBLIC`).toEqual([]);

        // La ajena: la crea el superusuario de la conexión (sin los privilegios por omisión de inv_dueno) y pasa a otro rol, distinto de inv_dueno.
        const ajena = rojo(await probar(tx, ["CREATE ROLE inv_otro_dueno NOLOGIN", ...c.previa, c.crear, `${c.cambiarDueno} OWNER TO inv_otro_dueno`]));
        expect(ajena.sobran, `${c.tipo} ajena`).toContain(`dueño de ${c.nombre}: inv_otro_dueno (se espera inv_dueno)`);
        expect(ajena.faltan, `${c.tipo} ajena`).toEqual(expect.arrayContaining([`inv_app SELECT en ${c.nombre}`, `inv_respaldo SELECT en ${c.nombre}`]));

        // La ajena con SELECT a PUBLIC (otorgado por su dueño ajeno): sobran el dueño, el SELECT de PUBLIC y el otorgante que no es inv_dueno.
        const ajenaPublica = rojo(
          await probar(tx, ["CREATE ROLE inv_otro_dueno NOLOGIN", ...c.previa, c.crear, `${c.cambiarDueno} OWNER TO inv_otro_dueno`, `GRANT SELECT ON public.${c.nombre} TO PUBLIC`]),
        );
        expect(ajenaPublica.sobran, `${c.tipo} ajena a PUBLIC`).toEqual(
          expect.arrayContaining([
            `dueño de ${c.nombre}: inv_otro_dueno (se espera inv_dueno)`,
            `PUBLIC SELECT en ${c.nombre}`,
            `PUBLIC SELECT en ${c.nombre} otorgado por inv_otro_dueno (se espera inv_dueno)`,
          ]),
        );
      }
    });
  });

  // inv_respaldo (M2 de E3b): lee todo lo de public por SELECT y usa USAGE del esquema; nada más.
  it("(o) inv_respaldo con filas reales: SELECT en todas las tablas (_prisma_migrations incluida) y secuencias, USAGE del esquema; cualquier otra cosa, GRANT OPTION u otorgante ≠ inv_dueno sobra", async () => {
    await enRollback(db, async (tx) => {
      // Lo que tiene tras el preludio es lo esperado, incluida _prisma_migrations, que inv_app no lee y él sí.
      const lee = await tx.$queryRawUnsafe<{ migraciones: boolean; app: boolean; secuencia: boolean }[]>(
        `SELECT has_table_privilege('inv_respaldo', 'public._prisma_migrations', 'SELECT') AS migraciones,
                has_table_privilege('inv_app', 'public._prisma_migrations', 'SELECT') AS app,
                has_sequence_privilege('inv_respaldo', 'public.simulacion_guardada_numero_seq', 'SELECT') AS secuencia`,
      );
      expect(lee).toEqual([{ migraciones: true, app: false, secuencia: true }]);

      const de_mas: [string, string][] = [
        ["GRANT INSERT ON orden TO inv_respaldo", "inv_respaldo INSERT en orden"],
        ["GRANT UPDATE ON orden TO inv_respaldo", "inv_respaldo UPDATE en orden"],
        ["GRANT DELETE ON orden TO inv_respaldo", "inv_respaldo DELETE en orden"],
        ["GRANT TRUNCATE ON orden TO inv_respaldo", "inv_respaldo TRUNCATE en orden"],
        ["GRANT REFERENCES ON orden TO inv_respaldo", "inv_respaldo REFERENCES en orden"],
        ["GRANT TRIGGER ON orden TO inv_respaldo", "inv_respaldo TRIGGER en orden"],
        ["GRANT USAGE ON SEQUENCE simulacion_guardada_numero_seq TO inv_respaldo", "inv_respaldo USAGE en simulacion_guardada_numero_seq"],
        ["GRANT UPDATE ON SEQUENCE simulacion_guardada_numero_seq TO inv_respaldo", "inv_respaldo UPDATE en simulacion_guardada_numero_seq"],
        ['GRANT SELECT ("claveHash") ON usuario TO inv_respaldo', 'inv_respaldo SELECT ("claveHash") en usuario'],
        ['GRANT UPDATE ("claveHash") ON usuario TO inv_respaldo', 'inv_respaldo UPDATE ("claveHash") en usuario'],
        ["GRANT CREATE ON SCHEMA public TO inv_respaldo", "inv_respaldo CREATE en esquema public"],
        ["GRANT SELECT ON _prisma_migrations TO inv_app", "inv_app SELECT en _prisma_migrations"],
      ];
      for (const [romper, sobra] of de_mas) {
        const r = rojo(await probar(tx, [romper]));
        expect(r.sobran, romper).toEqual([sobra]);
        expect(r.faltan, romper).toEqual([]);
      }
      // GRANT OPTION (de tabla, de secuencia, de columna y del esquema).
      for (const [romper, k] of [
        ["GRANT SELECT ON lote TO inv_respaldo WITH GRANT OPTION", "inv_respaldo SELECT en lote"],
        ["GRANT SELECT ON SEQUENCE simulacion_guardada_numero_seq TO inv_respaldo WITH GRANT OPTION", "inv_respaldo SELECT en simulacion_guardada_numero_seq"],
        ["GRANT USAGE ON SCHEMA public TO inv_respaldo WITH GRANT OPTION", "inv_respaldo USAGE en esquema public"],
      ] as const) {
        const r = rojo(await probar(tx, [romper]));
        expect(r.sobran, romper).toEqual([`${k} con GRANT OPTION`]);
      }
      // Otorgante que no es inv_dueno: inv_app, con la opción, le da a inv_respaldo un SELECT que ya tiene de inv_dueno (otra fila en la ACL).
      const otorgante = rojo(await probar(tx, ["GRANT SELECT ON lote TO inv_app WITH GRANT OPTION", "SET LOCAL ROLE inv_app", "GRANT SELECT ON lote TO inv_respaldo", "RESET ROLE"]));
      expect(otorgante.sobran).toContain("inv_respaldo SELECT en lote otorgado por inv_app (se espera inv_dueno)");
      // De menos: cada una de sus tres filas.
      for (const [romper, falta] of [
        ["REVOKE SELECT ON orden FROM inv_respaldo", "inv_respaldo SELECT en orden"],
        ["REVOKE SELECT ON _prisma_migrations FROM inv_respaldo", "inv_respaldo SELECT en _prisma_migrations"],
        ["REVOKE SELECT ON SEQUENCE simulacion_guardada_numero_seq FROM inv_respaldo", "inv_respaldo SELECT en simulacion_guardada_numero_seq"],
        ["REVOKE USAGE ON SCHEMA public FROM inv_respaldo", "inv_respaldo USAGE en esquema public"],
      ] as const) {
        const r = rojo(await probar(tx, [romper]));
        expect(r.faltan, romper).toEqual([falta]);
        expect(r.sobran, romper).toEqual([]);
      }
      // Sin sus GRANT del todo (rol recién creado sin nada): faltan todos, pero ninguno inventado.
      const vacio = rojo(await probar(tx, ["DROP OWNED BY inv_respaldo"]));
      expect(vacio.sobran).toEqual([]);
      expect(vacio.faltan).toContain("inv_respaldo SELECT en orden");
      expect(vacio.faltan).toContain("inv_respaldo SELECT en _prisma_migrations");
      expect(vacio.faltan).toContain("inv_respaldo USAGE en esquema public");
      // Con una tabla nueva de inv_dueno: los privilegios por omisión le dan el SELECT a inv_respaldo y la matriz pasa (la de otro rol, sin él, falta: caso (j)).
      expect(await probar(tx, ["SET LOCAL ROLE inv_dueno", "CREATE TABLE public.legitima_respaldo (id integer)", "RESET ROLE"])).toEqual({ error: null, codigo: null });
    });
  });

  // ───────── Funciones, base y esquemas (M-1 y M-2 de la revisión del frente (c)) ─────────
  const FUNCION = "public.inv_alerta_insercion()";
  const FIRMA = "inv_alerta_insercion()";
  /** Una sentencia sobre la base actual (su nombre sale de current_database(): la base de pruebas, nunca otra). */
  const enBase = (sentencia: string): string => `DO $$ BEGIN EXECUTE format('${sentencia}', current_database()); END $$`;
  /** Una función propia nueva, de inv_dueno (el que migra), que no es disparador. */
  const NUEVA_ENTERA = "CREATE FUNCTION public.zz_entera_ficticia() RETURNS integer LANGUAGE sql AS 'SELECT 1'";
  const COMO_DUENO = (...sentencias: string[]): string[] => ["SET LOCAL ROLE inv_dueno", ...sentencias, "RESET ROLE"];

  it("(t) funciones sanas: los 49 disparadores con ACL nulo (EXECUTE implícito a PUBLIC, medido) pasan; con REVOKE de PUBLIC (lo de producción) o GRANT a PUBLIC también; los de extensión no abortan", async () => {
    await enRollback(db, async (tx) => {
      // Medición: tras el preludio los disparadores son de inv_dueno, con proacl NULL, y PUBLIC puede ejecutarlos (en el esquema, no como disparador).
      const medida = await tx.$queryRawUnsafe<{ n: number; nulos: number; duenos: string; ret: string; puede: boolean }[]>(
        `SELECT count(*)::int AS n, (count(*) FILTER (WHERE p.proacl IS NULL))::int AS nulos, string_agg(DISTINCT p.proowner::regrole::text, ',') AS duenos,
                string_agg(DISTINCT p.prorettype::regtype::text, ',') AS ret, bool_and(has_function_privilege('inv_app', p.oid, 'EXECUTE')) AS puede
         FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
           AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')`,
      );
      // 49: las 48 de antes y inv_esperados_clave_natural (INV-SPEC-18 · F3c · N1).
      expect(medida).toEqual([{ n: 49, nulos: 49, duenos: "inv_dueno", ret: "trigger", puede: true }]);
      // Pero no se pueden llamar a mano: «trigger functions can only be called as triggers» (por eso PUBLIC no se vigila en los disparadores).
      await tx.$executeRawUnsafe("SAVEPOINT invocar");
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_app");
      await expect(tx.$queryRawUnsafe(`SELECT ${FUNCION}`)).rejects.toThrow(/trigger functions can only be called as triggers/);
      await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT invocar");
      await tx.$executeRawUnsafe("RELEASE SAVEPOINT invocar");

      // Las extensiones del esquema están instaladas y traen EXECUTE a PUBLIC por omisión (proacl NULL): la matriz no las toca.
      const ext = await tx.$queryRawUnsafe<{ extname: string }[]>("SELECT extname::text AS extname FROM pg_extension WHERE extname IN ('btree_gist', 'citext') ORDER BY 1");
      expect(ext.map((e) => e.extname)).toEqual(["btree_gist", "citext"]);
      const deExt = await tx.$queryRawUnsafe<{ n: number; publico: boolean }[]>(
        `SELECT count(*)::int AS n, bool_and(has_function_privilege('inv_app', p.oid, 'EXECUTE')) AS publico FROM pg_proc p
         WHERE p.pronamespace = 'public'::regnamespace AND EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')`,
      );
      expect(deExt[0]!.n).toBeGreaterThan(100);
      expect(deExt[0]!.publico).toBe(true);
      expect(await probar(tx)).toEqual({ error: null, codigo: null });

      // El ACL de producción (funciones creadas por inv_dueno tras el ALTER DEFAULT PRIVILEGES: {inv_dueno=X/inv_dueno}, sin PUBLIC): también pasa.
      const sinPublic = "DO $$ DECLARE f record; BEGIN FOR f IN SELECT p.oid::regprocedure AS firma FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proowner = 'inv_dueno'::regrole AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e') LOOP EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f.firma); END LOOP; END $$";
      expect(await probar(tx, [sinPublic])).toEqual({ error: null, codigo: null });
      expect(await probar(tx, [sinPublic, `GRANT EXECUTE ON FUNCTION ${FUNCION} TO PUBLIC`])).toEqual({ error: null, codigo: null });
      // Un disparador con PUBLIC explícito, igual que el ACL nulo.
      expect(await probar(tx, [`GRANT EXECUTE ON FUNCTION ${FUNCION} TO PUBLIC`])).toEqual({ error: null, codigo: null });

      // Una extensión contrib nueva, con CREATE EXTENSION real (en ROLLBACK): sus funciones no estén en la lista y no abortan.
      for (const contrib of ["pg_trgm", "unaccent", "hstore"]) {
        const hay = await tx.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM pg_available_extensions WHERE name = '${contrib}'`);
        expect(hay[0]!.n, `contrib ${contrib} disponible`).toBe(1);
        expect(await probar(tx, [`CREATE EXTENSION ${contrib} SCHEMA public`]), contrib).toEqual({ error: null, codigo: null });
        // Y la contrib sí trae funciones (el control mide algo): con la extensión creada hay más funciones de extensión en public.
        await tx.$executeRawUnsafe("SAVEPOINT contrib");
        await tx.$executeRawUnsafe(`CREATE EXTENSION ${contrib} SCHEMA public`);
        const mas = await tx.$queryRawUnsafe<{ n: number }[]>(
          `SELECT count(*)::int AS n FROM pg_proc p JOIN pg_depend d ON d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e'
           JOIN pg_extension e ON e.oid = d.refobjid WHERE e.extname = '${contrib}' AND p.pronamespace = 'public'::regnamespace`,
        );
        await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT contrib");
        await tx.$executeRawUnsafe("RELEASE SAVEPOINT contrib");
        expect(mas[0]!.n, contrib).toBeGreaterThan(0);
      }
    });
  });

  it("(u) función propia nueva: fuera de la lista del guardián sobra; con EXECUTE a inv_app, también ese EXECUTE; SECURITY DEFINER más EXECUTE a inv_app (el escenario de M-1) sobra entero", async () => {
    await enRollback(db, async (tx) => {
      const trigger = "CREATE FUNCTION public.zz_disparador_ficticio() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RETURN NEW; END'";
      const sola = rojo(await probar(tx, COMO_DUENO(trigger)));
      expect(sola.sobran).toEqual(["función zz_disparador_ficticio() fuera de la lista del guardián del esquema"]);
      expect(sola.faltan).toEqual([]);
      expect(sola.resumen).toContain("sobran 1 y faltan 0");

      const conExecute = rojo(await probar(tx, [...COMO_DUENO(NUEVA_ENTERA), "GRANT EXECUTE ON FUNCTION public.zz_entera_ficticia() TO inv_app"]));
      expect(conExecute.sobran).toEqual([
        "función zz_entera_ficticia() fuera de la lista del guardián del esquema",
        "inv_app EXECUTE en función zz_entera_ficticia()",
      ]);

      const definidor = rojo(
        await probar(tx, [
          ...COMO_DUENO("CREATE FUNCTION public.zz_definidor_ficticio() RETURNS integer LANGUAGE sql SECURITY DEFINER AS 'SELECT 1'"),
          "GRANT EXECUTE ON FUNCTION public.zz_definidor_ficticio() TO inv_app",
        ]),
      );
      expect(definidor.sobran).toEqual([
        "función zz_definidor_ficticio() fuera de la lista del guardián del esquema",
        "función zz_definidor_ficticio() con SECURITY DEFINER",
        "inv_app EXECUTE en función zz_definidor_ficticio()",
      ]);

      // Sin el GRANT, una función propia de inv_dueno que no se llama por su nombre ni la ejecuta nadie, igual sobra por no estar en la lista.
      expect(rojo(await probar(tx, COMO_DUENO(NUEVA_ENTERA))).sobran).toEqual(["función zz_entera_ficticia() fuera de la lista del guardián del esquema"]);
    });
  });

  it("(v) función de la lista con algo de más: EXECUTE a un rol, GRANT OPTION, otorgante ≠ inv_dueno, SECURITY DEFINER, dueño ajeno, y PUBLIC en una que no es disparador", async () => {
    await enRollback(db, async (tx) => {
      const aRol = rojo(await probar(tx, [`GRANT EXECUTE ON FUNCTION ${FUNCION} TO inv_app`]));
      expect(aRol.sobran).toEqual([`inv_app EXECUTE en función ${FIRMA}`]);
      expect(aRol.faltan).toEqual([]);
      const aDesconocido = rojo(await probar(tx, ["CREATE ROLE inv_extrano NOLOGIN", `GRANT EXECUTE ON FUNCTION ${FUNCION} TO inv_extrano`]));
      expect(aDesconocido.sobran).toEqual([`inv_extrano EXECUTE en función ${FIRMA}`]);

      const opcion = rojo(await probar(tx, [`GRANT EXECUTE ON FUNCTION ${FUNCION} TO inv_app WITH GRANT OPTION`]));
      expect(opcion.sobran).toEqual([`inv_app EXECUTE en función ${FIRMA}`, `inv_app EXECUTE en función ${FIRMA} con GRANT OPTION`]);

      const otorgante = rojo(
        await probar(tx, [`GRANT EXECUTE ON FUNCTION ${FUNCION} TO inv_app WITH GRANT OPTION`, "SET LOCAL ROLE inv_app", `GRANT EXECUTE ON FUNCTION ${FUNCION} TO inv_lectura`, "RESET ROLE"]),
      );
      expect(otorgante.sobran).toContain(`inv_lectura EXECUTE en función ${FIRMA}`);
      expect(otorgante.sobran).toContain(`inv_lectura EXECUTE en función ${FIRMA} otorgado por inv_app (se espera inv_dueno)`);

      const definidor = rojo(await probar(tx, [`ALTER FUNCTION ${FUNCION} SECURITY DEFINER`]));
      expect(definidor.sobran).toEqual([`función ${FIRMA} con SECURITY DEFINER`]);

      const ajena = rojo(await probar(tx, [`ALTER FUNCTION ${FUNCION} OWNER TO inv_app`]));
      expect(ajena.sobran).toContain(`dueño de la función ${FIRMA}: inv_app (se espera inv_dueno)`);
      expect(ajena.sobran).toContain(`inv_app EXECUTE en función ${FIRMA}`);
      expect(ajena.faltan).toEqual([]);

      // PUBLIC en una función propia que NO es disparador (de la lista por nombre, sobrecargada con otros argumentos): sobra, con el ACL nulo y con GRANT explícito.
      const entera = "CREATE FUNCTION public.inv_solo_insercion(integer) RETURNS integer LANGUAGE sql AS 'SELECT 1'";
      // Además es una SOBRECARGA (N-2): la matriz sola la ve y nombra las dos firmas (el paso 2 del migrador también la frena, pero la corrida aparte del Líder no lo corre).
      const SOBRECARGA = "sobrecarga de inv_solo_insercion: inv_solo_insercion() | inv_solo_insercion(integer)";
      const nulo = rojo(await probar(tx, [entera, "ALTER FUNCTION public.inv_solo_insercion(integer) OWNER TO inv_dueno"]));
      expect(nulo.sobran).toEqual([SOBRECARGA, "PUBLIC EXECUTE en función inv_solo_insercion(integer)"]);
      const explicito = rojo(await probar(tx, [...COMO_DUENO(entera), "GRANT EXECUTE ON FUNCTION public.inv_solo_insercion(integer) TO PUBLIC"]));
      expect(explicito.sobran).toEqual([SOBRECARGA, "PUBLIC EXECUTE en función inv_solo_insercion(integer)"]);
      // La misma, sin PUBLIC (lo que da el ALTER DEFAULT PRIVILEGES de crear-roles-prod.sql a lo que cree inv_dueno), YA NO pasa: la sobrecarga sola aborta (N-2).
      const sola = rojo(await probar(tx, COMO_DUENO(entera)));
      expect(sola.sobran).toEqual([SOBRECARGA]);
      expect(sola.faltan).toEqual([]);
      // Cada nombre cuenta aparte: una función propia nueva con otro nombre no se mezcla con la sobrecarga (el aviso sale una vez, y la nueva solo por no estar en la lista).
      expect(rojo(await probar(tx, COMO_DUENO(entera, NUEVA_ENTERA))).sobran).toEqual([
        SOBRECARGA,
        "función zz_entera_ficticia() fuera de la lista del guardián del esquema",
      ]);
      // Tres firmas con el mismo nombre: un solo aviso, con las tres (y sin repetirlo por firma).
      const triple = rojo(
        await probar(tx, COMO_DUENO(entera, "CREATE FUNCTION public.inv_solo_insercion(text) RETURNS integer LANGUAGE sql AS 'SELECT 1'")),
      );
      expect(triple.sobran).toEqual(["sobrecarga de inv_solo_insercion: inv_solo_insercion() | inv_solo_insercion(integer) | inv_solo_insercion(text)"]);
      // Solo cuentan las propias: una propia con el nombre de una función de EXTENSIÓN (citext_hash) no es una sobrecarga de las propias; solo sobra por no estar en la lista.
      const comoExtension = rojo(await probar(tx, COMO_DUENO("CREATE FUNCTION public.citext_hash() RETURNS integer LANGUAGE sql AS 'SELECT 1'")));
      expect(comoExtension.sobran).toEqual(["función citext_hash() fuera de la lista del guardián del esquema"]);
    });
  });

  it("(w) funciones de extensión: no abortan por PUBLIC ni por su dueño; EXECUTE a un rol distinto de inv_dueno sí; a inv_dueno no", async () => {
    await enRollback(db, async (tx) => {
      const EXT = "public.citext_hash(citext)";
      const de = await tx.$queryRawUnsafe<{ ext: boolean; dueno: string }[]>(
        `SELECT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e') AS ext, p.proowner::regrole::text AS dueno
         FROM pg_proc p WHERE p.oid = '${EXT}'::regprocedure`,
      );
      expect(de[0]!.ext).toBe(true);
      expect(de[0]!.dueno).not.toBe("inv_dueno");
      expect(await probar(tx, [`GRANT EXECUTE ON FUNCTION ${EXT} TO PUBLIC`])).toEqual({ error: null, codigo: null });
      expect(await probar(tx, [`REVOKE EXECUTE ON FUNCTION ${EXT} FROM PUBLIC`])).toEqual({ error: null, codigo: null });
      expect(await probar(tx, [`GRANT EXECUTE ON FUNCTION ${EXT} TO inv_dueno`])).toEqual({ error: null, codigo: null });
      const aRol = rojo(await probar(tx, [`GRANT EXECUTE ON FUNCTION ${EXT} TO inv_app`]));
      expect(aRol.sobran).toEqual(["inv_app EXECUTE en función de extensión citext_hash(citext)"]);
      const conOpcionPublic = rojo(await probar(tx, [`GRANT EXECUTE ON FUNCTION ${EXT} TO inv_respaldo`]));
      expect(conOpcionPublic.sobran).toEqual(["inv_respaldo EXECUTE en función de extensión citext_hash(citext)"]);
      // Una función de extensión de otro dueño (cambiado a inv_app) tampoco cuenta como «propia»: no se le exige dueño ni lista.
      expect(await probar(tx, [`ALTER FUNCTION ${EXT} OWNER TO inv_dueno`])).toEqual({ error: null, codigo: null });
    });
  });

  const SIN_ERROR = { error: null, codigo: null };

  it("(aa) N-1: una función de extensión con SECURITY DEFINER aborta; ninguna de btree_gist ni citext lo es (medido); la «lavada» con ALTER EXTENSION … ADD FUNCTION se ve si es definidor y queda exenta si no (limitación residual)", async () => {
    await enRollback(db, async (tx) => {
      // Medición: las funciones de btree_gist y citext (por pg_depend, no por nombre) son muchas y ninguna es SECURITY DEFINER; si alguna lo fuera, este caso no sigue.
      const medida = await tx.$queryRawUnsafe<{ extname: string; n: number; definidores: number }[]>(
        `SELECT e.extname::text AS extname, count(*)::int AS n, (count(*) FILTER (WHERE p.prosecdef))::int AS definidores
         FROM pg_proc p JOIN pg_depend d ON d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e'
         JOIN pg_extension e ON e.oid = d.refobjid WHERE e.extname IN ('btree_gist', 'citext') GROUP BY 1 ORDER BY 1`,
      );
      expect(medida.map((m) => m.extname)).toEqual(["btree_gist", "citext"]);
      for (const m of medida) {
        expect(m.n, m.extname).toBeGreaterThan(20);
        expect(m.definidores, `${m.extname}: funciones SECURITY DEFINER`).toBe(0);
      }

      const DEFINIDOR = "CREATE FUNCTION public.zz_lavada_ficticia() RETURNS integer LANGUAGE sql SECURITY DEFINER AS 'SELECT 1'";
      const NORMAL = "CREATE FUNCTION public.zz_lavada_normal() RETURNS integer LANGUAGE sql AS 'SELECT 1'";
      const LAVAR = (f: string): string => `ALTER EXTENSION citext ADD FUNCTION public.${f}()`;
      // Control: propia (sin lavar) aborta por la lista y por SECURITY DEFINER.
      expect(rojo(await probar(tx, COMO_DUENO(DEFINIDOR))).sobran).toEqual([
        "función zz_lavada_ficticia() fuera de la lista del guardián del esquema",
        "función zz_lavada_ficticia() con SECURITY DEFINER",
      ]);

      // Lavada como de extensión (el superusuario de la conexión puede): ya no está en la lista ni se le mira el dueño, pero SECURITY DEFINER sigue abortando.
      const lavada = rojo(await probar(tx, [...COMO_DUENO(DEFINIDOR), LAVAR("zz_lavada_ficticia")]));
      expect(lavada.sobran).toEqual(["función de extensión zz_lavada_ficticia() con SECURITY DEFINER"]);
      expect(lavada.faltan).toEqual([]);
      // Con EXECUTE a PUBLIC (exento en las de extensión) igual: solo el definidor. Con EXECUTE a un rol, también ese EXECUTE.
      const conPublic = rojo(await probar(tx, [...COMO_DUENO(DEFINIDOR, "GRANT EXECUTE ON FUNCTION public.zz_lavada_ficticia() TO PUBLIC"), LAVAR("zz_lavada_ficticia")]));
      expect(conPublic.sobran).toEqual(["función de extensión zz_lavada_ficticia() con SECURITY DEFINER"]);
      const conRol = rojo(await probar(tx, [...COMO_DUENO(DEFINIDOR), "GRANT EXECUTE ON FUNCTION public.zz_lavada_ficticia() TO inv_app", LAVAR("zz_lavada_ficticia")]));
      expect(conRol.sobran).toEqual(["función de extensión zz_lavada_ficticia() con SECURITY DEFINER", "inv_app EXECUTE en función de extensión zz_lavada_ficticia()"]);

      // El dueño de la función sin ser dueño de la extensión no puede lavarla: el error real de PostgreSQL.
      await tx.$executeRawUnsafe("SAVEPOINT intento");
      await tx.$executeRawUnsafe("SET LOCAL ROLE inv_dueno");
      await tx.$executeRawUnsafe(DEFINIDOR);
      await expect(tx.$executeRawUnsafe(LAVAR("zz_lavada_ficticia"))).rejects.toThrow(/must be owner of extension citext/);
      await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT intento");
      await tx.$executeRawUnsafe("RELEASE SAVEPOINT intento");
      // Pero si inv_dueno fuera el dueño de la extensión (se simula en el catálogo, en la transacción que se deshace; en producción NO está medido), sí puede, y la matriz lo ve.
      const dueno = await probar(tx, ["UPDATE pg_extension SET extowner = 'inv_dueno'::regrole WHERE extname = 'citext'", ...COMO_DUENO(DEFINIDOR, LAVAR("zz_lavada_ficticia"))]);
      expect(rojo(dueno).sobran).toEqual(["función de extensión zz_lavada_ficticia() con SECURITY DEFINER"]);

      // Limitación residual, documentada: una función lavada que NO es definidora queda exenta de lista, dueño y EXECUTE (PUBLIC o inv_dueno) y la matriz pasa.
      expect(await probar(tx, [...COMO_DUENO(NORMAL, "GRANT EXECUTE ON FUNCTION public.zz_lavada_normal() TO PUBLIC"), LAVAR("zz_lavada_normal")])).toEqual(SIN_ERROR);
      expect(await probar(tx, [...COMO_DUENO(NORMAL), "ALTER FUNCTION public.zz_lavada_normal() OWNER TO inv_app", LAVAR("zz_lavada_normal")])).toEqual(SIN_ERROR);
      // Sin lavar, la misma función sí aborta (el control mide algo).
      expect(rojo(await probar(tx, COMO_DUENO(NORMAL))).sobran).toEqual(["función zz_lavada_normal() fuera de la lista del guardián del esquema"]);
    });
  });

  it("(ab) L-1: PUBLIC con GRANT OPTION (solo por el catálogo) u otorgado por otro rol sobre un disparador sí se ve; el PUBLIC simple de inv_dueno no", async () => {
    await enRollback(db, async (tx) => {
      expect(await probar(tx, [`GRANT EXECUTE ON FUNCTION ${FUNCION} TO PUBLIC`])).toEqual(SIN_ERROR);
      // GRANT … TO PUBLIC WITH GRANT OPTION no existe en PostgreSQL («grant options can only be granted to roles», medido): el ACL se siembra con un UPDATE del catálogo
      // (superusuario, en la transacción que se deshace) para medir que la matriz lo vería si algún día existiera.
      const sembrar = `UPDATE pg_proc SET proacl = ARRAY['=X*/inv_dueno', 'inv_dueno=X/inv_dueno']::aclitem[] WHERE oid = '${FUNCION}'::regprocedure`;
      await tx.$executeRawUnsafe("SAVEPOINT grant_public");
      await expect(tx.$executeRawUnsafe(`GRANT EXECUTE ON FUNCTION ${FUNCION} TO PUBLIC WITH GRANT OPTION`)).rejects.toThrow(/grant options can only be granted to roles/);
      await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT grant_public");
      await tx.$executeRawUnsafe("RELEASE SAVEPOINT grant_public");
      const opcion = rojo(await probar(tx, [sembrar]));
      expect(opcion.sobran).toEqual([`PUBLIC EXECUTE en función ${FIRMA}`, `PUBLIC EXECUTE en función ${FIRMA} con GRANT OPTION`]);
      const otorgante = rojo(
        await probar(tx, [`GRANT EXECUTE ON FUNCTION ${FUNCION} TO inv_app WITH GRANT OPTION`, "SET LOCAL ROLE inv_app", `GRANT EXECUTE ON FUNCTION ${FUNCION} TO PUBLIC`, "RESET ROLE"]),
      );
      expect(otorgante.sobran).toContain(`PUBLIC EXECUTE en función ${FIRMA} otorgado por inv_app (se espera inv_dueno)`);
    });
  });

  it("(ac) N-5: los nombres con mayúsculas, espacios o saltos de línea salen entre comillas (quote_ident) en esquema ajeno, función, dueño, grantee y otorgante", async () => {
    await enRollback(db, async (tx) => {
      const esquema = rojo(await probar(tx, ['CREATE SCHEMA "Zz Ajeno Ficticio"']));
      expect(esquema.sobran).toEqual(['esquema ajeno: "Zz Ajeno Ficticio"']);
      const conSalto = rojo(await probar(tx, ['CREATE SCHEMA "zz_falso\ninea"']));
      expect(conSalto.sobran).toEqual(['esquema ajeno: "zz_falso\ninea"']);

      const funcion = rojo(await probar(tx, COMO_DUENO(`CREATE FUNCTION public."Zz Función"() RETURNS integer LANGUAGE sql AS 'SELECT 1'`)));
      expect(funcion.sobran).toEqual(['función "Zz Función"() fuera de la lista del guardián del esquema']);
      const conExecute = rojo(await probar(tx, [...COMO_DUENO(`CREATE FUNCTION public."Zz Función"() RETURNS integer LANGUAGE sql AS 'SELECT 1'`), 'GRANT EXECUTE ON FUNCTION public."Zz Función"() TO inv_app']));
      expect(conExecute.sobran).toEqual(['función "Zz Función"() fuera de la lista del guardián del esquema', 'inv_app EXECUTE en función "Zz Función"()']);

      const dueno = rojo(await probar(tx, ['CREATE ROLE "Zz Dueño" NOLOGIN', `ALTER FUNCTION ${FUNCION} OWNER TO "Zz Dueño"`]));
      expect(dueno.sobran).toContain(`dueño de la función ${FIRMA}: "Zz Dueño" (se espera inv_dueno)`);
      expect(dueno.sobran).toContain(`"Zz Dueño" EXECUTE en función ${FIRMA}`);

      const grantee = rojo(await probar(tx, ['CREATE ROLE "Zz Rol" NOLOGIN', `GRANT EXECUTE ON FUNCTION ${FUNCION} TO "Zz Rol" WITH GRANT OPTION`, `GRANT EXECUTE ON FUNCTION ${FUNCION} TO PUBLIC`]));
      expect(grantee.sobran).toEqual([`"Zz Rol" EXECUTE en función ${FIRMA}`, `"Zz Rol" EXECUTE en función ${FIRMA} con GRANT OPTION`]);
      const otorgante = rojo(
        await probar(tx, ['CREATE ROLE "Zz Otorga" NOLOGIN', 'GRANT USAGE ON SCHEMA public TO "Zz Otorga"', `GRANT EXECUTE ON FUNCTION ${FUNCION} TO "Zz Otorga" WITH GRANT OPTION`, 'SET LOCAL ROLE "Zz Otorga"', `GRANT EXECUTE ON FUNCTION ${FUNCION} TO inv_lectura`, "RESET ROLE"]),
      );
      expect(otorgante.sobran).toContain(`inv_lectura EXECUTE en función ${FIRMA} otorgado por "Zz Otorga" (se espera inv_dueno)`);

      const base = rojo(await probar(tx, ['CREATE ROLE "Zz Base" NOLOGIN', enBase('GRANT CONNECT ON DATABASE %I TO "Zz Base"')]));
      expect(base.sobran).toEqual(['"Zz Base" CONNECT en la base (rol desconocido)']);
      const duenoBase = rojo(await probar(tx, ['CREATE ROLE "Zz Dueño Base" NOLOGIN', enBase('ALTER DATABASE %I OWNER TO "Zz Dueño Base"')]));
      expect(duenoBase.sobran).toContain('dueño de la base: "Zz Dueño Base" (se espera inv_dueno)');
    });
  });

  it("(ad) las consultas de extensiones del encabezado corren en READ ONLY y dan el resumen (btree_gist, citext, con su dueño, su esquema y sus funciones) y el detalle por función", async () => {
    await enRollback(db, async (tx) => {
      const [resumen, detalle, ...demas] = consultasDeExtensiones();
      expect(demas).toEqual([]);
      expect(resumen).toBeDefined();
      expect(detalle).toBeDefined();
      await tx.$executeRawUnsafe("SAVEPOINT consultas");
      await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
      const filas = await tx.$queryRawUnsafe<{ extname: string; extowner: string; esquema: string; funciones: number; definidores: number }[]>(resumen!);
      const porNombre = Object.fromEntries(filas.map((f) => [f.extname, f]));
      expect(Object.keys(porNombre).sort()).toEqual(["btree_gist", "citext", "plpgsql"]);
      for (const nombre of ["btree_gist", "citext"]) {
        expect(porNombre[nombre]!.esquema, nombre).toBe("public");
        expect(Number(porNombre[nombre]!.funciones), nombre).toBeGreaterThan(20);
        expect(Number(porNombre[nombre]!.definidores), nombre).toBe(0);
        expect(porNombre[nombre]!.extowner, nombre).toEqual(expect.any(String));
      }
      expect(porNombre.plpgsql!.esquema).toBe("pg_catalog");
      const det = await tx.$queryRawUnsafe<{ extname: string; proname: string; firma: string; dueno: string; prosecdef: boolean; proacl: string | null }[]>(detalle!);
      expect(det.length).toBe(filas.reduce((n, f) => n + Number(f.funciones), 0));
      expect(det.some((f) => f.extname === "citext" && f.proname === "citext_hash" && f.firma === "citext")).toBe(true);
      expect(det.every((f) => typeof f.dueno === "string" && typeof f.prosecdef === "boolean")).toBe(true);
      await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT consultas");
      await tx.$executeRawUnsafe("RELEASE SAVEPOINT consultas");
      // Una función lavada aparece en el detalle: es lo que el Líder mira junto con la matriz.
      await tx.$executeRawUnsafe("SAVEPOINT lavada");
      await tx.$executeRawUnsafe("CREATE FUNCTION public.zz_lavada_ficticia() RETURNS integer LANGUAGE sql SECURITY DEFINER AS 'SELECT 1'");
      await tx.$executeRawUnsafe("ALTER EXTENSION citext ADD FUNCTION public.zz_lavada_ficticia()");
      const lavada = (await tx.$queryRawUnsafe<{ extname: string; proname: string; prosecdef: boolean }[]>(detalle!)).filter((f) => f.proname === "zz_lavada_ficticia");
      expect(lavada).toEqual([expect.objectContaining({ extname: "citext", prosecdef: true })]);
      const res2 = (await tx.$queryRawUnsafe<{ extname: string; definidores: number }[]>(resumen!)).find((f) => f.extname === "citext");
      expect(Number(res2!.definidores)).toBe(1);
      await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT lavada");
      await tx.$executeRawUnsafe("RELEASE SAVEPOINT lavada");
    });
  });

  it("(x) la base: CREATE, TEMP o CONNECT de más, a un rol o a PUBLIC, GRANT OPTION, CONNECT de menos y dueño ajeno sobran o faltan; lo sano pasa", async () => {
    await enRollback(db, async (tx) => {
      // Medición de lo sano (preludio de producción): dueño inv_dueno y CONNECT a los cinco que se conectan; nada más. inv_lectura no tiene CONNECT.
      const acl = await tx.$queryRawUnsafe<{ dueno: string; acl: string }[]>(
        "SELECT datdba::regrole::text AS dueno, datacl::text AS acl FROM pg_database WHERE datname = current_database()",
      );
      expect(acl[0]!.dueno).toBe("inv_dueno");
      expect(acl[0]!.acl).toBe("{inv_dueno=CTc/inv_dueno,inv_app=c/inv_dueno,inv_precios=c/inv_dueno,inv_ia=c/inv_dueno,inv_alertas=c/inv_dueno,inv_respaldo=c/inv_dueno}");
      expect(await probar(tx)).toEqual({ error: null, codigo: null });

      const de_mas: [string, string][] = [
        ["GRANT CREATE ON DATABASE %I TO inv_app", "inv_app CREATE en la base"],
        ["GRANT TEMP ON DATABASE %I TO inv_app", "inv_app TEMPORARY en la base"],
        ["GRANT CREATE ON DATABASE %I TO inv_respaldo", "inv_respaldo CREATE en la base"],
        ["GRANT CONNECT ON DATABASE %I TO inv_lectura", "inv_lectura CONNECT en la base"],
        ["GRANT CONNECT ON DATABASE %I TO PUBLIC", "PUBLIC CONNECT en la base"],
        ["GRANT TEMP ON DATABASE %I TO PUBLIC", "PUBLIC TEMPORARY en la base"],
        ["GRANT CREATE ON DATABASE %I TO PUBLIC", "PUBLIC CREATE en la base"],
        ["GRANT CONNECT ON DATABASE %I TO inv_app WITH GRANT OPTION", "inv_app CONNECT en la base con GRANT OPTION"],
      ];
      for (const [romper, sobra] of de_mas) {
        const r = rojo(await probar(tx, [enBase(romper)]));
        // El de GRANT OPTION es el CONNECT esperado, pero delegable: sobra solo lo delegable; los demás son un privilegio nuevo.
        expect(r.sobran, romper).toEqual([sobra]);
        expect(r.faltan, romper).toEqual([]);
      }
      const todo = rojo(await probar(tx, [enBase("GRANT ALL ON DATABASE %I TO PUBLIC")]));
      expect(todo.sobran).toEqual(["PUBLIC CONNECT en la base", "PUBLIC CREATE en la base", "PUBLIC TEMPORARY en la base"]);

      const extrano = rojo(await probar(tx, ["CREATE ROLE inv_extrano NOLOGIN", enBase("GRANT CONNECT ON DATABASE %I TO inv_extrano")]));
      expect(extrano.sobran).toEqual(["inv_extrano CONNECT en la base (rol desconocido)"]);

      // De menos: el CONNECT de cada uno de los cinco roles que se conectan.
      for (const rol of ["inv_app", "inv_precios", "inv_ia", "inv_alertas", "inv_respaldo"]) {
        const r = rojo(await probar(tx, [enBase(`REVOKE CONNECT ON DATABASE %I FROM ${rol}`)]));
        expect(r.faltan, rol).toEqual([`${rol} CONNECT en la base`]);
        expect(r.sobran, rol).toEqual([]);
      }

      // Otorgante que no es inv_dueno: inv_app, con la opción, le da CREATE a inv_lectura.
      const otorgante = rojo(
        await probar(tx, [enBase("GRANT CREATE ON DATABASE %I TO inv_app WITH GRANT OPTION"), "SET LOCAL ROLE inv_app", enBase("GRANT CREATE ON DATABASE %I TO inv_lectura"), "RESET ROLE"]),
      );
      expect(otorgante.sobran).toContain("inv_lectura CREATE en la base otorgado por inv_app (se espera inv_dueno)");

      // El ACL nulo de la base es el de omisión (PUBLIC con CONNECT y TEMP; el dueño con todo): se lee como tal, no como «sin nada». GRANT y REVOKE no dejan el ACL nulo
      // (medido: queda una lista igual a la de omisión), así que se siembra con un UPDATE del catálogo, como superusuario y dentro de la transacción que se deshace.
      const restaurar = ["UPDATE pg_database SET datacl = NULL WHERE datname = current_database()"];
      const porOmision = rojo(await probar(tx, restaurar));
      expect(porOmision.sobran).toEqual(["PUBLIC CONNECT en la base", "PUBLIC TEMPORARY en la base"]);
      expect([...porOmision.faltan].sort()).toEqual(
        ["inv_alertas CONNECT en la base", "inv_app CONNECT en la base", "inv_ia CONNECT en la base", "inv_precios CONNECT en la base", "inv_respaldo CONNECT en la base"].sort(),
      );
    });
  });

  it("(y) el dueño de la base: otro que inv_dueno sobra; sin los roles opcionales la base sigue cuadrando", async () => {
    await enRollback(db, async (tx) => {
      const aInvApp = rojo(await probar(tx, [enBase("ALTER DATABASE %I OWNER TO inv_app")]));
      expect(aInvApp.sobran).toContain("dueño de la base: inv_app (se espera inv_dueno)");
      const aOtro = rojo(await probar(tx, ["CREATE ROLE inv_otro_dueno NOLOGIN", enBase("ALTER DATABASE %I OWNER TO inv_otro_dueno")]));
      expect(aOtro.sobran).toContain("dueño de la base: inv_otro_dueno (se espera inv_dueno)");
      // Sin un rol opcional (DROP OWNED le quita su CONNECT a la base) no falta ni sobra nada.
      for (const rol of ["inv_precios", "inv_ia", "inv_alertas", "inv_respaldo"]) {
        expect(await probar(tx, [`DROP OWNED BY ${rol}`, `DROP ROLE ${rol}`]), rol).toEqual({ error: null, codigo: null });
      }
    });
  });

  it("(z) esquemas: uno distinto de public sobra (aunque se llame como un rol, el truco de «$user»); los del sistema y los temporales no", async () => {
    await enRollback(db, async (tx) => {
      // Lo sano: solo los del sistema, public y algún temporal de una sesión (pg_temp_N, pg_toast_temp_N).
      const hay = await tx.$queryRawUnsafe<{ nspname: string }[]>("SELECT nspname::text AS nspname FROM pg_namespace ORDER BY 1");
      const raros = hay.map((f) => f.nspname).filter((n) => !["public", "pg_catalog", "information_schema", "pg_toast"].includes(n) && !/^pg_(toast_)?temp_\d+$/.test(n));
      expect(raros).toEqual([]);

      const extra = rojo(await probar(tx, ["CREATE SCHEMA zz_extra_ficticio"]));
      expect(extra.sobran).toEqual(["esquema ajeno: zz_extra_ficticio"]);
      expect(extra.faltan).toEqual([]);
      const comoRol = rojo(await probar(tx, ["CREATE SCHEMA inv_dueno AUTHORIZATION inv_app"]));
      expect(comoRol.sobran).toEqual(["esquema ajeno: inv_dueno"]);
      const conTabla = rojo(await probar(tx, ["CREATE SCHEMA zz_extra_ficticio", "CREATE TABLE zz_extra_ficticio.t (a integer)", "GRANT USAGE ON SCHEMA zz_extra_ficticio TO inv_app"]));
      expect(conTabla.sobran).toEqual(["esquema ajeno: zz_extra_ficticio"]);
      const dos = rojo(await probar(tx, ["CREATE SCHEMA zz_b_ficticio", "CREATE SCHEMA zz_a_ficticio"]));
      expect(dos.sobran).toEqual(["esquema ajeno: zz_a_ficticio", "esquema ajeno: zz_b_ficticio"]);

      // Control negativo: una tabla temporal crea pg_temp_N (y pg_toast_temp_N con una columna text): no son «esquemas ajenos». La tabla se crea FUERA del SAVEPOINT de `probar`
      // (que la deshace con el resto): en una base nueva, como la del CI, ese esquema nace dentro de esta transacción y un ROLLBACK TO SAVEPOINT se lo lleva (en una base ya usada
      // quedan pg_temp_N de sesiones anteriores, y por eso la comprobación pasaba en local sin probar nada). Aquí se exige que el esquema exista de verdad y que la matriz lo deje pasar.
      await tx.$executeRawUnsafe("CREATE TEMP TABLE zz_temporal_ficticia (a text)");
      const temporales = await tx.$queryRawUnsafe<{ n: number }[]>("SELECT count(*)::int AS n FROM pg_namespace WHERE oid = pg_my_temp_schema() AND nspname LIKE 'pg\\_temp\\_%'");
      expect(temporales[0]!.n).toBeGreaterThan(0);
      expect(await probar(tx, [])).toEqual({ error: null, codigo: null });
    });
  });
});
