// Matriz-candado de privilegios (scripts/verificar-privilegios.sql): lo que PostgreSQL le da de verdad a cada rol sobre las tablas, columnas y
// secuencias de public y sobre el esquema public mismo, contra lo que debe tener. Lo corre el migrador tal cual; su solo lectura la garantiza el candado de texto de T3. Estas pruebas solo ven TEXTO;
// la lectura del catálogo real la prueban tests/integracion y la corrida contra PostgreSQL de la entrega.
//   T1  los roles del SQL son los que crean crear-roles-prod.sql y crear-roles-prod.sh;
//   T2  la matriz esperada es EXACTAMENTE lo que dan los GRANT de docker/migrador/privilegios.sql y de crear-roles-prod.sql/.sh (en los dos sentidos);
//   T3  el SQL es de solo lectura, de un solo bloque, sin lo que escribe, y su encabezado dice qué entra, qué queda fuera y por qué;
//   T4  funciones (EXECUTE, dueño, SECURITY DEFINER, lista del guardián del esquema), CONNECT/CREATE/TEMP de la base y esquemas ajenos.
import { describe, expect, it } from "vitest";
import { leer008 } from "./falsos";
import { BASE, claveDeFila, diferencias, ESQUEMA, filasDeLaMatriz, grantsDe, listaPlana, SECUENCIAS, sinComentarios, TABLAS } from "./matriz-privilegios";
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

  it("roles_conocidos: justo los siete que crean crear-roles-prod.sql y crear-roles-prod.sh (inv_respaldo incluido), sin repetidos", () => {
    const creados = rolesCreados(crearSql, crearSh);
    expect(creados).toHaveLength(7);
    expect(new Set(conocidos(matriz)).size).toBe(conocidos(matriz).length);
    expect(ordenados(conocidos(matriz))).toEqual(ordenados(creados));
    expect(conocidos(matriz)).toContain("inv_respaldo");
  });

  it("roles_obligatorios: justo los que crea crear-roles-prod.sql (inv_dueno e inv_app); los otros cinco, los del .sh, son opcionales", () => {
    expect(ordenados(obligatorios(matriz))).toEqual(ordenados(rolesCreados(crearSql, "")));
    expect(ordenados(obligatorios(matriz))).toEqual(["inv_app", "inv_dueno"]);
    const opcionales = conocidos(matriz).filter((r) => !obligatorios(matriz).includes(r));
    expect(ordenados(opcionales)).toEqual(ordenados(rolesCreados("", crearSh)));
    expect(opcionales).toHaveLength(5);
  });

  it("ya no hay lista de «roles sin privilegios»: inv_respaldo es un rol conocido con filas propias (sus membresías las cubre la regla general)", () => {
    expect(() => listaPlana(matriz, "roles_sin_privilegios")).toThrow(/falta la lista roles_sin_privilegios/);
    expect(sinComentarios(matriz)).not.toMatch(/roles_sin_privilegios/);
    expect(new Set(filasDeLaMatriz(matriz).map((f) => f[0]))).toContain("inv_respaldo");
  });

  it("los roles de las membresías vigiladas de cualquier miembro son los dos de lectura y escritura de todos los datos", () => {
    expect(listaPlana(matriz, "roles_de_datos")).toEqual(["pg_read_all_data", "pg_write_all_data"]);
  });

  it("todo nombre inv_* entre comillas del SQL (fuera de comentarios) es un rol conocido (un nombre mal escrito dejaría su comparación sin efecto)", () => {
    // Los nombres de funciones (funciones_del_arbol: inv_alerta_insercion…) también empiezan por inv_: su lista tiene su propia prueba (T4) y aquí no cuenta.
    const sinFunciones = sinComentarios(matriz).replace(/\bfunciones_del_arbol\s+text\[\]\s*:=\s*ARRAY\[[\s\S]*?\];/, "");
    expect(sinFunciones).not.toBe(sinComentarios(matriz));
    const nombres = [...sinFunciones.matchAll(/'(inv_[A-Za-z0-9_]*)'/g)].map((m) => m[1]!);
    expect(nombres.length).toBeGreaterThan(0);
    expect(nombres.filter((n) => !conocidos(matriz).includes(n))).toEqual([]);
  });

  it("toda fila de la matriz es de un rol conocido que no es el dueño (el dueño no tiene filas: es el dueño)", () => {
    const roles = new Set(filasDeLaMatriz(matriz).map((f) => f[0]!));
    for (const r of roles) expect(conocidos(matriz)).toContain(r);
    expect(roles.has("inv_dueno")).toBe(false);
    expect([...roles].sort()).toEqual(["inv_alertas", "inv_app", "inv_ia", "inv_lectura", "inv_precios", "inv_respaldo"]);
  });

  it("LOGIN: la matriz exige LOGIN a inv_dueno e inv_app y NOLOGIN a inv_lectura, como los fija crear-roles-prod; los otros cuatro lo deciden su secreto y no se vigilan", () => {
    expect(ordenados(listaPlana(matriz, "roles_con_login"))).toEqual(["inv_app", "inv_dueno"]);
    expect(listaPlana(matriz, "roles_sin_login")).toEqual(["inv_lectura"]);
    const sql = sinComentarios(crearSql);
    for (const r of listaPlana(matriz, "roles_con_login")) expect(sql, r).toMatch(new RegExp(`ALTER ROLE ${r} WITH LOGIN `));
    const sh = sinComentarios(crearSh);
    for (const r of listaPlana(matriz, "roles_sin_login")) expect(sh, r).toMatch(new RegExp(`ALTER ROLE ${r} WITH NOLOGIN `));
    // Los otros cuatro reciben LOGIN solo con su secreto (el .sh): ni siquiera nacen con él.
    const libres = conocidos(matriz).filter((r) => ![...listaPlana(matriz, "roles_con_login"), ...listaPlana(matriz, "roles_sin_login")].includes(r));
    expect(ordenados(libres)).toEqual(["inv_alertas", "inv_ia", "inv_precios", "inv_respaldo"]);
    for (const r of libres) expect(sh, r).toMatch(new RegExp(`ALTER ROLE ${r} WITH LOGIN PASSWORD `));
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
    const permitidos = conocidos(matriz);
    const malSinFunciones = sinComentarios(malEscrito).replace(/\bfunciones_del_arbol\s+text\[\]\s*:=\s*ARRAY\[[\s\S]*?\];/, "");
    expect([...malSinFunciones.matchAll(/'(inv_[A-Za-z0-9_]*)'/g)].map((m) => m[1]!).filter((n) => !permitidos.includes(n))).toEqual(["inv_duenio"]);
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
  /** Lo único que crear-roles-prod.sql/.sh dan y la matriz no compara con filas: los privilegios por omisión (pg_default_acl). El CONNECT de la base sí entra ('*base'). */
  const FUERA_DE_ALCANCE = [
    /^GRANT SELECT ON TABLES TO inv_app;/,
    /^GRANT USAGE ON SEQUENCES TO inv_app;/,
    /^GRANT SELECT ON TABLES TO inv_respaldo;/,
    /^GRANT SELECT ON SEQUENCES TO inv_respaldo;/,
  ];
  const enMatriz = (sql: string) => filasDeLaMatriz(sql).map(claveDeFila);

  it("cada fila tiene cuatro campos, sin repetidos, con un privilegio permitido", () => {
    const filas = filasDeLaMatriz(matriz);
    expect(filas.length).toBeGreaterThan(100);
    for (const f of filas) expect(f).toHaveLength(4);
    expect(new Set(filas.map(claveDeFila)).size).toBe(filas.length);
    for (const f of filas) expect(["SELECT", "INSERT", "UPDATE", "DELETE", "USAGE", "CONNECT"]).toContain(f[3]);
  });

  it("los comodines son de inv_app (SELECT en '*tablas', USAGE en '*secuencias') y de inv_respaldo (solo SELECT en las dos); '*esquema' solo da USAGE y '*base' solo CONNECT; ninguna fila es de PUBLIC", () => {
    const vistos: Record<string, string[]> = { [TABLAS]: [], [SECUENCIAS]: [], [ESQUEMA]: [], [BASE]: [] };
    for (const [rol, objeto, columna, privilegio] of filasDeLaMatriz(matriz)) {
      if (objeto === TABLAS) {
        expect(columna).toBe("");
        expect(["inv_app|SELECT", "inv_respaldo|SELECT"]).toContain(`${rol}|${privilegio}`);
      }
      if (objeto === SECUENCIAS) {
        expect(columna).toBe("");
        expect(["inv_app|USAGE", "inv_respaldo|SELECT"]).toContain(`${rol}|${privilegio}`);
      }
      if (objeto === ESQUEMA) expect([columna, privilegio]).toEqual(["", "USAGE"]);
      if (objeto === BASE) expect([columna, privilegio]).toEqual(["", "CONNECT"]);
      if (objeto in vistos) vistos[objeto]!.push(rol);
      expect(rol).not.toMatch(/public/i);
    }
    expect(vistos[TABLAS]!.sort()).toEqual(["inv_app", "inv_respaldo"]);
    expect(vistos[SECUENCIAS]!.sort()).toEqual(["inv_app", "inv_respaldo"]);
    // CONNECT a la base: los cinco roles de servicio que se conectan; inv_lectura (NOLOGIN, se usa con SET ROLE) y el dueño no llevan fila.
    expect(vistos[BASE]!.sort()).toEqual(["inv_alertas", "inv_app", "inv_ia", "inv_precios", "inv_respaldo"]);
  });

  it("inv_respaldo: exactamente cuatro filas (SELECT en todas las tablas, SELECT en todas las secuencias, USAGE del esquema y CONNECT a la base), como sus GRANT de crear-roles-prod.sh", () => {
    const suyas = filasDeLaMatriz(matriz).filter((f) => f[0] === "inv_respaldo").map(claveDeFila);
    expect(suyas.sort()).toEqual(["inv_respaldo|*base||CONNECT", "inv_respaldo|*esquema||USAGE", "inv_respaldo|*secuencias||SELECT", "inv_respaldo|*tablas||SELECT"]);
    const deSh = grantsDe(crearSh).filas.filter((f) => f.startsWith("inv_respaldo|"));
    expect(deSh.sort()).toEqual(suyas);
  });

  it("los objetos con nombre propio son tablas de la lista del guardián del esquema (ninguna escrita mal ni inventada)", () => {
    const tablas = [...(/\btablas\s+text\[\]\s*:=\s*ARRAY\[([\s\S]*?)\];/.exec(sinComentarios(guardianEsquema))?.[1] ?? "").matchAll(/'([^']*)'/g)].map((m) => m[1]!);
    expect(tablas.length).toBeGreaterThan(20);
    const propios = new Set(filasDeLaMatriz(matriz).map((f) => f[1]!).filter((o) => ![TABLAS, SECUENCIAS, ESQUEMA, BASE].includes(o)));
    expect([...propios].filter((o) => !tablas.includes(o))).toEqual([]);
  });

  it("la matriz y los GRANT dan las mismas filas, en los dos sentidos", () => {
    const { filas, sinInterpretar } = derivadas(privilegios, crearSql, crearSh);
    expect(filas.length).toBeGreaterThan(100);
    expect(sinInterpretar.filter((s) => !FUERA_DE_ALCANCE.some((re) => re.test(s)))).toEqual([]);
    expect(diferencias(enMatriz(matriz), filas)).toEqual({ soloEnA: [], soloEnB: [] });
  });

  it("privilegios.sql no deja ningún GRANT sin interpretar, y los de crear-roles solo dejan pg_default_acl (el CONNECT de la base ya se interpreta)", () => {
    expect(grantsDe(privilegios).sinInterpretar).toEqual([]);
    const deRoles = [...grantsDe(crearSql).sinInterpretar, ...grantsDe(crearSh).sinInterpretar];
    expect(deRoles.length).toBeGreaterThan(0);
    expect(deRoles.filter((s) => !FUERA_DE_ALCANCE.some((re) => re.test(s)))).toEqual([]);
  });

  it("la base: PUBLIC sin nada (REVOKE ALL … FROM PUBLIC), dueño inv_dueno, y CONNECT a los cinco roles que se conectan (los de crear-roles-prod.sql y .sh)", () => {
    const sinComent = sinComentarios(crearSql);
    expect(sinComent).toMatch(/REVOKE ALL ON DATABASE %I FROM PUBLIC/);
    expect(sinComent).toMatch(/ALTER DATABASE %I OWNER TO inv_dueno/);
    const deSql = grantsDe(crearSql).filas.filter((f) => f.includes("|*base|"));
    const deSh = grantsDe(crearSh).filas.filter((f) => f.includes("|*base|"));
    expect(deSql).toEqual(["inv_app|*base||CONNECT"]);
    expect(deSh.sort()).toEqual(["inv_alertas|*base||CONNECT", "inv_ia|*base||CONNECT", "inv_precios|*base||CONNECT", "inv_respaldo|*base||CONNECT"]);
    expect(filasDeLaMatriz(matriz).filter((f) => f[1] === BASE).map((f) => f[0]!).sort()).toEqual(["inv_alertas", "inv_app", "inv_ia", "inv_precios", "inv_respaldo"]);
    expect(codigoDe(matriz)).toMatch(/datdba/);
  });

  it("el esquema: PUBLIC sin nada (REVOKE ALL … FROM PUBLIC), dueño inv_dueno, y USAGE a los seis roles de servicio (crear-roles-prod)", () => {
    const sinComent = sinComentarios(crearSql);
    expect(sinComent).toMatch(/REVOKE ALL ON SCHEMA public FROM PUBLIC;/);
    expect(sinComent).toMatch(/ALTER SCHEMA public OWNER TO inv_dueno;/);
    const delEsquema = filasDeLaMatriz(matriz).filter((f) => f[1] === ESQUEMA).map((f) => f[0]!);
    expect(delEsquema.sort()).toEqual(["inv_alertas", "inv_app", "inv_ia", "inv_lectura", "inv_precios", "inv_respaldo"]);
    expect(codigoDe(matriz)).toMatch(/nspowner/);
  });

  it("el comodín '*tablas' deja fuera _prisma_migrations solo para los roles de «sin_select_migraciones» (inv_app: privilegios.sql le quita el SELECT); inv_respaldo sí la lee", () => {
    const quitados = [...sinComentarios(privilegios).matchAll(/REVOKE\s+SELECT\s+ON\s+TABLE\s+public\.([A-Za-z0-9_]+)\s+FROM\s+([a-z_]+);/g)].map((m) => `${m[2]}|${m[1]}`);
    expect(quitados).toEqual(["inv_app|_prisma_migrations"]);
    expect(listaPlana(matriz, "roles_sin_select_migraciones")).toEqual(["inv_app"]);
    expect(sinComentarios(matriz)).toMatch(/c\.relname = '_prisma_migrations'/);
    expect(codigoDe(matriz)).toMatch(/NOT \(fila\[1\] = ANY \(roles_sin_select_migraciones\) AND c\.relname = ''\)/);
    // El GRANT ON ALL TABLES de inv_respaldo (crear-roles-prod.sh) no excluye nada: ninguna otra tabla lleva REVOKE para él.
    expect(sinComentarios(crearSh)).not.toMatch(/REVOKE[^;]*inv_respaldo/);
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
    // Un GRANT de CREATE (o de TEMP) a la base en una plantilla de crear-roles-prod.sh no se entiende y la prueba lo rechaza: la base solo da CONNECT.
    for (const priv of ["CREATE", "TEMP"]) {
      const sinEntender = grantsDe(`${crearSh}\nEXECUTE format('GRANT ${priv} ON DATABASE %I TO inv_lectura', current_database());`).sinInterpretar;
      expect(sinEntender.filter((s) => !FUERA_DE_ALCANCE.some((re) => re.test(s))), priv).toHaveLength(1);
    }
    // El CONNECT de la base de más (a inv_lectura) o de menos (el de inv_ia) descuadra con la matriz.
    const conConnect = derivadas(privilegios, crearSql, `${crearSh}\nEXECUTE format('GRANT CONNECT ON DATABASE %I TO inv_lectura', current_database());`).filas;
    expect(diferencias(base, conConnect).soloEnB).toEqual(["inv_lectura|*base||CONNECT"]);
    const sinConnectIa = derivadas(privilegios, crearSql, crearSh.replace("GRANT CONNECT ON DATABASE %I TO inv_ia'", "GRANT CONNECT ON DATABASE %I TO inv_ia_x'")).filas;
    expect(diferencias(base, sinConnectIa).soloEnA).toEqual(["inv_ia|*base||CONNECT"]);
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

  it("control positivo (inv_respaldo): quitar una de sus tres filas, o darle un privilegio de más sobre los comodines, descuadra con sus GRANT", () => {
    const sinGrants = derivadas(privilegios, crearSql, crearSh).filas;
    for (const [objeto, priv] of [[TABLAS, "SELECT"], [SECUENCIAS, "SELECT"], [ESQUEMA, "USAGE"]] as const) {
      const quitada = matriz.replace(`['inv_respaldo', '${objeto}', '', '${priv}'],`, "").replace(`['inv_respaldo', '${objeto}', '', '${priv}']`, "");
      expect(quitada, objeto).not.toBe(matriz);
      expect(diferencias(enMatriz(quitada), sinGrants).soloEnB, objeto).toEqual([`inv_respaldo|${objeto}||${priv}`]);
    }
    const conInsert = matriz.replace(/(esperada\s+text\[\]\s*:=\s*ARRAY\[)/, "$1['inv_respaldo', '*tablas', '', 'INSERT'], ");
    expect(diferencias(enMatriz(conInsert), sinGrants).soloEnA).toEqual(["inv_respaldo|*tablas||INSERT"]);
    const conUsage = matriz.replace(/(esperada\s+text\[\]\s*:=\s*ARRAY\[)/, "$1['inv_respaldo', '*secuencias', '', 'USAGE'], ");
    expect(diferencias(enMatriz(conUsage), sinGrants).soloEnA).toEqual(["inv_respaldo|*secuencias||USAGE"]);
  });
});

// ───────────────────────────── T3 · candado de texto ─────────────────────────────
describe("verificar-privilegios.sql · T3 solo lectura, un solo bloque, encabezado y mensaje", () => {
  const ESCRITURA = /\b(CREATE|INSERT|UPDATE|DELETE|TRUNCATE|COPY|GRANT|REVOKE|ALTER|DROP|TEMP|TEMPORARY|SET|PERFORM|EXECUTE|VACUUM|LOCK|COMMENT|REASSIGN|SET_CONFIG)\b/i;
  const DEL_CATALOGO =
    /(?<!pg_catalog\.)\b(pg_class|pg_namespace|pg_attribute|pg_roles|pg_auth_members|pg_proc|pg_depend|pg_database|pg_get_userbyid|pg_get_function_identity_arguments|aclexplode|acldefault|current_database|starts_with|format|quote_ident|cardinality|array_append|array_to_string|count|sum|min|max|avg|array_agg|string_agg|bool_and|bool_or|every)\b/;
  const MENSAJE = "RAISE EXCEPTION 'Matriz de privilegios: sobran % y faltan %. Sobran: %. Faltan: %'";

  /** Lo que el encabezado debe decir de la solo lectura (y lo que no): el migrador la corre tal cual, sin transacción; el candado de texto la garantiza. */
  function redaccionDeSoloLectura(encabezado: string): string[] {
    const t = encabezado.replace(/^--\s?/gm, "").replace(/\s+/g, " ");
    const motivos: string[] = [];
    if (/dentro de BEGIN READ ONLY/.test(t)) motivos.push("dice que el migrador la corre dentro de BEGIN READ ONLY");
    if (!/tal cual/.test(t)) motivos.push("no dice que el migrador la corre tal cual");
    if (!/sin transacción/.test(t)) motivos.push("no dice que corre sin transacción");
    if (!/candado de texto/.test(t)) motivos.push("no dice que su solo lectura la garantiza el candado de texto");
    if (!/prueba de integración la corre además dentro de READ ONLY como control/.test(t)) motivos.push("no dice que la prueba de integración la corre además en READ ONLY como control");
    return motivos;
  }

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
    // Funciones y base: el ACL nulo es el de omisión (PUBLIC con EXECUTE; PUBLIC con CONNECT y TEMP), así que se normaliza con acldefault antes de aclexplode.
    expect(codigoDe(matriz)).toMatch(/pg_catalog\.aclexplode\(COALESCE\(p\.proacl, pg_catalog\.acldefault\(''\, p\.proowner\)\)\)/);
    expect(codigoDe(matriz)).toMatch(/pg_catalog\.aclexplode\(COALESCE\(d\.datacl, pg_catalog\.acldefault\(''\, d\.datdba\)\)\)/);
    expect(sinComentarios(matriz)).toMatch(/acldefault\('f', p\.proowner\)/);
    expect(sinComentarios(matriz)).toMatch(/acldefault\('d', d\.datdba\)/);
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

  it("las listas de relkind: '*tablas' = r, p, v, m, f; secuencias = S; las consultas de lo que hay y del dueño = r, p, v, m, f, S (y exactamente esas veces)", () => {
    const c = sinComentarios(matriz);
    // '*tablas' (lo esperado): tablas, particionadas, vistas, vistas materializadas y tablas foráneas; sin secuencias.
    expect(c.match(/c\.relkind IN \('r', 'p', 'v', 'm', 'f'\)/g)).toHaveLength(1);
    // '*secuencias': solo S.
    expect(c.match(/c\.relkind = 'S'/g)).toHaveLength(1);
    // Lo que hay de verdad (relacl y attacl) y el dueño de cada relación: las seis clases.
    expect(c.match(/c\.relkind IN \('r', 'p', 'v', 'm', 'f', 'S'\)/g)).toHaveLength(3);
    // Ninguna otra lista de relkind (por ejemplo, un índice 'i' o un tipo compuesto 'c' no son relaciones vigiladas).
    expect(c.match(/relkind/g)).toHaveLength(5);
    // Control positivo: quitar 'v' o 'm' de la lista de '*tablas' cambia el texto y deja de cumplir.
    for (const letra of ["v", "m"]) {
      const mutada = c.replace("c.relkind IN ('r', 'p', 'v', 'm', 'f')", `c.relkind IN (${["r", "p", "v", "m", "f"].filter((l) => l !== letra).map((l) => `'${l}'`).join(", ")})`);
      expect(mutada, letra).not.toBe(c);
      expect(mutada.match(/c\.relkind IN \('r', 'p', 'v', 'm', 'f'\)/g), letra).toBeNull();
    }
  });

  it("orden determinista: la lista de actuales ordena por 1, 2, 3, 5, 4, 6 y los recorridos de los comodines por c.relname", () => {
    const c = sinComentarios(matriz);
    expect(c).toMatch(/ORDER BY 1, 2, 3, 5, 4, 6\s+LOOP/);
    expect(c.match(/ORDER BY c\.relname\s+LOOP/g)).toHaveLength(2);
    // Los dos recorridos de comodines (tablas y secuencias) son los que llevan ese ORDER BY.
    expect(c).toMatch(/c\.relkind IN \('r', 'p', 'v', 'm', 'f'\)[\s\S]*?ORDER BY c\.relname\s+LOOP/);
    expect(c).toMatch(/c\.relkind = 'S'\s+ORDER BY c\.relname\s+LOOP/);
  });

  it("el conteo de roles va calificado: pg_catalog.count(*) y ninguna función agregada sin calificar", () => {
    const c = codigoDe(matriz);
    expect(c).toMatch(/SELECT pg_catalog\.count\(\*\) INTO n_roles/);
    expect(c).not.toMatch(/(?<!pg_catalog\.)\bcount\s*\(/);
  });

  it("las membresías vigiladas: cualquier miembro de los dos roles de datos y toda membresía de un rol conocido, como miembro y como rol otorgado (inv_*, pg_* y los demás)", () => {
    const c = codigoDe(matriz);
    expect(c).toMatch(/pg_catalog\.pg_get_userbyid\(m\.roleid\) = ANY \(roles_de_datos\)/);
    expect(c).toMatch(/pg_catalog\.pg_get_userbyid\(m\.roleid\) = ANY \(roles_conocidos\)/);
    expect(c).toMatch(/pg_catalog\.pg_get_userbyid\(m\.member\) = ANY \(roles_conocidos\)/);
    // Sin excepciones escritas: ni una lista de membresías permitidas ni un filtro por nombre de otro rol.
    expect(c).not.toMatch(/m\.(roleid|member)\s*(<>|!=|NOT IN)/);
    expect(c).not.toMatch(/NOT\s+LIKE\s+'pg_/);
  });

  it("los atributos de rol que vigila (pg_roles): SUPERUSER, BYPASSRLS, CREATEROLE, CREATEDB y REPLICATION de todo rol conocido, y LOGIN según la matriz", () => {
    const c = codigoDe(matriz);
    for (const col of ["rolsuper", "rolbypassrls", "rolcreaterole", "rolcreatedb", "rolreplication", "rolcanlogin"]) expect(c, col).toMatch(new RegExp(`\\b${col}\\b`));
    expect(c).toMatch(/pg_catalog\.pg_roles/);
    expect(sinComentarios(matriz)).toMatch(/ro\.rolname = ANY \(roles_conocidos\)/);
    for (const atributo of ["SUPERUSER", "BYPASSRLS", "CREATEROLE", "CREATEDB", "REPLICATION"]) expect(sinComentarios(matriz), atributo).toContain(`'${atributo}'`);
  });

  it("el encabezado dice qué ENTRA (también funciones, la base y los esquemas), qué queda FUERA y por qué", () => {
    const encabezado = matriz.slice(0, matriz.search(/^DO\s+\$\$/m));
    expect(encabezado.length).toBeGreaterThan(200);
    expect(encabezado.split("\n").every((l) => l === "" || l.startsWith("--"))).toBe(true);
    const parrafos = encabezado.split(/\n--\s*\n/).map((p) => p.replace(/^--\s?/gm, "").replace(/\s+/g, " "));
    const fuera = parrafos.find((p) => /\bFUERA\b/.test(p));
    expect(fuera).toBeDefined();
    // Lo que sigue fuera, con su porqué.
    expect(fuera).toMatch(/pg_default_acl/);
    expect(fuera).toMatch(/tipos/);
    expect(fuera).toMatch(/dominios/);
    expect(fuera).toMatch(/objetos grandes/);
    expect(fuera).toMatch(/FDW/);
    expect(fuera).toMatch(/ALTER ROLE … SET/);
    for (const atributo of ["rolinherit", "rolconnlimit", "rolvaliduntil"]) expect(fuera, atributo).toMatch(new RegExp(atributo));
    expect(fuera).toMatch(/rol desconocido/);
    expect(fuera).toMatch(/crear-roles-prod\.sql/);
    expect(fuera).toMatch(/crear-roles-prod\.sh/);
    expect(fuera).toMatch(/superusuario/);
    // Lo que sigue fuera desde la vuelta de N-3 y N-4: objetos que la matriz no mira y las otras bases del clúster.
    for (const palabra of ["pg_operator", "pg_cast", "pg_aggregate", "pg_rewrite", "pg_policy", "pg_event_trigger", "pg_publication", "prolang", "proconfig", "postgres", "template1"])
      expect(fuera, palabra).toContain(palabra);
    expect(fuera).toMatch(/operadores/);
    expect(fuera).toMatch(/casts/);
    expect(fuera).toMatch(/agregados/);
    expect(fuera).toMatch(/reglas/);
    expect(fuera).toMatch(/políticas RLS/);
    expect(fuera).toMatch(/disparadores de evento/);
    expect(fuera).toMatch(/publicaciones/);
    expect(fuera).toMatch(/CONNECT\/TEMP a PUBLIC en otras bases del clúster/);
    // Lo que ya NO está fuera: funciones, CONNECT/CREATE/TEMP de la base actual y otros esquemas pasaron a ENTRA (CONNECT/TEMP solo aparece por las OTRAS bases).
    const sinOtrasBases = fuera!.replace("CONNECT/TEMP a PUBLIC en otras bases del clúster", "");
    expect(sinOtrasBases).not.toMatch(/\bCONNECT\b/);
    expect(sinOtrasBases).not.toMatch(/\bTEMP\b/);
    expect(fuera).not.toMatch(/\bEXECUTE\b/);
    expect(fuera).not.toMatch(/SECURITY INVOKER/);
    expect(fuera).not.toMatch(/\bENTRA\b/);
    const entra = parrafos.find((p) => /\bENTRA\b/.test(p));
    expect(entra).toBeDefined();
    expect(entra).not.toMatch(/\bFUERA\b/);
    expect(entra).toMatch(/esquema public/);
    expect(entra).toMatch(/pg_auth_members/);
    expect(entra).toMatch(/pg_read_all_data/);
    expect(entra).toMatch(/pg_write_all_data/);
    expect(entra).toMatch(/inv_respaldo/);
    expect(entra).toMatch(/pg_roles/);
    expect(entra).toMatch(/SUPERUSER/);
    expect(entra).toMatch(/pg_execute_server_program/);
    expect(entra).not.toMatch(/no existe en este árbol/);
    expect(redaccionDeSoloLectura(encabezado)).toEqual([]);
    // Lo nuevo: funciones, base y esquemas, cada uno con su regla.
    const funciones = parrafos.find((p) => /\bFUNCIONES\b/.test(p));
    expect(funciones).toBeDefined();
    expect(funciones).toMatch(/pg_depend/);
    expect(funciones).toMatch(/deptype/);
    expect(funciones).toMatch(/miembro de una extensión/);
    expect(funciones).toMatch(/lista de funciones del guardián del esquema/);
    expect(funciones).toMatch(/verificar-esquema\.sql/);
    expect(funciones).toMatch(/\bEXECUTE\b/);
    expect(funciones).toMatch(/SECURITY DEFINER/);
    expect(funciones).toMatch(/inv_dueno/);
    expect(funciones).toMatch(/PUBLIC/);
    expect(funciones).toMatch(/trigger/);
    expect(funciones).toMatch(/trigger functions can only be called as triggers/);
    expect(funciones).toMatch(/acldefault/);
    // N-1: el SECURITY DEFINER también aplica a las de extensión; la limitación residual se dice, con su causa y lo que queda exento.
    expect(funciones).toMatch(/también a las de extensión/);
    const limitacion = parrafos.find((p) => /LIMITACIÓN RESIDUAL/.test(p));
    expect(limitacion).toBeDefined();
    expect(limitacion).toMatch(/ALTER EXTENSION … ADD FUNCTION/);
    expect(limitacion).toMatch(/exenta de la lista, del dueño y del EXECUTE/);
    expect(limitacion).toMatch(/lista cerrada de extensiones/);
    expect(limitacion).toMatch(/Fábrica Inv/);
    expect(limitacion).toMatch(/dueño de la función y de la extensión/);
    expect(limitacion).toMatch(/consulta de las extensiones/);
    // N-2: la matriz cuenta por nombre y nombra las firmas de una sobrecarga.
    expect(funciones).toMatch(/sobrecarga/);
    expect(funciones).toMatch(/pg_get_function_identity_arguments/);
    const base = parrafos.find((p) => /\bBASE\b/.test(p));
    expect(base).toBeDefined();
    for (const palabra of ["CONNECT", "CREATE", "TEMP", "datacl", "REVOKE ALL", "pg_temp_", "pg_toast_temp_", "information_schema", "pg_catalog", "pg_toast"]) expect(base, palabra).toContain(palabra);
    expect(base).toMatch(/inv_lectura/);
  });

  it("el encabezado no dice que el migrador la corre dentro de BEGIN READ ONLY (docker/migrar.sh usa `prisma db execute --file`, sin transacción): la corre tal cual y su solo lectura la da el candado de texto", () => {
    const migrar = leer008("docker/migrar.sh");
    expect(migrar).toMatch(/prisma db execute --schema prisma\/schema\.prisma --file scripts\/verificar-privilegios\.sql/);
    expect(sinComentarios(migrar)).not.toMatch(/BEGIN|READ ONLY/i);
    const encabezado = matriz.slice(0, matriz.search(/^DO\s+\$\$/m));
    expect(encabezado).not.toMatch(/dentro de BEGIN READ ONLY/);
    // Control positivo: la redacción vieja (falsa) y una sin la mención del control de la prueba de integración hacen fallar.
    const vieja = encabezado.replace(/tal cual,/, "dentro de BEGIN READ ONLY,");
    expect(vieja).not.toBe(encabezado);
    expect(redaccionDeSoloLectura(vieja).join(" | ")).toMatch(/dentro de BEGIN READ ONLY/);
    const sinControl = encabezado.replace(/y la prueba de integración la corre además dentro de READ ONLY como control/g, "");
    expect(sinControl).not.toBe(encabezado);
    expect(redaccionDeSoloLectura(sinControl).join(" | ")).toMatch(/control/);
    const sinCandado = encabezado.replace(/el candado de texto/g, "algo");
    expect(sinCandado).not.toBe(encabezado);
    expect(redaccionDeSoloLectura(sinCandado).join(" | ")).toMatch(/candado de texto/);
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
      ["agregada sin calificar", matriz.replace(/pg_catalog\.count\(\*\)/, "count(*)"), /catálogo sin pg_catalog\.: count/],
      ["sin RAISE EXCEPTION", matriz.replace("RAISE EXCEPTION 'Matriz de privilegios:", "RAISE NOTICE 'Matriz de privilegios:"), /falta el RAISE EXCEPTION/],
    ];
    for (const [nombre, texto, esperado] of casos) {
      expect(texto, nombre).not.toBe(matriz);
      expect(violaciones(texto).join(" | "), nombre).toMatch(esperado);
    }
    // Una palabra de escritura en un comentario o en un literal NO cuenta (los privilegios de la matriz se llaman INSERT y UPDATE).
    expect(violaciones(`${matriz.replace(/^DO\s+\$\$/m, () => "-- GRANT y INSERT en un comentario\nDO $$")}`)).toEqual([]);
  });

  it("el encabezado trae las consultas de solo lectura de las extensiones (resumen y detalle), listas para pegar, sin DDL ni DML y con el catálogo calificado (el Líder las corre con la matriz)", () => {
    const encabezado = matriz.slice(0, matriz.search(/^DO\s+\$\$/m));
    const parrafos = encabezado.split(/\n--\s*\n/);
    const bloque = parrafos.find((p) => /EXTENSIONES INSTALADAS/.test(p));
    expect(bloque).toBeDefined();
    const texto = bloque!.replace(/^--\s?/gm, "").replace(/\s+/g, " ");
    expect(texto).toMatch(/solo lectura/);
    expect(texto).toMatch(/Líder/);
    expect(texto).toMatch(/antes de desplegar/);
    // Las consultas son las líneas «--   » (tres espacios) del bloque.
    const consultas = bloque!
      .split("\n")
      .filter((l) => l.startsWith("--   "))
      .map((l) => l.slice(5))
      .join("\n")
      .split(";")
      .map((q) => q.replace(/\s+/g, " ").trim())
      .filter((q) => q !== "");
    expect(consultas).toHaveLength(2);
    for (const q of consultas) {
      expect(q, q).toMatch(/^SELECT /);
      expect(q, q).not.toMatch(ESCRITURA);
      expect(q, q).not.toMatch(/\bINTO\b/i);
      expect(q.match(DEL_CATALOGO), `catálogo sin calificar en: ${q}`).toBeNull();
      for (const parte of ["pg_catalog.pg_extension", "pg_catalog.pg_depend", "pg_catalog.pg_proc", "deptype = 'e'", "extname", "pg_get_userbyid(e.extowner)", "extnamespace", "prosecdef"]) expect(q, parte).toContain(parte);
    }
    // El detalle trae, por función, su nombre, su firma, su dueño y su ACL; el resumen, cuántas son por extensión.
    for (const parte of ["p.proname", "pg_get_function_identity_arguments(p.oid)", "pg_get_userbyid(p.proowner)", "p.proacl"]) expect(consultas[1], parte).toContain(parte);
    expect(consultas[0]).toMatch(/pg_catalog\.count\(/);
    expect(consultas[0]).toMatch(/GROUP BY/);
    expect(consultas[1]).toMatch(/pg_get_userbyid\(p\.proowner\)/);
    // Control positivo: con un DROP o un INSERT agregado, el candado lo ve.
    expect(`${consultas[0]}; DROP TABLE x`).toMatch(ESCRITURA);
    expect(`${consultas[1]} INSERT INTO x VALUES (1)`).toMatch(ESCRITURA);
  });

  it("el encabezado no dice la frase absoluta «PUBLIC no tiene nada» y dice con exactitud qué es lo de PUBLIC", () => {
    const encabezado = matriz.slice(0, matriz.search(/^DO\s+\$\$/m)).replace(/^--\s?/gm, "").replace(/\s+/g, " ");
    expect(encabezado).not.toMatch(/PUBLIC no tiene nada/);
    expect(encabezado).toMatch(/PUBLIC no lleva filas/);
    expect(encabezado).toMatch(/salvo lo que se acepta a propósito/);
  });
});

// ───────────────────────────── T4 · funciones, base y esquemas (texto) ─────────────────────────────
describe("verificar-privilegios.sql · T4 funciones, CONNECT/CREATE/TEMP de la base y esquemas ajenos", () => {
  /** Los nombres de la lista `funciones` del guardián del esquema (el primer campo de cada fila), sin comentarios. */
  const delGuardian = (sql: string): string[] => {
    const bloque = /\bfunciones\s+text\[\]\s*:=\s*ARRAY\[([\s\S]*?)\n\s*\];/.exec(sinComentarios(sql))?.[1] ?? "";
    return [...bloque.matchAll(/\[\s*'([^']*)'/g)].map((m) => m[1]!);
  };
  const delArbol = (sql: string): string[] => listaPlana(sql, "funciones_del_arbol");
  const soloEnUna = (a: readonly string[], b: readonly string[]) => diferencias(a, b);

  it("la lista de funciones de la matriz es la del guardián del esquema, en los dos sentidos, sin repetidos (una sola fuente por prueba)", () => {
    const g = delGuardian(guardianEsquema);
    expect(g.length).toBeGreaterThan(30);
    expect(new Set(g).size).toBe(g.length);
    expect(new Set(delArbol(matriz)).size).toBe(delArbol(matriz).length);
    expect(soloEnUna(delArbol(matriz), g)).toEqual({ soloEnA: [], soloEnB: [] });
  });

  // Series de la TRM por el servicio (migración *_series_trm_precios): la matriz espera las 16 filas de inv_precios sobre valor_serie_oficial y la función nueva.
  it("la matriz espera las filas de inv_precios sobre valor_serie_oficial (SELECT de ocho, INSERT de siete, UPDATE de reemplazadoEn) y la función inv_valor_serie_oficial_rol", () => {
    const filas = filasDeLaMatriz(matriz).filter((f) => f[0] === "inv_precios" && f[1] === "valor_serie_oficial").map((f) => `${f[2]} ${f[3]}`).sort();
    const select = ["id", "serie", "desde", "hasta", "valor", "fuente", "traidoEn", "reemplazadoEn"].map((c) => `${c} SELECT`);
    const insert = ["id", "serie", "desde", "hasta", "valor", "fuente", "traidoEn"].map((c) => `${c} INSERT`);
    expect(filas).toEqual([...select, ...insert, "reemplazadoEn UPDATE"].sort());
    expect(delArbol(matriz)).toContain("inv_valor_serie_oficial_rol");
    expect(delGuardian(guardianEsquema)).toContain("inv_valor_serie_oficial_rol");
  });

  it("control positivo: una función de más o de menos en cualquiera de las dos listas descuadra", () => {
    const g = delGuardian(guardianEsquema);
    const conNueva = matriz.replace(/(funciones_del_arbol\s+text\[\]\s*:=\s*ARRAY\[)/, "$1'inv_nueva_funcion', ");
    expect(conNueva).not.toBe(matriz);
    expect(soloEnUna(delArbol(conNueva), g)).toEqual({ soloEnA: ["inv_nueva_funcion"], soloEnB: [] });
    const sinUna = matriz.replace(`'${g[0]}', `, "");
    expect(sinUna).not.toBe(matriz);
    expect(soloEnUna(delArbol(sinUna), g)).toEqual({ soloEnA: [], soloEnB: [g[0]!] });
    const guardianConNueva = guardianEsquema.replace(/(funciones\s+text\[\]\s*:=\s*ARRAY\[\s*)/, "$1['inv_otra_funcion', 'x', ''],\n    ");
    expect(guardianConNueva).not.toBe(guardianEsquema);
    expect(soloEnUna(delArbol(matriz), delGuardian(guardianConNueva))).toEqual({ soloEnA: [], soloEnB: ["inv_otra_funcion"] });
  });

  it("las de extensión se reconocen por pg_depend (deptype 'e' sobre pg_proc), nunca por nombre: ni btree_gist ni citext escritos a mano; y ya no se excluyen del bucle de funciones (N-1)", () => {
    const c = sinComentarios(matriz);
    const porDepend = "EXISTS (SELECT 1 FROM pg_catalog.pg_depend d WHERE d.classid = 'pg_catalog.pg_proc'::pg_catalog.regclass AND d.objid = p.oid AND d.deptype = 'e')";
    expect(c).toContain(`${porDepend} AS de_extension`);
    expect(c).not.toMatch(/btree_gist|citext/i);
    // El bucle de funciones recorre TODAS las funciones de public: ningún NOT EXISTS de pg_depend en su WHERE (N-1: antes dejaba fuera a las de extensión).
    const bucle = c.slice(c.indexOf("p.prosecdef AS definidor"), c.indexOf("IF r.de_extension THEN"));
    expect(bucle.length).toBeGreaterThan(100);
    expect(bucle).not.toMatch(/NOT EXISTS/);
    expect(bucle).toMatch(/WHERE p\.pronamespace = 'public'::pg_catalog\.regnamespace\s+ORDER BY 2/);
    // Control positivo: sin la cláusula del deptype 'e' el texto cambia y deja de cumplir.
    const sin = c.replaceAll("AND d.deptype = 'e'", "");
    expect(sin).not.toBe(c);
    expect(sin).not.toMatch(/d\.deptype = 'e'/);
  });

  it("SECURITY DEFINER aplica TAMBIÉN a las funciones de extensión (N-1): rama propia de de_extension, con su mensaje, y sin lista cerrada de extensiones", () => {
    const c = sinComentarios(matriz);
    const desde = c.indexOf("IF r.de_extension THEN");
    expect(desde).toBeGreaterThan(-1);
    const rama = c.slice(desde, c.indexOf("ELSE", desde));
    expect(rama).toMatch(/IF r\.definidor THEN/);
    expect(rama).toContain("función de extensión %s con SECURITY DEFINER");
    // Sin lista cerrada de extensiones (decisión de Fábrica Inv): ni pg_extension en el código ni listas de nombres.
    expect(c).not.toMatch(/pg_extension|extensiones_permitidas|extensiones_del_esquema/);
  });

  it("la matriz sola ve las sobrecargas (N-2): cuenta por nombre entre las propias y nombra las firmas con pg_get_function_identity_arguments, una vez por nombre", () => {
    const c = sinComentarios(matriz);
    expect(c).toMatch(/pg_catalog\.array_agg\(pg_catalog\.pg_get_function_identity_arguments\(q\.oid\) ORDER BY pg_catalog\.pg_get_function_identity_arguments\(q\.oid\)\)/);
    expect(c).toMatch(/pg_catalog\.string_agg\(pg_catalog\.format\('%s\(%s\)', pg_catalog\.quote_ident\(q\.proname\), pg_catalog\.pg_get_function_identity_arguments\(q\.oid\)\), ' \| '\s+ORDER BY/);
    expect(c).toMatch(/q\.proname = r\.nombre/);
    expect(c).toMatch(/IF pg_catalog\.cardinality\(firmas_args\) > 1 AND r\.argumentos = firmas_args\[1\] THEN/);
    expect(c).toContain("sobrecarga de %s: %s");
  });

  it("una función propia (no de extensión): fuera de la lista, dueño ≠ inv_dueno y SECURITY DEFINER abortan, con su nombre y argumentos", () => {
    const c = sinComentarios(matriz);
    expect(c).toMatch(/NOT r\.nombre = ANY \(funciones_del_arbol\)/);
    expect(c).toMatch(/pg_catalog\.pg_get_userbyid\(p\.proowner\) AS dueno/);
    expect(c).toMatch(/r\.dueno <> 'inv_dueno'/);
    expect(c).toMatch(/p\.prosecdef AS definidor/);
    expect(c).toMatch(/IF r\.definidor THEN/);
    expect(c).toMatch(/pg_catalog\.pg_get_function_identity_arguments\(p\.oid\)/);
    for (const mensaje of ["fuera de la lista del guardián del esquema", "con SECURITY DEFINER", "(se espera inv_dueno)"]) expect(c, mensaje).toContain(mensaje);
  });

  it("el EXECUTE de las funciones: ACL nulo = el de omisión (acldefault 'f'); PUBLIC solo se deja pasar a los disparadores y a las de extensión; cualquier otro rol, GRANT OPTION u otorgante ≠ inv_dueno sobra", () => {
    const c = sinComentarios(matriz);
    expect(c).toMatch(/p\.prorettype = 'pg_catalog\.trigger'::pg_catalog\.regtype\) AS es_disparador/);
    // Las propias: el PUBLIC de un disparador no se vigila (no es invocable: «trigger functions can only be called as triggers»); el de cualquier otra función propia sí.
    expect(c).toMatch(/CONTINUE WHEN r\.grantee = 'PUBLIC' AND r\.es_disparador AND NOT r\.de_extension AND NOT r\.delegable AND r\.otorgante = 'inv_dueno';/);
    // Las de extensión: PUBLIC (su EXECUTE por omisión), su dueño y inv_dueno no cuentan; cualquier otro rol sí.
    expect(c).toMatch(/CONTINUE WHEN r\.de_extension AND \(r\.grantee = 'PUBLIC' OR r\.grantee = r\.dueno OR r\.grantee = 'inv_dueno'\);/);
    // La fila del dueño consigo mismo se excluye solo cuando el dueño es inv_dueno (como en las relaciones).
    expect(c).toMatch(/\(a\.grantee = p\.proowner AND a\.grantor = p\.proowner AND pg_catalog\.pg_get_userbyid\(p\.proowner\) = 'inv_dueno'\)/);
    for (const mensaje of ["EXECUTE en función", "EXECUTE en función de extensión", "con GRANT OPTION", "otorgado por"]) expect(c, mensaje).toContain(mensaje);
    // El otorgante solo se compara en las propias (el de una de extensión es su dueño, que puede no ser inv_dueno).
    expect(c).toMatch(/IF r\.otorgante <> 'inv_dueno' AND NOT r\.de_extension THEN/);
    // Ninguna lista de roles permitidos para EXECUTE: la única excepción escrita es inv_dueno.
    expect(c).not.toMatch(/roles_con_execute|roles_ejecutan/);
  });

  it("la base actual: dueño inv_dueno y su datacl (CONNECT, CREATE y TEMP) compara con la matriz '*base', con el ACL nulo normalizado por acldefault 'd'", () => {
    const c = sinComentarios(matriz);
    expect(c).toMatch(/FROM pg_catalog\.pg_database d CROSS JOIN LATERAL pg_catalog\.aclexplode\(COALESCE\(d\.datacl, pg_catalog\.acldefault\('d', d\.datdba\)\)\) a/);
    expect(c).toMatch(/WHERE d\.datname = pg_catalog\.current_database\(\)/);
    expect(c).toMatch(/r\.objeto = '\*base' THEN pg_catalog\.format\('%s %s en la base'/);
    expect(c).toMatch(/dueño de la base: %s \(se espera inv_dueno\)/);
    expect(c).toMatch(/\(a\.grantee = d\.datdba AND a\.grantor = d\.datdba AND pg_catalog\.pg_get_userbyid\(d\.datdba\) = 'inv_dueno'\)/);
    expect(c).toMatch(/pg_catalog\.format\('%s %s en la base', fila\[1\], fila\[4\]\)/);
  });

  it("los esquemas: todo esquema distinto de public, pg_catalog, information_schema, pg_toast y los pg_temp_* / pg_toast_temp_* sobra", () => {
    expect(listaPlana(matriz, "esquemas_del_sistema")).toEqual(["public", "pg_catalog", "information_schema", "pg_toast"]);
    const c = sinComentarios(matriz);
    expect(c).toMatch(/NOT n\.nspname = ANY \(esquemas_del_sistema\)/);
    expect(c).toMatch(/NOT pg_catalog\.starts_with\(n\.nspname::text, 'pg_temp_'\)/);
    expect(c).toMatch(/NOT pg_catalog\.starts_with\(n\.nspname::text, 'pg_toast_temp_'\)/);
    expect(c).toContain("esquema ajeno");
  });

  it("los nombres de los mensajes nuevos van con quote_ident (N-5): esquema ajeno, función, dueños, grantee y otorgante de las funciones y la base", () => {
    const c = sinComentarios(matriz);
    for (const fragmento of [
      "pg_catalog.format('esquema ajeno: %s', pg_catalog.quote_ident(r.esquema))",
      "pg_catalog.format('%s(%s)', pg_catalog.quote_ident(p.proname), pg_catalog.pg_get_function_identity_arguments(p.oid)) AS funcion",
      "pg_catalog.format('dueño de la función %s: %s (se espera inv_dueno)', r.funcion, pg_catalog.quote_ident(r.dueno))",
      "pg_catalog.format('dueño de la base: %s (se espera inv_dueno)', pg_catalog.quote_ident(r.dueno))",
      "CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(a.grantee)) END AS grantee",
      "pg_catalog.quote_ident(pg_catalog.pg_get_userbyid(a.grantor)) AS otorgante",
    ])
      expect(c, fragmento).toContain(fragmento);
    // La clave de la base entrecomilla al grantee salvo PUBLIC (que no es un rol).
    expect(c).toMatch(/r\.objeto = '\*base' THEN pg_catalog\.format\('%s %s en la base', CASE WHEN r\.grantee = 'PUBLIC' THEN r\.grantee ELSE pg_catalog\.quote_ident\(r\.grantee\) END, r\.priv\)/);
  });

  it("control positivo: quitar la cláusula de cada regla nueva deja el texto sin ella (las pruebas de integración la miden en PostgreSQL real)", () => {
    const c = sinComentarios(matriz);
    const reglas: Array<[string, string]> = [
      ["lista del guardián", "NOT r.nombre = ANY (funciones_del_arbol)"],
      ["dueño de la función", "r.dueno <> 'inv_dueno'"],
      ["SECURITY DEFINER", "IF r.definidor THEN"],
      ["PUBLIC de los disparadores", "CONTINUE WHEN r.grantee = 'PUBLIC' AND r.es_disparador AND NOT r.de_extension AND NOT r.delegable AND r.otorgante = 'inv_dueno';"],
      ["PUBLIC de las de extensión", "CONTINUE WHEN r.de_extension AND (r.grantee = 'PUBLIC' OR r.grantee = r.dueno OR r.grantee = 'inv_dueno');"],
      ["esquemas ajenos", "NOT n.nspname = ANY (esquemas_del_sistema)"],
      ["datacl", "pg_catalog.aclexplode(COALESCE(d.datacl,"],
    ];
    for (const [nombre, fragmento] of reglas) expect(c, nombre).toContain(fragmento);
  });
});

// ───────────────────────────── T5 · el runbook dice lo mismo que el SQL ─────────────────────────────
describe("verificar-privilegios.sql · T5 docs/despliegue/produccion.md §5 coincide con el encabezado del SQL", () => {
  const doc = leer008("docs/despliegue/produccion.md");
  const seccion = (titulo: string, hasta: string): string => {
    const desde = doc.indexOf(titulo);
    expect(desde, titulo).toBeGreaterThan(-1);
    return doc.slice(desde, doc.indexOf(hasta, desde));
  };
  const aborta = seccion("  - **Qué aborta**", "  - **Qué queda fuera, y por qué:**");
  const fuera = seccion("  - **Qué queda fuera, y por qué:**", "  - **Si aborta**");
  const corre = seccion("- **El migrador corre cuatro pasos**", "  - **Requisito previo");

  it("«Qué aborta» y las dos viñetas siguientes cubren funciones, la base y los esquemas, con su regla", () => {
    const entra = seccion("  - **También aborta, funciones de `public`**", "  - **Qué queda fuera, y por qué:**");
    expect(`${aborta}${entra}`).toMatch(/pg_depend/);
    expect(entra).toMatch(/lista de funciones del guardián del esquema/);
    expect(entra).toMatch(/SECURITY DEFINER/);
    expect(entra).toMatch(/trigger functions can only be called as triggers/);
    expect(entra).toMatch(/proacl/);
    for (const palabra of ["CREATE", "TEMP", "CONNECT", "datacl", "pg_temp_\\*", "pg_toast_temp_\\*", "information_schema", "pg_toast"]) expect(entra, palabra).toMatch(new RegExp(palabra));
  });

  it("«Qué queda fuera» ya no lista funciones, CONNECT/TEMP/CREATE de la base ni otros esquemas, y no deja «pendiente de decisión»; sí lo que sigue fuera", () => {
    // CONNECT/TEMP solo por las OTRAS bases del clúster (N-4); los de la base actual están en «También aborta».
    expect(fuera).toContain("CONNECT/TEMP a PUBLIC en otras bases del clúster");
    expect(fuera.replace("CONNECT/TEMP a PUBLIC en otras bases del clúster", "")).not.toMatch(/EXECUTE de las funciones|ninguna función propia|CONNECT|TEMP|Pendiente de decisión|otros esquemas/);
    for (const palabra of ["pg_default_acl", "tipos y dominios", "objetos grandes", "FDW", "ALTER ROLE … SET", "rolinherit", "rolconnlimit", "rolvaliduntil", "rol que no es conocido"]) expect(fuera, palabra).toContain(palabra);
    // N-3: lo que la matriz no mira de las funciones y de los objetos que las usan.
    for (const palabra of ["operadores", "casts", "agregados propios", "reglas", "políticas RLS", "disparadores de evento", "publicaciones", "prolang", "proconfig", "postgres", "template1"]) expect(fuera, palabra).toContain(palabra);
  });

  it("«También aborta, funciones» dice que SECURITY DEFINER aplica también a las de extensión, la sobrecarga, la limitación residual del lavado con ALTER EXTENSION y la consulta de extensiones del Líder", () => {
    const entra = seccion("  - **También aborta, funciones de `public`**", "  - **Qué queda fuera, y por qué:**");
    expect(entra).toMatch(/`SECURITY DEFINER`.{0,200}también a las de extensión|también a las de extensión.{0,200}`SECURITY DEFINER`/s);
    expect(entra).toMatch(/sobrecarga/);
    expect(entra).toContain("pg_get_function_identity_arguments");
    expect(entra).toMatch(/Limitación residual/);
    expect(entra).toContain("ALTER EXTENSION … ADD FUNCTION");
    expect(entra).toMatch(/lista cerrada de extensiones/);
    expect(entra).toMatch(/exenta de la lista, del dueño y del EXECUTE/);
    // La consulta de las extensiones y sus funciones: el Líder la corre con la matriz, antes de desplegar; vive en el encabezado del SQL.
    expect(entra).toMatch(/consulta de las extensiones/);
    expect(entra).toContain("scripts/verificar-privilegios.sql");
    expect(entra).toMatch(/antes de desplegar/);
    expect(entra).toMatch(/pg_extension/);
    expect(entra).toMatch(/solo lectura/);
  });

  it("el Líder la corre en una transacción READ ONLY justo antes de desplegar y el migrador la corre tal cual", () => {
    expect(corre).toMatch(/El Líder la corre aparte, en una transacción `READ ONLY`, justo antes de desplegar/);
    expect(corre).toMatch(/el migrador la corre tal cual/);
    expect(corre).not.toMatch(/dentro de BEGIN READ ONLY/);
  });

  it("el pie lleva la v2.33 con la hora de Bogotá (-05), encima de la v2.32", () => {
    expect(doc).toMatch(/^> v2\.33 · 2026-12-17 · \d{2}:\d{2} \(-05\) · Inversiones · Desarrollo Inv /m);
    expect(doc.indexOf("> v2.33 ·")).toBeLessThan(doc.indexOf("> v2.32 ·"));
    expect(doc.indexOf("> v2.32 ·")).toBeLessThan(doc.indexOf("> v2.31 ·"));
  });
});
