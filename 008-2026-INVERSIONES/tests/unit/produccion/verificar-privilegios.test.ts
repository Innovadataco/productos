// Matriz-candado de privilegios (scripts/verificar-privilegios.sql): lo que PostgreSQL le da de verdad a cada rol sobre las tablas, columnas y
// secuencias de public y sobre el esquema public mismo, contra lo que debe tener. Lo corre el migrador, de solo lectura. Estas pruebas solo ven TEXTO;
// la lectura del catálogo real la prueban tests/integracion y la corrida contra PostgreSQL de la entrega.
//   T1  los roles del SQL son los que crean crear-roles-prod.sql y crear-roles-prod.sh;
//   T2  la matriz esperada es EXACTAMENTE lo que dan los GRANT de docker/migrador/privilegios.sql y de crear-roles-prod.sql/.sh (en los dos sentidos);
//   T3  el SQL es de solo lectura, de un solo bloque, sin lo que escribe, y su encabezado dice qué queda fuera y por qué.
import { describe, expect, it } from "vitest";
import { leer008 } from "./falsos";
import { claveDeFila, diferencias, ESQUEMA, filasDeLaMatriz, grantsDe, listaPlana, SECUENCIAS, sinComentarios, TABLAS } from "./matriz-privilegios";
import { rolesCreados } from "./roles-creados";

const RUTA = "scripts/verificar-privilegios.sql";
const matriz = leer008(RUTA);
const crearSql = leer008("scripts/crear-roles-prod.sql");
const crearSh = leer008("scripts/crear-roles-prod.sh");
const privilegios = leer008("docker/migrador/privilegios.sql");
const guardianEsquema = leer008("scripts/verificar-esquema.sql");

/** El código del SQL: sin comentarios y sin literales de texto (lo que de verdad se ejecuta). */
const codigoDe = (sql: string): string => sinComentarios(sql).replace(/'(?:[^']|'')*'/g, "''");

// ───────────────────────────── T1 · roles ─────────────────────────────
describe("verificar-privilegios.sql · T1 los roles son los de crear-roles-prod", () => {
  const conocidos = (sql: string) => listaPlana(sql, "roles_conocidos");
  const obligatorios = (sql: string) => listaPlana(sql, "roles_obligatorios");
  const ordenados = (xs: readonly string[]) => [...xs].sort();

  it("roles_conocidos: justo los seis que crean crear-roles-prod.sql y crear-roles-prod.sh, sin repetidos", () => {
    const creados = rolesCreados(crearSql, crearSh);
    expect(creados).toHaveLength(6);
    expect(new Set(conocidos(matriz)).size).toBe(conocidos(matriz).length);
    expect(ordenados(conocidos(matriz))).toEqual(ordenados(creados));
  });

  it("roles_obligatorios: justo los que crea crear-roles-prod.sql (inv_dueno e inv_app); los otros cuatro, los del .sh, son opcionales", () => {
    expect(ordenados(obligatorios(matriz))).toEqual(ordenados(rolesCreados(crearSql, "")));
    expect(ordenados(obligatorios(matriz))).toEqual(["inv_app", "inv_dueno"]);
    const opcionales = conocidos(matriz).filter((r) => !obligatorios(matriz).includes(r));
    expect(ordenados(opcionales)).toEqual(ordenados(rolesCreados("", crearSh)));
    expect(opcionales).toHaveLength(4);
  });

  it("roles_sin_privilegios (inv_respaldo): no es un rol conocido ni lo crea ningún script del árbol", () => {
    expect(listaPlana(matriz, "roles_sin_privilegios")).toEqual(["inv_respaldo"]);
    expect(conocidos(matriz)).not.toContain("inv_respaldo");
    expect(rolesCreados(crearSql, crearSh)).not.toContain("inv_respaldo");
  });

  it("los roles de las membresías vigiladas son los dos de lectura y escritura de todos los datos", () => {
    expect(listaPlana(matriz, "roles_de_datos")).toEqual(["pg_read_all_data", "pg_write_all_data"]);
  });

  it("todo nombre inv_* entre comillas del SQL (fuera de comentarios) es un rol conocido o el de inv_respaldo (un nombre mal escrito dejaría su comparación sin efecto)", () => {
    const permitidos = [...conocidos(matriz), ...listaPlana(matriz, "roles_sin_privilegios")];
    const nombres = [...sinComentarios(matriz).matchAll(/'(inv_[A-Za-z0-9_]*)'/g)].map((m) => m[1]!);
    expect(nombres.length).toBeGreaterThan(0);
    expect(nombres.filter((n) => !permitidos.includes(n))).toEqual([]);
  });

  it("toda fila de la matriz es de un rol conocido que no es el dueño (el dueño no tiene filas: es el dueño)", () => {
    const roles = new Set(filasDeLaMatriz(matriz).map((f) => f[0]!));
    for (const r of roles) expect(conocidos(matriz)).toContain(r);
    expect(roles.has("inv_dueno")).toBe(false);
    expect([...roles].sort()).toEqual(["inv_alertas", "inv_app", "inv_ia", "inv_lectura", "inv_precios"]);
  });

  it("control positivo: un rol nuevo en el SQL, en la lista, en una comparación o en una fila de la matriz, hace fallar las pruebas anteriores", () => {
    const conNuevo = matriz.replace(/(roles_conocidos\s+text\[\]\s*:=\s*ARRAY\[)/, "$1'inv_nuevo', ");
    expect(conNuevo).not.toBe(matriz);
    expect(ordenados(conocidos(conNuevo))).not.toEqual(ordenados(rolesCreados(crearSql, crearSh)));
    // Un rol creado por un script que el SQL no conoce también descuadra.
    expect(ordenados(conocidos(matriz))).not.toEqual(ordenados(rolesCreados(crearSql, `${crearSh}\n  CREATE ROLE inv_nuevo NOLOGIN;`)));
    // Un nombre mal escrito en una comparación.
    const malEscrito = matriz.replace(/<> 'inv_dueno'/, "<> 'inv_duenio'");
    expect(malEscrito).not.toBe(matriz);
    const permitidos = [...conocidos(matriz), ...listaPlana(matriz, "roles_sin_privilegios")];
    expect([...sinComentarios(malEscrito).matchAll(/'(inv_[A-Za-z0-9_]*)'/g)].map((m) => m[1]!).filter((n) => !permitidos.includes(n))).toEqual(["inv_duenio"]);
    // Una fila de un rol inventado.
    const conFila = matriz.replace(/(esperada\s+text\[\]\s*:=\s*ARRAY\[)/, "$1['inv_zz', 'usuario', '', 'SELECT'], ");
    expect(conFila).not.toBe(matriz);
    expect(filasDeLaMatriz(conFila).map((f) => f[0]!).filter((r) => !permitidos.includes(r))).toEqual(["inv_zz"]);
  });
});

// ───────────────────────────── T2 · equivalencia matriz ↔ GRANT ─────────────────────────────
describe("verificar-privilegios.sql · T2 la matriz es exactamente lo que dan los GRANT (en los dos sentidos)", () => {
  /** Lo que dan los GRANT: privilegios.sql (tablas, columnas, secuencias y esquema) y los GRANT al esquema de crear-roles-prod.sql/.sh. */
  function derivadas(priv: string, sql: string, sh: string): { filas: string[]; sinInterpretar: string[] } {
    const deRoles = [grantsDe(sql), grantsDe(sh)];
    const dePriv = grantsDe(priv);
    return {
      filas: [...new Set([...dePriv.filas, ...deRoles.flatMap((g) => g.filas)])],
      sinInterpretar: [...dePriv.sinInterpretar, ...deRoles.flatMap((g) => g.sinInterpretar)],
    };
  }
  /** Lo único que crear-roles-prod.sql/.sh dan y que NO es del esquema (la matriz no lo vigila: base y pg_default_acl quedan fuera). */
  const FUERA_DE_ALCANCE = [/^GRANT CONNECT ON DATABASE /, /^GRANT SELECT ON TABLES TO inv_app;/, /^GRANT USAGE ON SEQUENCES TO inv_app;/];
  const enMatriz = (sql: string) => filasDeLaMatriz(sql).map(claveDeFila);

  it("cada fila tiene cuatro campos, sin repetidos, con un privilegio permitido", () => {
    const filas = filasDeLaMatriz(matriz);
    expect(filas.length).toBeGreaterThan(100);
    for (const f of filas) expect(f).toHaveLength(4);
    expect(new Set(filas.map(claveDeFila)).size).toBe(filas.length);
    for (const f of filas) expect(["SELECT", "INSERT", "UPDATE", "DELETE", "USAGE"]).toContain(f[3]);
  });

  it("los comodines son solo de inv_app (SELECT en '*tablas', USAGE en '*secuencias') y '*esquema' solo da USAGE; ninguna fila es de PUBLIC", () => {
    for (const [rol, objeto, columna, privilegio] of filasDeLaMatriz(matriz)) {
      if (objeto === TABLAS) expect([rol, columna, privilegio]).toEqual(["inv_app", "", "SELECT"]);
      if (objeto === SECUENCIAS) expect([rol, columna, privilegio]).toEqual(["inv_app", "", "USAGE"]);
      if (objeto === ESQUEMA) expect([columna, privilegio]).toEqual(["", "USAGE"]);
      expect(rol).not.toMatch(/public/i);
    }
  });

  it("los objetos con nombre propio son tablas de la lista del guardián del esquema (ninguna escrita mal ni inventada)", () => {
    const tablas = [...(/\btablas\s+text\[\]\s*:=\s*ARRAY\[([\s\S]*?)\];/.exec(sinComentarios(guardianEsquema))?.[1] ?? "").matchAll(/'([^']*)'/g)].map((m) => m[1]!);
    expect(tablas.length).toBeGreaterThan(20);
    const propios = new Set(filasDeLaMatriz(matriz).map((f) => f[1]!).filter((o) => ![TABLAS, SECUENCIAS, ESQUEMA].includes(o)));
    expect([...propios].filter((o) => !tablas.includes(o))).toEqual([]);
  });

  it("la matriz y los GRANT dan las mismas filas, en los dos sentidos", () => {
    const { filas, sinInterpretar } = derivadas(privilegios, crearSql, crearSh);
    expect(filas.length).toBeGreaterThan(100);
    expect(sinInterpretar.filter((s) => !FUERA_DE_ALCANCE.some((re) => re.test(s)))).toEqual([]);
    expect(diferencias(enMatriz(matriz), filas)).toEqual({ soloEnA: [], soloEnB: [] });
  });

  it("privilegios.sql no deja ningún GRANT sin interpretar, y los de crear-roles solo dejan base y pg_default_acl", () => {
    expect(grantsDe(privilegios).sinInterpretar).toEqual([]);
    const deRoles = [...grantsDe(crearSql).sinInterpretar, ...grantsDe(crearSh).sinInterpretar];
    expect(deRoles.length).toBeGreaterThan(0);
    expect(deRoles.filter((s) => !FUERA_DE_ALCANCE.some((re) => re.test(s)))).toEqual([]);
  });

  it("el esquema: PUBLIC sin nada (REVOKE ALL … FROM PUBLIC), dueño inv_dueno, y USAGE a los cinco roles de servicio (crear-roles-prod)", () => {
    const sinComent = sinComentarios(crearSql);
    expect(sinComent).toMatch(/REVOKE ALL ON SCHEMA public FROM PUBLIC;/);
    expect(sinComent).toMatch(/ALTER SCHEMA public OWNER TO inv_dueno;/);
    const delEsquema = filasDeLaMatriz(matriz).filter((f) => f[1] === ESQUEMA).map((f) => f[0]!);
    expect(delEsquema.sort()).toEqual(["inv_alertas", "inv_app", "inv_ia", "inv_lectura", "inv_precios"]);
    expect(codigoDe(matriz)).toMatch(/nspowner/);
  });

  it("el comodín '*tablas' deja fuera _prisma_migrations porque privilegios.sql le quita el SELECT a inv_app, y el SQL lo excluye igual", () => {
    const quitados = [...sinComentarios(privilegios).matchAll(/REVOKE\s+SELECT\s+ON\s+TABLE\s+public\.([A-Za-z0-9_]+)\s+FROM\s+inv_app;/g)].map((m) => m[1]);
    expect(quitados).toEqual(["_prisma_migrations"]);
    expect(sinComentarios(matriz)).toMatch(/relname\s*<>\s*'_prisma_migrations'/);
  });

  it("control positivo (GRANT cambiado en memoria): otro privilegio, otra columna, un GRANT de más o de menos, o uno que la forma no entiende, hacen fallar", () => {
    const base = enMatriz(matriz);
    const sinCambios = derivadas(privilegios, crearSql, crearSh).filas;
    expect(diferencias(base, sinCambios)).toEqual({ soloEnA: [], soloEnB: [] });
    const mutar = (viejo: string, nuevo: string): string => {
      expect(privilegios).toContain(viejo);
      return privilegios.replace(viejo, nuevo);
    };
    const casos: Record<string, string> = {
      "otro privilegio": mutar("GRANT INSERT ON TABLE public.intento_ingreso TO inv_app;", "GRANT UPDATE ON TABLE public.intento_ingreso TO inv_app;"),
      "otra columna": mutar('GRANT UPDATE ("usadoEn") ON TABLE public.token_acceso TO inv_app;', 'GRANT UPDATE ("usadoEn", "tokenHash") ON TABLE public.token_acceso TO inv_app;'),
      "otro destinatario": mutar("GRANT SELECT ON TABLE public.simulacion_guardada TO inv_lectura;", "GRANT SELECT ON TABLE public.simulacion_guardada TO inv_ia;"),
      "un GRANT de menos": mutar("    GRANT DELETE ON TABLE public.precio_negocio TO inv_precios;\n", ""),
      "un GRANT de más": `${privilegios}\nGRANT SELECT ("claveHash") ON TABLE public.usuario TO inv_ia;`,
    };
    for (const [nombre, texto] of Object.entries(casos)) {
      const d = diferencias(base, derivadas(texto, crearSql, crearSh).filas);
      expect(d.soloEnA.length + d.soloEnB.length, nombre).toBeGreaterThan(0);
    }
    // Un GRANT en una forma que no se entiende queda como «sin interpretar» y la prueba lo rechaza.
    expect(grantsDe(`${privilegios}\nGRANT ALL ON TABLE public.usuario TO inv_app;`).sinInterpretar).toHaveLength(1);
    // Un GRANT de CREATE al esquema en crear-roles-prod.sh (el que dejaría crear objetos) descuadra.
    const conCreate = derivadas(privilegios, crearSql, `${crearSh}\nGRANT CREATE ON SCHEMA public TO inv_lectura;`).filas;
    expect(diferencias(base, conCreate).soloEnB).toEqual([["inv_lectura", ESQUEMA, "", "CREATE"].join("|")]);
    // Un GRANT al esquema para PUBLIC también.
    const aPublic = derivadas(privilegios, `${crearSql}\nGRANT USAGE ON SCHEMA public TO PUBLIC;`, crearSh).filas;
    expect(diferencias(base, aPublic).soloEnB).toEqual([["PUBLIC", ESQUEMA, "", "USAGE"].join("|")]);
  });

  it("control positivo (matriz cambiada en memoria): una fila de menos, de más o con otro privilegio hace fallar", () => {
    const filas = filasDeLaMatriz(matriz);
    const primera = filas.find((f) => f[0] === "inv_ia" && f[2] !== "")!;
    const sinGrants = derivadas(privilegios, crearSql, crearSh).filas;
    const quitada = matriz.replace(new RegExp(`\\[\\s*'${primera[0]}',\\s*'${primera[1]}',\\s*'${primera[2]}',\\s*'${primera[3]}'\\s*\\],?`), "");
    expect(quitada).not.toBe(matriz);
    expect(diferencias(enMatriz(quitada), sinGrants).soloEnB).toEqual([claveDeFila(primera)]);
    const demas = matriz.replace(/(esperada\s+text\[\]\s*:=\s*ARRAY\[)/, "$1['inv_ia', 'usuario', 'claveHash', 'SELECT'], ");
    expect(diferencias(enMatriz(demas), sinGrants).soloEnA).toEqual(["inv_ia|usuario|claveHash|SELECT"]);
    const otro = matriz.replace(/(esperada\s+text\[\]\s*:=\s*ARRAY\[)/, "$1['inv_lectura', 'simulacion_guardada', '', 'INSERT'], ");
    expect(diferencias(enMatriz(otro), sinGrants).soloEnA).toEqual(["inv_lectura|simulacion_guardada||INSERT"]);
  });
});

// ───────────────────────────── T3 · candado de texto ─────────────────────────────
describe("verificar-privilegios.sql · T3 solo lectura, un solo bloque, encabezado y mensaje", () => {
  const ESCRITURA = /\b(CREATE|INSERT|UPDATE|DELETE|TRUNCATE|COPY|GRANT|REVOKE|ALTER|DROP|TEMP|TEMPORARY|SET|PERFORM|EXECUTE|VACUUM|LOCK|COMMENT|REASSIGN|SET_CONFIG)\b/i;
  const DEL_CATALOGO =
    /(?<!pg_catalog\.)\b(pg_class|pg_namespace|pg_attribute|pg_roles|pg_auth_members|pg_get_userbyid|aclexplode|format|quote_ident|cardinality|array_append|array_to_string)\b/;
  const MENSAJE = "RAISE EXCEPTION 'Matriz de privilegios: sobran % y faltan %. Sobran: %. Faltan: %'";

  /** Cada razón por la que el texto deja de ser de solo lectura, de un solo bloque o de catálogo calificado. */
  function violaciones(sql: string): string[] {
    const motivos: string[] = [];
    const sinComent = sinComentarios(sql);
    const codigo = codigoDe(sql);
    const bloques = sinComent.match(/\bDO\s+\$\$/g) ?? [];
    if (bloques.length !== 1) motivos.push(`bloques DO: ${bloques.length}`);
    if (!/^\s*DO\s+\$\$/.test(sinComent) || !/\$\$;\s*$/.test(sinComent)) motivos.push("hay algo fuera del bloque DO");
    for (const re of [/pg_authid/i, /pg_shadow/i, /rolpassword/i, /set_config/i]) if (re.test(sql)) motivos.push(`nombra ${re.source}`);
    const palabra = ESCRITURA.exec(codigo);
    if (palabra) motivos.push(`palabra de escritura: ${palabra[1]}`);
    const sinCalificar = DEL_CATALOGO.exec(codigo);
    if (sinCalificar) motivos.push(`catálogo sin pg_catalog.: ${sinCalificar[1]}`);
    if (!sinComent.includes(MENSAJE)) motivos.push("falta el RAISE EXCEPTION de la matriz");
    if (!/RAISE\s+NOTICE\s+'Matriz de privilegios: /.test(sinComent)) motivos.push("falta el RAISE NOTICE con los conteos");
    return motivos;
  }

  it("el archivo no tiene ninguna violación", () => {
    expect(violaciones(matriz)).toEqual([]);
  });

  it("un solo DO, sin nada fuera de él, que termina en $$;", () => {
    expect(sinComentarios(matriz).match(/\bDO\s+\$\$/g)).toHaveLength(1);
    expect(sinComentarios(matriz).trim()).toMatch(/^DO\s+\$\$[\s\S]*\$\$;$/);
  });

  it("no nombra pg_authid, pg_shadow, rolpassword ni set_config (ni siquiera en comentarios) y lee las membresías de pg_auth_members", () => {
    expect(matriz).not.toMatch(/pg_authid|pg_shadow|rolpassword|set_config/i);
    expect(codigoDe(matriz)).toMatch(/pg_catalog\.pg_auth_members/);
  });

  it("no usa ninguna palabra de escritura (CREATE, INSERT, UPDATE, DELETE, TRUNCATE, COPY, GRANT, REVOKE, ALTER, TEMP) fuera de comentarios y de literales", () => {
    expect(ESCRITURA.exec(codigoDe(matriz))).toBeNull();
  });

  it("todo el catálogo y las funciones del catálogo van calificados con pg_catalog", () => {
    expect(DEL_CATALOGO.exec(codigoDe(matriz))).toBeNull();
    expect(codigoDe(matriz)).toMatch(/pg_catalog\.aclexplode\(c\.relacl\)/);
    expect(codigoDe(matriz)).toMatch(/pg_catalog\.aclexplode\(t\.attacl\)/);
    expect(codigoDe(matriz)).toMatch(/pg_catalog\.aclexplode\(n\.nspacl\)/);
  });

  it("aborta con el RAISE EXCEPTION de la matriz y avisa con un RAISE NOTICE si todo cuadra", () => {
    expect(sinComentarios(matriz)).toContain(MENSAJE);
    expect(sinComentarios(matriz)).toMatch(/RAISE\s+NOTICE\s+'Matriz de privilegios: /);
  });

  it("cubre tablas, columnas, secuencias y esquema, y mira PUBLIC, is_grantable, otorgante y dueño", () => {
    const c = codigoDe(matriz);
    expect(sinComentarios(matriz)).toMatch(/relkind IN \('r', 'p', 'v', 'm', 'f', 'S'\)/);
    expect(sinComentarios(matriz)).toMatch(/a\.grantee = 0/);
    expect(c).toMatch(/is_grantable/);
    expect(c).toMatch(/a\.grantor/);
    expect(c).toMatch(/relowner/);
    expect(c).toMatch(/nspowner/);
    expect(c).toMatch(/attnum > 0/);
    expect(c).toMatch(/NOT t\.attisdropped/);
  });

  it("las membresías vigiladas: cualquier miembro de los dos roles de datos y toda membresía, en los dos sentidos, de un rol sin privilegios", () => {
    const c = codigoDe(matriz);
    expect(c).toMatch(/pg_catalog\.pg_get_userbyid\(m\.roleid\) = ANY \(roles_de_datos\)/);
    expect(c).toMatch(/pg_catalog\.pg_get_userbyid\(m\.roleid\) = ANY \(roles_sin_privilegios\)/);
    expect(c).toMatch(/pg_catalog\.pg_get_userbyid\(m\.member\) = ANY \(roles_sin_privilegios\)/);
    // Sin filtrar a los roles conocidos: un miembro desconocido también cuenta.
    expect(c).not.toMatch(/m\.member\) = ANY \(roles_conocidos\)/);
  });

  it("el encabezado dice qué queda FUERA (la base y pg_default_acl, no el esquema) y por qué, y qué entra", () => {
    const encabezado = matriz.slice(0, matriz.search(/^DO\s+\$\$/m));
    expect(encabezado.length).toBeGreaterThan(200);
    expect(encabezado.split("\n").every((l) => l === "" || l.startsWith("--"))).toBe(true);
    const parrafos = encabezado.split(/\n--\s*\n/).map((p) => p.replace(/^--\s?/gm, "").replace(/\s+/g, " "));
    const fuera = parrafos.find((p) => /\bFUERA\b/.test(p));
    expect(fuera).toBeDefined();
    expect(fuera).toMatch(/pg_default_acl/);
    expect(fuera).toMatch(/\bCONNECT\b/);
    expect(fuera).toMatch(/\bTEMP\b/);
    expect(fuera).toMatch(/crear-roles-prod\.sql/);
    expect(fuera).toMatch(/crear-roles-prod\.sh/);
    expect(fuera).toMatch(/superusuario/);
    expect(fuera).not.toMatch(/esquema/i);
    const entra = parrafos.find((p) => /\bENTRA\b/.test(p));
    expect(entra).toBeDefined();
    expect(entra).toMatch(/esquema public/);
    expect(entra).toMatch(/pg_auth_members/);
    expect(entra).toMatch(/pg_read_all_data/);
    expect(entra).toMatch(/pg_write_all_data/);
    expect(entra).toMatch(/inv_respaldo/);
    expect(encabezado).toMatch(/READ ONLY/);
  });

  it("control positivo: un GRANT, un INSERT, un segundo DO, pg_authid, set_config, un catálogo sin calificar o sin el RAISE hacen fallar", () => {
    expect(violaciones(matriz)).toEqual([]);
    const antes = (texto: string) => matriz.replace(/\nEND\s*\n\$\$;\s*$/, () => `\n${texto}\nEND\n$$;`);
    const casos: Array<[string, string, RegExp]> = [
      ["GRANT", antes("  GRANT SELECT ON TABLE public.usuario TO inv_ia;"), /palabra de escritura: GRANT/],
      ["INSERT", antes("  INSERT INTO public.usuario VALUES (1);"), /palabra de escritura: INSERT/],
      ["UPDATE", antes("  UPDATE public.usuario SET email = 'x';"), /palabra de escritura: UPDATE/],
      ["TEMP", antes("  CREATE TEMP TABLE t (a int);"), /palabra de escritura: CREATE/],
      ["EXECUTE", antes("  EXECUTE 'select 1';"), /palabra de escritura: EXECUTE/],
      ["segundo DO", `${matriz}\nDO $$ BEGIN NULL; END $$;`, /bloques DO: 2/],
      ["algo fuera del DO", `SELECT 1;\n${matriz}`, /hay algo fuera del bloque DO/],
      ["pg_authid", antes("  PERFORM 1 FROM pg_authid;"), /nombra pg_authid/],
      ["rolpassword", antes("  x := rolpassword;"), /nombra rolpassword/],
      ["set_config", antes("  x := set_config('a', 'b', true);"), /nombra set_config/],
      ["sin calificar", matriz.replace(/pg_catalog\.pg_class/, "pg_class"), /catálogo sin pg_catalog\.: pg_class/],
      ["función sin calificar", matriz.replace(/pg_catalog\.aclexplode/, "aclexplode"), /catálogo sin pg_catalog\.: aclexplode/],
      ["sin RAISE EXCEPTION", matriz.replace("RAISE EXCEPTION 'Matriz de privilegios:", "RAISE NOTICE 'Matriz de privilegios:"), /falta el RAISE EXCEPTION/],
    ];
    for (const [nombre, texto, esperado] of casos) {
      expect(texto, nombre).not.toBe(matriz);
      expect(violaciones(texto).join(" | "), nombre).toMatch(esperado);
    }
    // Una palabra de escritura en un comentario o en un literal NO cuenta (los privilegios de la matriz se llaman INSERT y UPDATE).
    expect(violaciones(`${matriz.replace(/^DO\s+\$\$/m, () => "-- GRANT y INSERT en un comentario\nDO $$")}`)).toEqual([]);
  });
});
