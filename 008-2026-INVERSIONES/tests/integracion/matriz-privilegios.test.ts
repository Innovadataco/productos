// Matriz-candado de privilegios (scripts/verificar-privilegios.sql) contra el catálogo REAL de PostgreSQL (T4). Las pruebas de unidad (tests/unit/produccion/
// verificar-privilegios.test.ts) solo ven TEXTO; aquí se arma lo que arma el migrador (los roles de crear-roles-prod.sql y .sh, el dueño inv_dueno y
// docker/migrador/privilegios.sql) y se rompe de a una cosa para ver que la matriz la nombra, o que deja pasar lo que debe dejar pasar.
//
// Base: SOLO *_test. Todo dentro de BEGIN … ROLLBACK (CREATE ROLE, ALTER … OWNER, GRANT y REVOKE son transaccionales): no queda ni un rol, ni un permiso, ni una
// ACL (cada caso compara pg_roles, pg_auth_members, pg_db_role_setting, la base y las ACL de public antes y después). Cada `it` es UNA transacción con su
// preludio; dentro, cada ruptura va en un SAVEPOINT que se deshace. La matriz corre como la corre el migrador: rol inv_dueno, dentro de SET TRANSACTION READ ONLY.
// Se afirman SUBCADENAS y elementos de las listas «Sobran» y «Faltan», no el texto entero del encabezado. Solo nombres ficticios.
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { enRollback, listas, MATRIZ, matrizConAvisoComoError, probar, type Resultado } from "./apoyo/matriz-privilegios";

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
      expect(cifras![3]).toBe("6");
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
      // Una secuencia que crea inv_dueno sí cuadra (el comodín '*secuencias' y los privilegios por omisión).
      expect(await probar(tx, ["SET LOCAL ROLE inv_dueno", "CREATE SEQUENCE public.suelta_legitima", "RESET ROLE"])).toEqual({ error: null, codigo: null });

      // El esquema public con otro dueño.
      const esquema = rojo(await probar(tx, ["ALTER SCHEMA public OWNER TO inv_app"]));
      expect(esquema.sobran).toContain("dueño del esquema public: inv_app (se espera inv_dueno)");
    });
  });

  it("(k) rol opcional ausente: sin él la matriz pasa y su nombre no sale en ningún mensaje", async () => {
    await enRollback(db, async (tx) => {
      for (const rol of ["inv_precios", "inv_ia", "inv_alertas", "inv_lectura"]) {
        const quitar = [`DROP OWNED BY ${rol}`, `DROP ROLE ${rol}`];
        expect(await probar(tx, quitar), `sin ${rol}`).toEqual({ error: null, codigo: null });
        const aviso = await probar(tx, quitar, { matriz: matrizConAvisoComoError() });
        expect(aviso.error, `sin ${rol}`).toContain("ninguno de más, en 5 roles conocidos");
        expect(aviso.error, `sin ${rol}`).not.toContain(rol);
      }
      const todos = ["inv_precios", "inv_ia", "inv_alertas", "inv_lectura"].flatMap((rol) => [`DROP OWNED BY ${rol}`, `DROP ROLE ${rol}`]);
      const aviso = await probar(tx, todos, { matriz: matrizConAvisoComoError() });
      expect(aviso.error).toContain("ninguno de más, en 2 roles conocidos");
      expect(aviso.error).not.toMatch(/inv_(precios|ia|alertas|lectura)/);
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

  it("(n) membresías: GRANT pg_read_all_data TO inv_app sobra; también pg_write_all_data, y para un rol desconocido", async () => {
    await enRollback(db, async (tx) => {
      const lee = rojo(await probar(tx, ["GRANT pg_read_all_data TO inv_app"]));
      expect(lee.sobran).toEqual(["inv_app miembro de pg_read_all_data"]);
      expect(lee.faltan).toEqual([]);
      const escribe = rojo(await probar(tx, ["GRANT pg_write_all_data TO inv_lectura"]));
      expect(escribe.sobran).toEqual(["inv_lectura miembro de pg_write_all_data"]);
      const otro = rojo(await probar(tx, ["CREATE ROLE inv_curioso NOLOGIN", "GRANT pg_read_all_data TO inv_curioso"]));
      expect(otro.sobran).toEqual(["inv_curioso miembro de pg_read_all_data"]);
      // Una membresía en un rol que no es de datos (pg_monitor) no es asunto de la matriz.
      expect(await probar(tx, ["GRANT pg_monitor TO inv_app"])).toEqual({ error: null, codigo: null });
    });
  });

  // Hueco medido (no se afirma como bueno): la matriz NO ve una membresía en inv_dueno o entre roles inv_* (GRANT inv_dueno TO inv_app pasa), ni atributos del rol
  // (ALTER ROLE inv_app SUPERUSER pasa), ni pg_execute_server_program/pg_read_server_files, ni EXECUTE de funciones. Se deja anotado; el SQL no se toca aquí.
  it.todo("membresías en inv_dueno o entre roles inv_*, y atributos de los roles, hoy pasan sin aviso");

  it("(o) inv_respaldo (hoy sin privilegios en este árbol): creado vacío pasa; con cualquier ACL o membresía, en cualquier sentido, sobra", async () => {
    await enRollback(db, async (tx) => {
      const crear = "CREATE ROLE inv_respaldo NOLOGIN";
      expect(await probar(tx, [crear])).toEqual({ error: null, codigo: null });
      const tabla = rojo(await probar(tx, [crear, "GRANT SELECT ON orden TO inv_respaldo"]));
      expect(tabla.sobran.join(" | ")).toContain("inv_respaldo SELECT en orden");
      const columna = rojo(await probar(tx, [crear, 'GRANT SELECT ("claveHash") ON usuario TO inv_respaldo']));
      expect(columna.sobran.join(" | ")).toContain('inv_respaldo SELECT ("claveHash") en usuario');
      const esquema = rojo(await probar(tx, [crear, "GRANT USAGE ON SCHEMA public TO inv_respaldo"]));
      expect(esquema.sobran.join(" | ")).toContain("inv_respaldo USAGE en esquema public");
      const miembro = rojo(await probar(tx, [crear, "GRANT inv_respaldo TO inv_app"]));
      expect(miembro.sobran).toContain("inv_app miembro de inv_respaldo");
      const alReves = rojo(await probar(tx, [crear, "GRANT inv_lectura TO inv_respaldo"]));
      expect(alReves.sobran).toContain("inv_respaldo miembro de inv_lectura");
      const datos = rojo(await probar(tx, [crear, "GRANT pg_read_all_data TO inv_respaldo"]));
      expect(datos.sobran).toContain("inv_respaldo miembro de pg_read_all_data");
    });
  });
});
