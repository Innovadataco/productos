// Guardián del esquema (scripts/verificar-esquema.sql): Prisma no ve lo escrito a mano en las migraciones
// (índices parciales, CHECK, EXCLUDE, disparadores, funciones y extensiones) y nadie vigilaba lo que Prisma sí
// crea pero de lo que depende la integridad (índices únicos, llaves primarias y foráneas con su ON DELETE).
// La lista del guardián debe ser EXACTAMENTE la que sale de prisma/migrations: si alguien agrega uno y no lo
// suma, esto se pone rojo. Las definiciones exactas las comprueban contra PostgreSQL real
// tests/integracion/guardian-esquema.test.ts (en el Mac y en el CI) y roles-base.test.ts (solo CI).
// Límites del lector de migraciones (por regex): exige nombres entre comillas (lo hace cumplir una prueba de
// abajo), no modela DROP TABLE ni DROP COLUMN (hoy ninguna migración los usa) ni RENAME (un RENAME COLUMN, como el
// de dividendo_decretado en *_datos_oficiales, no cambia ningún objeto de la lista; uno de índice, restricción o
// disparador lo frena una prueba de abajo) y quita los `--` de comentario sin mirar si caen dentro de un literal.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { leer008, ruta008 } from "./falsos";
import { rolesCreados } from "./roles-creados";

interface Objetos {
  readonly indices: Set<string>;
  readonly restricciones: Set<string>;
  readonly sinValidar: Set<string>;
  readonly llaves: Set<string>;
  readonly llavesSinValidar: Set<string>;
  readonly disparadores: Set<string>;
  readonly funciones: Set<string>;
  readonly extensiones: Set<string>;
}

const migraciones = (): string[] => {
  const dir = ruta008("prisma/migrations");
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort()
    .map((c) => readFileSync(path.join(dir, c, "migration.sql"), "utf8").replace(/--.*$/gm, ""));
};

type Evento = { readonly pos: number; readonly aplicar: (o: Objetos) => void };

/** Los cambios de una migración, en el orden en que aparecen (un DROP seguido de un ADD del mismo nombre deja el objeto). */
function eventos(sql: string): Evento[] {
  const de = (re: RegExp, aplicar: (o: Objetos, m: RegExpMatchArray) => void): Evento[] =>
    [...sql.matchAll(re)].map((m) => ({ pos: m.index ?? 0, aplicar: (o: Objetos) => aplicar(o, m) }));
  return [
    // Índices únicos (de Prisma o a mano) y parciales (a mano).
    ...de(/CREATE\s+UNIQUE\s+INDEX\s+"([^"]+)"/gi, (o, m) => o.indices.add(m[1]!)),
    ...de(/CREATE\s+INDEX\s+"([^"]+)"[^;]*?\bWHERE\b/gi, (o, m) => o.indices.add(m[1]!)),
    // CHECK y EXCLUDE con nombre (también dentro de CREATE TABLE); los NOT VALID quedan aparte hasta su VALIDATE.
    ...de(/CONSTRAINT\s+"([^"]+)"\s+(?:CHECK|EXCLUDE)\b([^;]*)/gi, (o, m) => {
      o.restricciones.add(m[1]!);
      if (/\bNOT\s+VALID\b/i.test(m[2]!)) o.sinValidar.add(m[1]!);
    }),
    // Llaves primarias y foráneas (Prisma las crea; su ON DELETE y ON UPDATE van en la definición).
    ...de(/CONSTRAINT\s+"([^"]+)"\s+(?:PRIMARY\s+KEY|FOREIGN\s+KEY)\b([^;]*)/gi, (o, m) => {
      o.llaves.add(m[1]!);
      if (/\bNOT\s+VALID\b/i.test(m[2]!)) o.llavesSinValidar.add(m[1]!);
    }),
    ...de(/VALIDATE\s+CONSTRAINT\s+"([^"]+)"/gi, (o, m) => {
      o.sinValidar.delete(m[1]!);
      o.llavesSinValidar.delete(m[1]!);
    }),
    ...de(/CREATE\s+(?:CONSTRAINT\s+)?TRIGGER\s+"([^"]+)"/gi, (o, m) => o.disparadores.add(m[1]!)),
    ...de(/CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+"([^"]+)"/gi, (o, m) => o.funciones.add(m[1]!)),
    ...de(/CREATE\s+EXTENSION\s+(?:IF\s+NOT\s+EXISTS\s+)?"([^"]+)"/gi, (o, m) => o.extensiones.add(m[1]!)),
    ...de(/DROP\s+INDEX\s+(?:IF\s+EXISTS\s+)?"([^"]+)"/gi, (o, m) => o.indices.delete(m[1]!)),
    ...de(/DROP\s+CONSTRAINT\s+(?:IF\s+EXISTS\s+)?"([^"]+)"/gi, (o, m) => {
      for (const s of [o.restricciones, o.sinValidar, o.llaves, o.llavesSinValidar]) s.delete(m[1]!);
    }),
    ...de(/DROP\s+TRIGGER\s+(?:IF\s+EXISTS\s+)?"([^"]+)"/gi, (o, m) => o.disparadores.delete(m[1]!)),
    ...de(/DROP\s+FUNCTION\s+(?:IF\s+EXISTS\s+)?"([^"]+)"/gi, (o, m) => o.funciones.delete(m[1]!)),
  ].sort((a, b) => a.pos - b.pos);
}

/** Recorre las migraciones en orden y devuelve lo que sigue vivo al final. */
function desdeMigraciones(): Objetos {
  const o: Objetos = {
    indices: new Set(), restricciones: new Set(), sinValidar: new Set(), llaves: new Set(), llavesSinValidar: new Set(),
    disparadores: new Set(), funciones: new Set(), extensiones: new Set(),
  };
  for (const sql of migraciones()) for (const e of eventos(sql)) e.aplicar(o);
  return o;
}

const guardian = leer008("scripts/verificar-esquema.sql");
const bloque = (nombre: string): string => {
  const m = new RegExp(`\\b${nombre}\\s+text\\[\\]\\s*:=\\s*ARRAY\\[([\\s\\S]*?)\\];`).exec(guardian);
  if (!m) throw new Error(`falta la lista ${nombre} en verificar-esquema.sql`);
  return m[1]!;
};
/** Nombres de una lista de filas ['tabla', 'nombre', …] (columna 2) o ['nombre', …] (columna 1). */
const nombres = (lista: string, columna: 1 | 2): string[] =>
  [...bloque(lista).matchAll(/\[\s*'((?:[^']|'')*)'\s*,\s*'((?:[^']|'')*)'/g)].map((m) => m[columna]!);
/** Elementos de una lista plana de textos: ARRAY['a', 'b']. */
const planos = (lista: string): string[] => [...bloque(lista).matchAll(/'((?:[^']|'')*)'/g)].map((m) => m[1]!);

describe("verificar-esquema.sql coincide con las migraciones", () => {
  const esperado = desdeMigraciones();
  const casos: Array<[string, Set<string>, 1 | 2]> = [
    ["indices", esperado.indices, 2],
    ["restricciones", esperado.restricciones, 2],
    ["llaves", esperado.llaves, 2],
    ["disparadores", esperado.disparadores, 2],
    ["funciones", esperado.funciones, 1],
  ];
  for (const [lista, conjunto, columna] of casos) {
    it(`${lista}: misma lista, sin repetidos`, () => {
      const enGuardian = nombres(lista, columna);
      expect(conjunto.size).toBeGreaterThan(0);
      expect(new Set(enGuardian).size).toBe(enGuardian.length);
      expect([...enGuardian].sort()).toEqual([...conjunto].sort());
    });
  }

  it("indices: trae cada índice único de Prisma del que depende la idempotencia, y los del TOTP", () => {
    expect(nombres("indices", 2)).toEqual(
      expect.arrayContaining([
        "fila_fuente_tipoFuente_claveNatural_ocurrencia_key",
        "orden_filaFuenteId_key",
        "dividendo_filaFuenteId_key",
        "movimiento_caja_filaFuenteId_key",
        "certificacion_fechaCorte_key",
        "lote_ordenId_key",
        "evento_corporativo_tipo_origenId_destinoId_fecha_key",
        "codigo_recuperacion_codigoHash_key",
        "token_acceso_tokenHash_key",
      ]),
    );
  });

  it("sin_validar: justo los CHECK que nacen NOT VALID y ninguna migración valida todavía", () => {
    const enGuardian = planos("sin_validar");
    expect(new Set(enGuardian).size).toBe(enGuardian.length);
    expect([...enGuardian].sort()).toEqual([...esperado.sinValidar].sort());
    for (const nombre of enGuardian) expect(esperado.restricciones.has(nombre), nombre).toBe(true);
  });

  it("ninguna FK queda NOT VALID al final de las migraciones (el guardián las exige validadas)", () => {
    expect([...esperado.llavesSinValidar]).toEqual([]);
  });

  it("las migraciones nombran entre comillas cada índice, disparador, función, extensión y restricción (si no, esta prueba no los vería)", () => {
    const sinComillas = migraciones().flatMap((sql) => [
      ...sql.matchAll(/\bCREATE\s+(?:UNIQUE\s+)?INDEX\s+(?!(?:CONCURRENTLY\s+)?(?:IF\s+NOT\s+EXISTS\s+)?")\S+/gi),
      ...sql.matchAll(/\bCREATE\s+(?:CONSTRAINT\s+)?TRIGGER\s+(?!")\S+/gi),
      ...sql.matchAll(/\bCREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?!")\S+/gi),
      ...sql.matchAll(/\bCREATE\s+EXTENSION\s+(?!(?:IF\s+NOT\s+EXISTS\s+)?")\S+/gi),
      ...sql.matchAll(/\bCONSTRAINT\s+(?!")\S+\s+(?:CHECK|EXCLUDE|PRIMARY|FOREIGN|UNIQUE)\b/gi),
    ]).map((m) => m[0]);
    expect(sinComillas).toEqual([]);
  });

  it("extensiones: las mismas que crean las migraciones (btree_gist y citext)", () => {
    const enGuardian = planos("extensiones");
    expect(enGuardian.sort()).toEqual([...esperado.extensiones].sort());
    expect(enGuardian).toEqual(expect.arrayContaining(["btree_gist", "citext"]));
  });

  it("ninguna migración renombra un índice, una restricción ni un disparador (el lector no los seguiría)", () => {
    const renombres = migraciones().flatMap((sql) => [
      ...sql.matchAll(/\bALTER\s+INDEX\b[^;]*\bRENAME\b/gi),
      ...sql.matchAll(/\bRENAME\s+CONSTRAINT\b/gi),
      ...sql.matchAll(/\bALTER\s+TRIGGER\b[^;]*\bRENAME\b/gi),
    ]).map((m) => m[0]);
    expect(renombres).toEqual([]);
  });

  it("las migraciones no traen CHECK ni EXCLUDE sin nombre (el guardián no podría seguirlos)", () => {
    for (const sql of migraciones()) {
      for (const sentencia of sql.split(";")) {
        for (const m of sentencia.matchAll(/\b(?:CHECK\s*\(|EXCLUDE\s+USING\b)/gi)) {
          const antes = sentencia.slice(0, m.index).trimEnd();
          expect(antes, sentencia.slice(0, 120)).toMatch(/CONSTRAINT\s+"[^"]+"$/i);
        }
      }
    }
  });

  it("compara definiciones exactas, validación, índices vivos, disparadores exactos y sin sobrantes, y el md5 de las funciones", () => {
    for (const patron of [
      /pg_get_indexdef/, /indisunique/, /indisvalid/, /indisready/, /indislive/,
      /pg_get_constraintdef/, /convalidated/, /contype IN \('c', 'x'\)/, /contype IN \('p', 'f'\)/,
      /pg_get_triggerdef/, /tgisinternal/, /tgenabled/, /habilitado NOT IN \('O', 'A'\)/,
      /md5\(p\.prosrc\)/, /pg_extension/, /RAISE EXCEPTION/,
    ]) {
      expect(guardian).toMatch(patron);
    }
  });

  // Una función SECURITY DEFINER o con otro search_path no cambia su md5 (prosrc), pero en una función de los
  // disparadores de integridad de precios eximiría a todos: dentro de una DEFINER, current_user es el dueño.
  it("de cada función exige una sola con ese nombre, que no sea SECURITY DEFINER y su SET exacto (proconfig)", () => {
    for (const patron of [/count\(\*\)/, /p\.prosecdef/, /p\.proconfig/, /n_funciones > 1/]) expect(guardian).toMatch(patron);
    const filas = [...bloque("funciones").matchAll(/\[\s*'([^']*)'\s*,\s*'([0-9a-f]{32})'\s*,\s*'([^']*)'\s*\]/g)];
    expect(filas.length).toBe(nombres("funciones", 1).length);
    const config = new Map(filas.map((m) => [m[1]!, m[3]!]));
    // Alertas: las dos de la inserción (SECURITY INVOKER) llevan el mismo search_path fijo; la del instante de umbral_version, ninguno.
    for (const nombre of ["inv_precio_cierre_insercion", "inv_retiro_vigente", "inv_valor_unidad_fondo_insercion", "inv_alerta_insercion", "inv_alerta_vista_insercion", "inv_umbral_version_autor", "inv_umbral_version_instante", "inv_umbral_senal_version_autor", "inv_umbral_senal_version_instante"]) {
      expect(config.get(nombre), nombre).toBe("search_path=pg_catalog, public, pg_temp");
    }
    // inv_solo_retiro (datos oficiales) no lee tablas: solo pg_catalog, con pg_temp al final.
    expect(config.get("inv_solo_retiro")).toBe("search_path=pg_catalog, pg_temp");
    const conSet = new Set(["inv_retiro_vigente", "inv_solo_retiro"]);
    for (const [nombre, valor] of config) if (!nombre.startsWith("inv_precio_") && !nombre.startsWith("inv_valor_") && !nombre.startsWith("inv_alerta_") && !nombre.startsWith("inv_umbral_version_") && !nombre.startsWith("inv_umbral_senal_version_") && !nombre.startsWith("inv_correccion_") && !nombre.startsWith("inv_decretos_") && !nombre.startsWith("inv_esperados_") && !nombre.startsWith("inv_dividendo_yahoo_") && !nombre.startsWith("inv_simulacion_guardada_") && !conSet.has(nombre)) expect(valor, nombre).toBe("");
  });

  // La exención de los disparadores de integridad es «tener los privilegios del dueño»: si inv_precios o inv_app
  // fueran miembros del dueño de esas tablas (GRANT inv_dueno TO …), quedarían eximidos (o con SET ROLE, dueños).
  it("exige que inv_app e inv_precios no sean miembros del dueño de precio_cierre ni de valor_unidad_fondo", () => {
    expect(guardian).toMatch(/WHERE r\.rolname IN \('inv_app', 'inv_precios'\)/);
    expect(guardian).toMatch(/pg_has_role\(r\.oid, c\.relowner, 'MEMBER'\)/);
    expect(guardian).toMatch(/to_regclass\('public\.precio_cierre'\), to_regclass\('public\.valor_unidad_fondo'\)/);
  });

  // D-039 F1: la exención del dueño también cubre umbral_senal_version, para los cinco roles de servicio.
  it("exige que ningún rol de servicio (ni inv_lectura) sea miembro del dueño de umbral_senal_version", () => {
    const m = /FROM pg_roles r CROSS JOIN pg_class c\s+WHERE r\.rolname IN \(([^)]*)\)\s+AND c\.oid[^\n]*umbral_senal_version[^\n]*\n\s+AND pg_has_role\(r\.oid, c\.relowner, 'MEMBER'\)/.exec(guardian);
    expect(m).not.toBeNull();
    for (const rol of ["inv_app", "inv_ia", "inv_precios", "inv_alertas", "inv_lectura"]) expect(m![1]).toContain(`'${rol}'`);
  });

  it("umbral_senal_version: sus objetos están en el guardián (índice, CHECK, llave, disparadores y funciones)", () => {
    expect(nombres("indices", 2)).toContain("umbral_senal_version_version_key");
    expect(nombres("restricciones", 2)).toEqual(expect.arrayContaining(["version", "dividendo", "comision", "historia", "puntas", "banda", "banda_tolerancia", "motivo", "autor"].map((x) => `umbral_senal_version_${x}_chk`)));
    expect(nombres("llaves", 2)).toEqual(expect.arrayContaining(["umbral_senal_version_pkey", "umbral_senal_version_autorId_fkey"]));
    expect(nombres("disparadores", 2)).toEqual(expect.arrayContaining(["umbral_senal_version_solo_insercion", "umbral_senal_version_instante", "umbral_senal_version_autor", "umbral_senal_version_secuencia"]));
    expect(nombres("funciones", 1)).toEqual(expect.arrayContaining(["inv_umbral_senal_version_instante", "inv_umbral_senal_version_autor", "inv_umbral_senal_version_secuencia"]));
  });

  it("umbral_senal_version: el md5 de sus tres funciones es el de su cuerpo en la migración", () => {
    const dir = readdirSync(ruta008("prisma/migrations")).find((d) => d.endsWith("_umbrales_senales"))!;
    const migracion = leer008(`prisma/migrations/${dir}/migration.sql`);
    for (const f of ["inv_umbral_senal_version_instante", "inv_umbral_senal_version_autor", "inv_umbral_senal_version_secuencia"]) {
      const cuerpo = new RegExp(`CREATE FUNCTION "${f}"\\(\\) RETURNS trigger LANGUAGE plpgsql\\nSET search_path = pg_catalog, public, pg_temp AS \\$\\$([\\s\\S]*?)\\$\\$;`).exec(migracion)?.[1];
      expect(cuerpo, f).toBeDefined();
      expect(new RegExp(`\\['${f}', '([0-9a-f]{32})', 'search_path=pg_catalog, public, pg_temp'\\]`).exec(guardian)?.[1], f).toBe(createHash("md5").update(cuerpo!).digest("hex"));
    }
  });

  // D-039 F1 v2: el guardián vigila el TIPO de cada columna de umbral_senal_version (un entero que pasa a decimal, o un numeric(5,2) que cambia de escala,
  // no los atrapa ninguna otra pieza), y esa lista es la misma de la migración.
  it("umbral_senal_version: el guardián vigila el tipo de cada columna y coincide con la migración", () => {
    const tipos = [...bloque("tipos_columnas").matchAll(/\[\s*'umbral_senal_version'\s*,\s*'(\w+)'\s*,\s*'([^']+)'\s*\]/g)].map((m) => `${m[1]}:${m[2]}`).sort();
    const dir = readdirSync(ruta008("prisma/migrations")).find((n) => n.endsWith("_umbrales_senales"))!;
    const sql = readFileSync(path.join(ruta008("prisma/migrations"), dir, "migration.sql"), "utf8").replace(/--.*$/gm, "");
    const cuerpo = /CREATE TABLE "umbral_senal_version" \(([\s\S]*?)\n\);/.exec(sql)?.[1] ?? "";
    // E3' T1: la columna de la tolerancia entra por una migración aparte (ADD COLUMN), con su tipo.
    const dirTol = readdirSync(ruta008("prisma/migrations")).find((n) => n.endsWith("_umbrales_senales_banda_tolerancia"))!;
    const sqlTol = readFileSync(path.join(ruta008("prisma/migrations"), dirTol, "migration.sql"), "utf8").replace(/--.*$/gm, "");
    const agregadas = [...sqlTol.matchAll(/ADD COLUMN\s+"(\w+)"\s+(INTEGER|TEXT|DECIMAL\(5,2\)|TIMESTAMPTZ\(6\))/g)].map((m) => `${m[1]}:${m[2] === "DECIMAL(5,2)" ? "numeric(5,2)" : m[2]}`);
    const traduce: Record<string, string> = { INTEGER: "integer", TEXT: "text", "DECIMAL(5,2)": "numeric(5,2)", "TIMESTAMPTZ(6)": "timestamp(6) with time zone" };
    const esperado = [...cuerpo.matchAll(/^\s+"(\w+)"\s+(INTEGER|TEXT|DECIMAL\(5,2\)|TIMESTAMPTZ\(6\))/gm)].map((m) => `${m[1]}:${traduce[m[2]!]}`).concat(agregadas).sort();
    expect(esperado).toHaveLength(11);
    expect(tipos).toContain("puntasBandaToleranciaPct:numeric(5,2)");
    expect(tipos).toEqual(esperado);
    expect(guardian).toMatch(/format_type\(a\.atttypid, a\.atttypmod\)/);
  });

  it("ninguna migración crea una función SECURITY DEFINER", () => {
    for (const sql of migraciones()) expect(sql).not.toMatch(/SECURITY\s+DEFINER/i);
  });

  it("el migrador lo corre después de migrate deploy y antes de los privilegios", () => {
    const migrar = leer008("docker/migrar.sh");
    const a = migrar.indexOf("node_modules/.bin/prisma migrate deploy");
    const b = migrar.indexOf("--file scripts/verificar-esquema.sql");
    const c = migrar.indexOf("--file docker/migrador/privilegios.sql");
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeGreaterThan(b);
  });
});

// Fase E (E3): inv_ia (el servicio de los resúmenes con IA) y resumen_ia. El disparador del instante de resumen_ia exime
// a quien tenga los privilegios del dueño: si inv_ia, inv_app o inv_precios fueran miembros de él, con SET ROLE fijarían
// la hora del registro; e inv_ia no puede ser miembro del dueño de ninguna de las tablas con disparadores que eximen al
// dueño. Va en un bloque propio (el de inv_app e inv_precios queda como estaba).
describe("guardián del esquema: inv_ia y resumen_ia", () => {
  const guardian = leer008("scripts/verificar-esquema.sql");

  it("revisa que inv_ia, inv_app e inv_precios no sean miembros del dueño de resumen_ia ni inv_ia del de las demás", () => {
    const m = /WHERE r\.rolname IN \('inv_ia', 'inv_app', 'inv_precios'\)\s+AND c\.oid IN \(([^)]*(?:\)[^)]*)*?)\)\s+AND \(r\.rolname = 'inv_ia' OR c\.oid = to_regclass\('public\.resumen_ia'\)\)\s+AND pg_has_role\(r\.oid, c\.relowner, 'MEMBER'\)/.exec(guardian);
    expect(m, "bloque de membresía de inv_ia").not.toBeNull();
    const tablas = [...m![1]!.matchAll(/to_regclass\('public\.([a-z_]+)'\)/g)].map((x) => x[1]);
    expect(tablas.sort()).toEqual(["decision", "enlace_decision_orden", "plan_version", "precio_cierre", "resumen_ia", "valor_unidad_fondo"]);
  });

  it("exige el índice único parcial de los PUBLICADO, los dos disparadores y la función del instante de resumen_ia", () => {
    expect(guardian).toMatch(/\['resumen_ia', 'resumen_ia_publicado_key', 'CREATE UNIQUE INDEX resumen_ia_publicado_key ON public\.resumen_ia USING btree \(tipo, "fechaNegocio", "hechosHash", "promptHash", "modeloDigest"\) WHERE \(estado = ''PUBLICADO''::"EstadoResumenIa"\)'\]/);
    expect(guardian).toMatch(/\['resumen_ia', 'resumen_ia_solo_insercion', 'CREATE TRIGGER resumen_ia_solo_insercion BEFORE DELETE OR UPDATE ON public\.resumen_ia FOR EACH ROW EXECUTE FUNCTION inv_solo_insercion\(\)'\]/);
    expect(guardian).toMatch(/\['resumen_ia', 'resumen_ia_instante', 'CREATE TRIGGER resumen_ia_instante BEFORE INSERT ON public\.resumen_ia FOR EACH ROW EXECUTE FUNCTION inv_resumen_ia_instante\(\)'\]/);
    expect(guardian).toMatch(/\['inv_resumen_ia_instante', '[0-9a-f]{32}', ''\]/);
  });
});

// Fase E (E8): config_ia. El disparador de su instante exime al dueño, como los demás: ni inv_app (la pantalla que la
// escribe), ni inv_ia (el servicio que la lee), ni inv_precios pueden ser miembros del dueño de config_ia. Bloque propio.
describe("guardián del esquema: config_ia", () => {
  const guardian = leer008("scripts/verificar-esquema.sql");

  it("revisa que inv_app, inv_ia e inv_precios no sean miembros del dueño de config_ia", () => {
    expect(guardian).toMatch(/WHERE r\.rolname IN \('inv_app', 'inv_ia', 'inv_precios'\)\s+AND c\.oid = to_regclass\('public\.config_ia'\)\s+AND pg_has_role\(r\.oid, c\.relowner, 'MEMBER'\)/);
  });

  it("exige la solo inserción, el instante, su función y la unicidad de la versión de config_ia", () => {
    expect(guardian).toMatch(/\['config_ia', 'config_ia_solo_insercion', 'CREATE TRIGGER config_ia_solo_insercion BEFORE DELETE OR UPDATE ON public\.config_ia FOR EACH ROW EXECUTE FUNCTION inv_solo_insercion\(\)'\]/);
    expect(guardian).toMatch(/\['config_ia', 'config_ia_instante', 'CREATE TRIGGER config_ia_instante BEFORE INSERT ON public\.config_ia FOR EACH ROW EXECUTE FUNCTION inv_config_ia_instante\(\)'\]/);
    expect(guardian).toMatch(/\['config_ia', 'config_ia_version_key', 'CREATE UNIQUE INDEX config_ia_version_key ON public\.config_ia USING btree \(version\)'\]/);
    // El mismo código que la del plan (fija "creadaEn"): el mismo md5.
    const md5 = (f: string) => new RegExp(`\\['${f}', '([0-9a-f]{32})', ''\\]`).exec(guardian)?.[1];
    expect(md5("inv_config_ia_instante")).toBeDefined();
    expect(md5("inv_config_ia_instante")).toBe(md5("inv_plan_version_instante"));
  });
});

// Fase E (O5): tarifa_comision. El disparador de su instante exime al dueño, como los demás: ni inv_app (la pantalla que
// la escribe), ni inv_ia, ni inv_precios pueden ser miembros del dueño de tarifa_comision. Bloque propio.
describe("guardián del esquema: tarifa_comision", () => {
  const guardian = leer008("scripts/verificar-esquema.sql");

  it("revisa que inv_app, inv_ia e inv_precios no sean miembros del dueño de tarifa_comision", () => {
    expect(guardian).toMatch(/WHERE r\.rolname IN \('inv_app', 'inv_ia', 'inv_precios'\)\s+AND c\.oid = to_regclass\('public\.tarifa_comision'\)\s+AND pg_has_role\(r\.oid, c\.relowner, 'MEMBER'\)/);
  });

  it("exige la solo inserción, el instante, su función, la unicidad de la versión y las CHECK de tarifa_comision", () => {
    expect(guardian).toMatch(/\['tarifa_comision', 'tarifa_comision_solo_insercion', 'CREATE TRIGGER tarifa_comision_solo_insercion BEFORE DELETE OR UPDATE ON public\.tarifa_comision FOR EACH ROW EXECUTE FUNCTION inv_solo_insercion\(\)'\]/);
    expect(guardian).toMatch(/\['tarifa_comision', 'tarifa_comision_instante', 'CREATE TRIGGER tarifa_comision_instante BEFORE INSERT ON public\.tarifa_comision FOR EACH ROW EXECUTE FUNCTION inv_tarifa_comision_instante\(\)'\]/);
    expect(guardian).toMatch(/\['tarifa_comision', 'tarifa_comision_version_key', 'CREATE UNIQUE INDEX tarifa_comision_version_key ON public\.tarifa_comision USING btree \(version\)'\]/);
    for (const c of ["cargos", "comisionista", "iva", "montos", "motivo", "porcentaje", "version"]) expect(guardian).toContain(`['tarifa_comision', 'tarifa_comision_${c}_chk', 'CHECK `);
    // El mismo código que la del plan (fija "creadaEn"): el mismo md5.
    const md5 = (f: string) => new RegExp(`\\['${f}', '([0-9a-f]{32})', ''\\]`).exec(guardian)?.[1];
    expect(md5("inv_tarifa_comision_instante")).toBeDefined();
    expect(md5("inv_tarifa_comision_instante")).toBe(md5("inv_plan_version_instante"));
  });
});

// Precios cada minuto: precio_intradia. Solo inserción de hecho (UPDATE nunca; DELETE solo de lo de más de 60 días), la
// hora de traída y los topes los pone la base para todo rol que no sea el dueño. Ni inv_app, ni inv_ia, ni inv_precios
// pueden ser miembros del dueño (los disparadores eximen al dueño). Bloque propio.
describe("guardián del esquema: precio_intradia", () => {
  const guardian = leer008("scripts/verificar-esquema.sql");

  it("revisa que inv_app, inv_ia e inv_precios no sean miembros del dueño de precio_intradia", () => {
    expect(guardian).toMatch(/WHERE r\.rolname IN \('inv_app', 'inv_ia', 'inv_precios'\)\s+AND c\.oid = to_regclass\('public\.precio_intradia'\)\s+AND pg_has_role\(r\.oid, c\.relowner, 'MEMBER'\)/);
  });

  it("exige los dos disparadores, sus dos funciones (sin SECURITY DEFINER y con su search_path), la unicidad y las CHECK", () => {
    expect(guardian).toMatch(/\['precio_intradia', 'precio_intradia_insercion', 'CREATE TRIGGER precio_intradia_insercion BEFORE INSERT ON public\.precio_intradia FOR EACH ROW EXECUTE FUNCTION inv_precio_intradia_insercion\(\)'\]/);
    expect(guardian).toMatch(/\['precio_intradia', 'precio_intradia_retiro', 'CREATE TRIGGER precio_intradia_retiro BEFORE DELETE OR UPDATE ON public\.precio_intradia FOR EACH ROW EXECUTE FUNCTION inv_precio_intradia_retiro\(\)'\]/);
    expect(guardian).toMatch(/\['precio_intradia', 'precio_intradia_instrumentoId_instante_fuente_key', 'CREATE UNIQUE INDEX "precio_intradia_instrumentoId_instante_fuente_key" ON public\.precio_intradia USING btree \("instrumentoId", instante, fuente\)'\]/);
    expect(guardian).toContain("['precio_intradia', 'precio_intradia_precio_chk', 'CHECK ");
    expect(guardian).toContain("['precio_intradia', 'precio_intradia_fuente_chk', 'CHECK ");
    expect(guardian).toContain("['precio_intradia', 'precio_intradia_pkey', 'PRIMARY KEY (id)']");
    expect(guardian).toContain("['precio_intradia', 'precio_intradia_instrumentoId_fkey', 'FOREIGN KEY");
    for (const f of ["inv_precio_intradia_insercion", "inv_precio_intradia_retiro"]) {
      expect(guardian).toMatch(new RegExp(`\\['${f}', '[0-9a-f]{32}', 'search_path=pg_catalog, public, pg_temp'\\]`));
    }
  });
});

// El último negocio de la meta de Yahoo: precio_negocio. Mismo reparto que precio_intradia: solo inserción de hecho (UPDATE nunca;
// DELETE solo de lo de más de 60 días), y la fuente, la hora de traída, el día y el futuro los pone o acota la base para todo rol
// que no sea el dueño. Ni inv_app, ni inv_ia, ni inv_precios, ni inv_alertas pueden ser miembros del dueño. Bloque propio.
describe("guardián del esquema: precio_negocio", () => {
  const guardian = leer008("scripts/verificar-esquema.sql");

  it("revisa que ningún rol (inv_app, inv_ia, inv_precios, inv_alertas) sea miembro del dueño de precio_negocio", () => {
    expect(guardian).toMatch(/WHERE r\.rolname IN \('inv_app', 'inv_ia', 'inv_precios', 'inv_alertas'\)\s+AND c\.oid = to_regclass\('public\.precio_negocio'\)\s+AND pg_has_role\(r\.oid, c\.relowner, 'MEMBER'\)/);
  });

  it("exige los dos disparadores, sus dos funciones (sin SECURITY DEFINER y con su search_path), la unicidad, las CHECK, la llave primaria y la de la especie", () => {
    expect(guardian).toMatch(/\['precio_negocio', 'precio_negocio_insercion', 'CREATE TRIGGER precio_negocio_insercion BEFORE INSERT ON public\.precio_negocio FOR EACH ROW EXECUTE FUNCTION inv_precio_negocio_insercion\(\)'\]/);
    expect(guardian).toMatch(/\['precio_negocio', 'precio_negocio_retiro', 'CREATE TRIGGER precio_negocio_retiro BEFORE DELETE OR UPDATE ON public\.precio_negocio FOR EACH ROW EXECUTE FUNCTION inv_precio_negocio_retiro\(\)'\]/);
    expect(guardian).toMatch(/\['precio_negocio', 'precio_negocio_instrumentoId_instante_fuente_key', 'CREATE UNIQUE INDEX "precio_negocio_instrumentoId_instante_fuente_key" ON public\.precio_negocio USING btree \("instrumentoId", instante, fuente\)'\]/);
    expect(guardian).toContain("['precio_negocio', 'precio_negocio_precio_chk', 'CHECK ");
    expect(guardian).toContain("['precio_negocio', 'precio_negocio_fuente_chk', 'CHECK ");
    expect(guardian).toContain("['precio_negocio', 'precio_negocio_pkey', 'PRIMARY KEY (id)']");
    expect(guardian).toContain("['precio_negocio', 'precio_negocio_instrumentoId_fkey', 'FOREIGN KEY");
    for (const f of ["inv_precio_negocio_insercion", "inv_precio_negocio_retiro"]) {
      expect(guardian).toMatch(new RegExp(`\\['${f}', '[0-9a-f]{32}', 'search_path=pg_catalog, public, pg_temp'\\]`));
    }
  });

  it("las funciones de precio_negocio llevan su propio md5: no se copia el de las de precio_intradia", () => {
    const md5 = (f: string) => new RegExp(`\\['${f}', '([0-9a-f]{32})'`).exec(guardian)?.[1];
    expect(md5("inv_precio_negocio_insercion")).toBeDefined();
    expect(md5("inv_precio_negocio_insercion")).not.toBe(md5("inv_precio_intradia_insercion"));
    expect(md5("inv_precio_negocio_retiro")).not.toBe(md5("inv_precio_intradia_retiro"));
  });
});

// Las correcciones registradas del pedido final: correccion_precio_intradia. Solo inserción de hecho (UPDATE nunca; DELETE solo de lo de más de
// 60 días) y la inserción la acota la base para todo rol que no sea el dueño. Ni inv_app, ni inv_ia, ni inv_precios, ni inv_alertas pueden ser
// miembros del dueño. Bloque propio.
describe("guardián del esquema: correccion_precio_intradia", () => {
  const guardian = leer008("scripts/verificar-esquema.sql");
  const T = "correccion_precio_intradia";

  it("revisa que ningún rol (inv_app, inv_ia, inv_precios, inv_alertas) sea miembro del dueño de la tabla", () => {
    expect(guardian).toMatch(/WHERE r\.rolname IN \('inv_app', 'inv_ia', 'inv_precios', 'inv_alertas'\)\s+AND c\.oid = to_regclass\('public\.correccion_precio_intradia'\)\s+AND pg_has_role\(r\.oid, c\.relowner, 'MEMBER'\)/);
  });

  it("exige los dos disparadores, sus dos funciones (sin SECURITY DEFINER y con su search_path), la unicidad, las CHECK, la llave primaria y la de la barra", () => {
    expect(guardian).toContain(`['${T}', '${T}_insercion', 'CREATE TRIGGER ${T}_insercion BEFORE INSERT ON public.${T} FOR EACH ROW EXECUTE FUNCTION inv_${T}_insercion()']`);
    expect(guardian).toContain(`['${T}', '${T}_retiro', 'CREATE TRIGGER ${T}_retiro BEFORE DELETE OR UPDATE ON public.${T} FOR EACH ROW EXECUTE FUNCTION inv_${T}_retiro()']`);
    expect(guardian).toContain(`['${T}', '${T}_precioIntradiaId_secuencia_key', 'CREATE UNIQUE INDEX "${T}_precioIntradiaId_secuencia_key" ON public.${T} USING btree ("precioIntradiaId", secuencia)']`);
    for (const c of ["precio_chk", "secuencia_chk", "cambio_chk", "fuente_chk"]) expect(guardian, c).toContain(`['${T}', '${T}_${c}', 'CHECK `);
    expect(guardian).toContain(`['${T}', '${T}_pkey', 'PRIMARY KEY (id)']`);
    expect(guardian).toContain(`['${T}', '${T}_precioIntradiaId_fkey', 'FOREIGN KEY ("precioIntradiaId") REFERENCES precio_intradia(id) ON UPDATE RESTRICT ON DELETE RESTRICT']`);
    for (const f of [`inv_${T}_insercion`, `inv_${T}_retiro`]) {
      expect(guardian).toMatch(new RegExp(`\\['${f}', '[0-9a-f]{32}', 'search_path=pg_catalog, public, pg_temp'\\]`));
    }
  });

  it("la secuencia tiene tope de 10 (CHECK BETWEEN 1 AND 10) y el guardián exige que toda función escrita a mano sea VOLATILE", () => {
    expect(guardian).toContain(`['${T}', '${T}_secuencia_chk', 'CHECK (((secuencia >= 1) AND (secuencia <= 10)))']`);
    expect(guardian).toMatch(/provolatile/);
    expect(guardian).toMatch(/bool_or\(p\.provolatile <> 'v'\)/);
  });

  it("las funciones llevan su propio md5: no se copia el de las de precio_negocio ni el de las de precio_intradia", () => {
    const md5 = (f: string) => new RegExp(`\\['${f}', '([0-9a-f]{32})'`).exec(guardian)?.[1];
    expect(md5(`inv_${T}_insercion`)).toBeDefined();
    const otros = ["inv_precio_negocio_insercion", "inv_precio_negocio_retiro", "inv_precio_intradia_insercion", "inv_precio_intradia_retiro"].map(md5);
    expect(otros).not.toContain(md5(`inv_${T}_insercion`));
    expect(otros).not.toContain(md5(`inv_${T}_retiro`));
  });
});


// El historial de dividendos de Yahoo: dividendo_yahoo. Solo inserción y PERMANENTE (todo UPDATE y todo DELETE se rechaza, salvo el dueño con
// la marca), y la inserción la acota la base para todo rol que no sea el dueño (fuente, hora de traída, futuro, antigüedad). Ni inv_app, ni
// inv_ia, ni inv_precios (que la escribe), ni inv_alertas pueden ser miembros del dueño. Bloque propio.
describe("guardián del esquema: dividendo_yahoo", () => {
  const guardian = leer008("scripts/verificar-esquema.sql");
  const T = "dividendo_yahoo";

  it("revisa que ningún rol (inv_app, inv_ia, inv_precios, inv_alertas) sea miembro del dueño de la tabla", () => {
    expect(guardian).toMatch(/WHERE r\.rolname IN \('inv_app', 'inv_ia', 'inv_precios', 'inv_alertas'\)\s+AND c\.oid = to_regclass\('public\.dividendo_yahoo'\)\s+AND pg_has_role\(r\.oid, c\.relowner, 'MEMBER'\)/);
  });

  it("exige los dos disparadores, sus dos funciones (sin SECURITY DEFINER y con su search_path), la unicidad con el valor, las CHECK, la llave primaria y la de la especie", () => {
    expect(guardian).toContain(`['${T}', '${T}_insercion', 'CREATE TRIGGER ${T}_insercion BEFORE INSERT ON public.${T} FOR EACH ROW EXECUTE FUNCTION inv_${T}_insercion()']`);
    expect(guardian).toContain(`['${T}', '${T}_retiro', 'CREATE TRIGGER ${T}_retiro BEFORE DELETE OR UPDATE ON public.${T} FOR EACH ROW EXECUTE FUNCTION inv_${T}_retiro()']`);
    expect(guardian).toContain(`['${T}', '${T}_instrumentoId_instante_valor_fuente_key', 'CREATE UNIQUE INDEX "${T}_instrumentoId_instante_valor_fuente_key" ON public.${T} USING btree ("instrumentoId", instante, valor, fuente)']`);
    expect(guardian).toContain(`['${T}', '${T}_valor_chk', 'CHECK (((valor > (0)::numeric) AND (valor <= (10000000)::numeric)))']`);
    expect(guardian).toContain(`['${T}', '${T}_fuente_chk', 'CHECK `);
    expect(guardian).toContain(`['${T}', '${T}_pkey', 'PRIMARY KEY (id)']`);
    expect(guardian).toContain(`['${T}', '${T}_instrumentoId_fkey', 'FOREIGN KEY ("instrumentoId") REFERENCES instrumento(id) ON UPDATE RESTRICT ON DELETE RESTRICT']`);
    for (const f of [`inv_${T}_insercion`, `inv_${T}_retiro`]) {
      expect(guardian).toMatch(new RegExp(`\\['${f}', '[0-9a-f]{32}', 'search_path=pg_catalog, public, pg_temp'\\]`));
    }
  });

  it("las funciones llevan su propio md5: no se copia el de las de precio_negocio ni el de las de precio_intradia", () => {
    const md5 = (f: string) => new RegExp(`\\['${f}', '([0-9a-f]{32})'`).exec(guardian)?.[1];
    expect(md5(`inv_${T}_insercion`)).toBeDefined();
    expect(md5(`inv_${T}_retiro`)).toBeDefined();
    const otros = ["inv_precio_negocio_insercion", "inv_precio_negocio_retiro", "inv_precio_intradia_insercion", "inv_precio_intradia_retiro"].map(md5);
    expect(otros).not.toContain(md5(`inv_${T}_insercion`));
    expect(otros).not.toContain(md5(`inv_${T}_retiro`));
  });

  it("el md5 de cada función es el de su cuerpo en la migración (md5 de prosrc: lo que está entre los $$)", () => {
    const dirs = readdirSync(ruta008("prisma/migrations"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
    const migracion = leer008(`prisma/migrations/${dirs.find((d) => d.endsWith("_dividendo_yahoo"))!}/migration.sql`);
    for (const f of [`inv_${T}_insercion`, `inv_${T}_retiro`]) {
      const cuerpo = new RegExp(`CREATE FUNCTION "${f}"\\(\\) RETURNS trigger LANGUAGE plpgsql\\nSET search_path = pg_catalog, public, pg_temp AS \\$\\$([\\s\\S]*?)\\$\\$;`).exec(migracion)![1]!;
      const esperado = createHash("md5").update(cuerpo).digest("hex");
      expect(new RegExp(`\\['${f}', '([0-9a-f]{32})'`).exec(guardian)?.[1], f).toBe(esperado);
    }
  });
});

// D-038 R1: simulacion_guardada. Solo inserción (disparador PROPIO, sin la salida inv.reversion, y BEFORE TRUNCATE) y una inserción que exige el rol
// DUENO y pone la hora para todo rol que no sea el dueño de la tabla. Ni inv_app (que la escribe), ni ningún rol de servicio, ni inv_lectura pueden
// ser miembros del dueño: con eso eludirían la hora de la base. Bloque propio.
describe("guardián del esquema: simulacion_guardada", () => {
  const guardian = leer008("scripts/verificar-esquema.sql");
  const T = "simulacion_guardada";
  const CHECKS = [
    "cantidad", "comisionista", "formato", "fuente", "huella", "instrumento", "json", "lado", "nemotecnico", "numero", "precio_limite",
    "precio_usado", "reproduccion", "saldo", "tamano",
  ];

  it("revisa que ningún rol de servicio (inv_app, inv_ia, inv_precios, inv_alertas, inv_lectura) sea miembro del dueño de la tabla", () => {
    expect(guardian).toMatch(/WHERE r\.rolname IN \('inv_app', 'inv_ia', 'inv_precios', 'inv_alertas', 'inv_lectura'\)\s+AND c\.oid = to_regclass\('public\.simulacion_guardada'\)\s+AND pg_has_role\(r\.oid, c\.relowner, 'MEMBER'\)/);
  });

  it("exige los tres disparadores exactos (solo inserción, sin truncate, inserción)", () => {
    expect(guardian).toContain(`['${T}', '${T}_solo_insercion', 'CREATE TRIGGER ${T}_solo_insercion BEFORE DELETE OR UPDATE ON public.${T} FOR EACH ROW EXECUTE FUNCTION inv_${T}_inmutable()']`);
    expect(guardian).toContain(`['${T}', '${T}_sin_truncate', 'CREATE TRIGGER ${T}_sin_truncate BEFORE TRUNCATE ON public.${T} FOR EACH STATEMENT EXECUTE FUNCTION inv_${T}_inmutable()']`);
    expect(guardian).toContain(`['${T}', '${T}_insercion', 'CREATE TRIGGER ${T}_insercion BEFORE INSERT ON public.${T} FOR EACH ROW EXECUTE FUNCTION inv_${T}_insercion()']`);
  });

  it("exige el índice único del número, el del usuario y la hora, la llave primaria y la del usuario con RESTRICT, y ninguna otra llave", () => {
    expect(guardian).toContain(`['${T}', '${T}_numero_key', 'CREATE UNIQUE INDEX ${T}_numero_key ON public.${T} USING btree (numero)']`);
    expect(guardian).toContain(`['${T}', '${T}_pkey', 'PRIMARY KEY (id)']`);
    expect(guardian).toContain(`['${T}', '${T}_usuarioId_fkey', 'FOREIGN KEY ("usuarioId") REFERENCES usuario(id) ON UPDATE RESTRICT ON DELETE RESTRICT']`);
    expect([...guardian.matchAll(new RegExp(`\\['${T}', '${T}_[A-Za-z]+_fkey'`, "g"))]).toHaveLength(1);
  });

  it.each(CHECKS)("exige el CHECK %s con su definición exacta", (c) => {
    expect(guardian).toContain(`['${T}', '${T}_${c}_chk', 'CHECK `);
  });

  it("las dos funciones llevan su md5 (el de su cuerpo en la migración), sin SECURITY DEFINER y con el search_path fijo", () => {
    const dirs = readdirSync(ruta008("prisma/migrations"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
    const migracion = leer008(`prisma/migrations/${dirs.find((d) => d.endsWith("_simulacion_guardada"))!}/migration.sql`);
    for (const f of [`inv_${T}_inmutable`, `inv_${T}_insercion`]) {
      expect(guardian).toMatch(new RegExp(`\\['${f}', '[0-9a-f]{32}', 'search_path=pg_catalog, public, pg_temp'\\]`));
      const cuerpo = new RegExp(`CREATE FUNCTION "${f}"\\(\\) RETURNS trigger LANGUAGE plpgsql\\nSET search_path = pg_catalog, public, pg_temp AS \\$\\$([\\s\\S]*?)\\$\\$;`).exec(migracion)![1]!;
      expect(new RegExp(`\\['${f}', '([0-9a-f]{32})'`).exec(guardian)?.[1], f).toBe(createHash("md5").update(cuerpo).digest("hex"));
    }
  });

  it("las funciones llevan su propio md5: no se copia el de la solo inserción genérica ni el de ninguna otra", () => {
    const md5 = (f: string) => new RegExp(`\\['${f}', '([0-9a-f]{32})'`).exec(guardian)?.[1];
    expect(md5(`inv_${T}_inmutable`)).not.toBe(md5(`inv_${T}_insercion`));
    expect(md5(`inv_${T}_inmutable`)).not.toBe(md5("inv_solo_insercion"));
  });
});

// D-039 E3' T1 · privilegios.sql ya no recorre las tablas una por una: usa `ON ALL TABLES IN SCHEMA public`, que también alcanza a una tabla
// foránea (relkind 'f'). Su bucle de antes solo miraba r, p, v y m. Por eso el guardián, que corre antes en el migrador, aborta si hay una en public.
describe("guardián del esquema: sin tablas foráneas en public", () => {
  const guardian = leer008("scripts/verificar-esquema.sql");
  const privilegios = leer008("docker/migrador/privilegios.sql");

  it("revisa pg_class de public por relkind 'f' y lo marca como objeto que cambió", () => {
    expect(guardian).toMatch(
      /IF EXISTS \(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n\.oid = c\.relnamespace\s+WHERE n\.nspname = 'public' AND c\.relkind = 'f'\) THEN\s+distintos := distintos \|\| /,
    );
    expect(guardian).toContain("tabla foránea en public");
  });

  it("nombra cada tabla foránea que encuentra, para que el error diga cuál es", () => {
    expect(guardian).toMatch(/string_agg\(c\.relname::text, ', ' ORDER BY c\.relname\)/);
  });

  // BAJO-3 del code-reviewer (parte 5): la versión anterior solo miraba que privilegios.sql tuviera una sentencia. Ahora ata las dos mitades del candado: quien usa
  // ON ALL TABLES (privilegios.sql) tiene antes al guardián que rechaza la foránea (verificar-esquema.sql), en el orden en que migrar.sh los corre.
  it("el guardián corre ANTES que privilegios.sql en migrar.sh, y privilegios.sql usa ON ALL TABLES (por eso el guardián rechaza las foráneas)", () => {
    const migrar = leer008("docker/migrar.sh");
    const guardianEn = migrar.indexOf("--file scripts/verificar-esquema.sql");
    const privilegiosEn = migrar.indexOf("--file docker/migrador/privilegios.sql");
    expect(guardianEn).toBeGreaterThan(-1);
    expect(privilegiosEn).toBeGreaterThan(guardianEn);
    expect(privilegios).toContain("REVOKE ALL ON ALL TABLES IN SCHEMA public FROM inv_app;");
    expect(privilegios).toContain("GRANT SELECT ON ALL TABLES IN SCHEMA public TO inv_app;");
    expect(guardian).toContain("c.relkind = 'f'");
  });
});

// Tablas y roles del guardián. El SQL no puede leer su propio texto: que cada nombre de rol de una lista de membresía sea un rol
// conocido (un nombre mal escrito dejaría ese bloque sin efecto, en silencio) y que la lista de tablas siga a las migraciones
// lo vigila esta prueba. La parte que sí ve el SQL (tabla ausente, rol obligatorio) la corre
// tests/integracion/guardian-esquema-tablas-roles.test.ts contra PostgreSQL.
describe("guardián del esquema: tablas y roles conocidos", () => {
  /** Las tablas que dejan las migraciones: CREATE TABLE menos DROP TABLE, en orden (el lector exige nombres entre comillas). */
  const tablasDeMigraciones = (): string[] => {
    const vivas = new Set<string>();
    for (const sql of migraciones()) {
      for (const m of sql.matchAll(/\b(?:CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?"([^"]+)"|DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?"([^"]+)")/gi)) {
        if (m[1]) vivas.add(m[1]);
        else vivas.delete(m[2]!);
      }
    }
    return [...vivas];
  };

  /** Los nombres entre comillas de cada `rolname IN (...)` del texto del guardián (sin los comentarios, que van en líneas enteras). */
  const rolesEnListas = (texto: string): string[][] =>
    [...texto.replace(/^\s*--.*$/gm, "").matchAll(/\brolname\s+IN\s*\(([^)]*)\)/g)].map((m) => [...m[1]!.matchAll(/'([^']*)'/g)].map((n) => n[1]!));
  const desconocidos = (listas: string[][], conocidos: readonly string[]): string[] =>
    listas.flat().filter((r) => !conocidos.includes(r));

  it("tablas: una por cada CREATE TABLE de las migraciones, sin repetidos", () => {
    const enGuardian = planos("tablas");
    const esperado = tablasDeMigraciones();
    expect(esperado.length).toBeGreaterThan(0);
    expect(new Set(enGuardian).size).toBe(enGuardian.length);
    expect([...enGuardian].sort()).toEqual([...esperado].sort());
  });

  it("las migraciones nombran entre comillas cada tabla que crean o borran (si no, la prueba anterior no las vería)", () => {
    const sinComillas = migraciones().flatMap((sql) => [...sql.matchAll(/\b(?:CREATE|DROP)\s+TABLE\s+(?!(?:IF\s+(?:NOT\s+)?EXISTS\s+)?")\S+/gi)]).map((m) => m[0]);
    expect(sinComillas).toEqual([]);
  });

  it("cada rolname IN (...) del guardián nombra solo roles conocidos (uno por cada bloque de membresía, sin que se le escape ninguno)", () => {
    const listas = rolesEnListas(guardian);
    const bloques = guardian.replace(/^\s*--.*$/gm, "").match(/\bpg_roles r CROSS JOIN pg_class c\b/g) ?? [];
    expect(bloques.length).toBeGreaterThan(0);
    expect(listas.length).toBe(bloques.length);
    for (const l of listas) expect(l.length).toBeGreaterThan(0);
    expect(desconocidos(listas, planos("roles_conocidos"))).toEqual([]);
  });

  it("control positivo: un nombre de rol mal escrito o de más en una lista de membresía se detecta (la prueba anterior muerde)", () => {
    const conocidos = planos("roles_conocidos");
    const codigo = guardian.replace(/^\s*--.*$/gm, "");
    const malEscrito = codigo.replace(/\brolname IN \('inv_[a-z]+'/, "rolname IN ('inv_zz'");
    expect(malEscrito).not.toBe(codigo);
    expect(desconocidos(rolesEnListas(malEscrito), conocidos)).toEqual(["inv_zz"]);
    const demas = codigo.replace(/\brolname IN \(([^)]*)\)/, "rolname IN ($1, 'inv_dueño')");
    expect(demas).not.toBe(codigo);
    expect(desconocidos(rolesEnListas(demas), conocidos)).toEqual(["inv_dueño"]);
  });

  it("roles_obligatorios: solo inv_app, y es uno de los conocidos (los otros cuatro siguen opcionales, como en privilegios.sql)", () => {
    expect(planos("roles_obligatorios")).toEqual(["inv_app"]);
    expect(planos("roles_conocidos")).toContain("inv_app");
  });

  it("roles_conocidos: justo los roles que crean crear-roles-prod.sql y crear-roles-prod.sh", () => {
    const creados = rolesCreados(leer008("scripts/crear-roles-prod.sql"), leer008("scripts/crear-roles-prod.sh"));
    expect(creados.length).toBeGreaterThan(0);
    expect(new Set(creados).size).toBe(creados.length);
    const enGuardian = planos("roles_conocidos");
    expect(new Set(enGuardian).size).toBe(enGuardian.length);
    expect([...enGuardian].sort()).toEqual([...creados].sort());
  });

  it("control positivo: un rol nuevo en crear-roles-prod.sh que el guardián no conoce descuadra la comparación", () => {
    const sql = leer008("scripts/crear-roles-prod.sql");
    const sh = leer008("scripts/crear-roles-prod.sh");
    const conNuevo = rolesCreados(sql, `${sh}\n  CREATE ROLE inv_nuevo NOLOGIN;`);
    expect(conNuevo).toContain("inv_nuevo");
    expect([...planos("roles_conocidos")].sort()).not.toEqual([...conNuevo].sort());
    // Un CREATE ROLE comentado no cuenta.
    expect(rolesCreados(sql, `${sh}\n# CREATE ROLE inv_comentado NOLOGIN;`)).not.toContain("inv_comentado");
  });
});

// La TRM por el servicio (migración *_series_trm_precios): el disparador valor_serie_oficial_rol acota a inv_precios (serie, fuente, banda, largo y adelanto) y exime
// al dueño de la tabla. Sin su disparador, su función exacta (md5, SECURITY INVOKER y search_path = pg_catalog, pg_temp) o con inv_app o inv_precios como miembros del
// dueño, la serie oficial quedaría abierta a esa clave. Bloque propio; la conducta la prueba tests/integracion/guardian-esquema.test.ts contra PostgreSQL.
describe("guardián del esquema: valor_serie_oficial_rol (la TRM de inv_precios)", () => {
  const guardian = leer008("scripts/verificar-esquema.sql");
  const F = "inv_valor_serie_oficial_rol";

  it("exige el disparador exacto (BEFORE INSERT OR UPDATE, por fila) junto al de inv_solo_retiro, que se queda", () => {
    expect(guardian).toContain(`['valor_serie_oficial', 'valor_serie_oficial_rol', 'CREATE TRIGGER valor_serie_oficial_rol BEFORE INSERT OR UPDATE ON public.valor_serie_oficial FOR EACH ROW EXECUTE FUNCTION ${F}()']`);
    expect(guardian).toContain("['valor_serie_oficial', 'valor_serie_oficial_retiro', 'CREATE TRIGGER valor_serie_oficial_retiro BEFORE INSERT OR DELETE OR UPDATE ON public.valor_serie_oficial FOR EACH ROW EXECUTE FUNCTION inv_solo_retiro(''traidoEn'')']");
  });

  it("la función lleva el md5 del cuerpo que tiene en la migración, sin SECURITY DEFINER y con search_path = pg_catalog, pg_temp", () => {
    const dir = readdirSync(ruta008("prisma/migrations")).find((d) => d.endsWith("_series_trm_precios"));
    expect(dir).toBeDefined();
    const migracion = leer008(`prisma/migrations/${dir}/migration.sql`);
    const cuerpo = new RegExp(`CREATE FUNCTION "${F}"\\(\\) RETURNS trigger LANGUAGE plpgsql\\nSET search_path = pg_catalog, pg_temp AS \\$\\$([\\s\\S]*?)\\$\\$;`).exec(migracion)?.[1];
    expect(cuerpo).toBeDefined();
    const fila = new RegExp(`\\['${F}', '([0-9a-f]{32})', '([^']*)'\\]`).exec(guardian);
    expect(fila?.[1]).toBe(createHash("md5").update(cuerpo!).digest("hex"));
    expect(fila?.[2]).toBe("search_path=pg_catalog, pg_temp");
  });

  it("inv_app e inv_precios no son miembros del dueño de valor_serie_oficial (la exención del dueño sería la de ellos)", () => {
    const m = /WHERE r\.rolname IN \('inv_app', 'inv_precios'\)\s+AND c\.oid IN \(([^)]*(?:\)[^)]*)*?)\)\s+AND pg_has_role\(r\.oid, c\.relowner, 'MEMBER'\)/.exec(guardian);
    expect(m).not.toBeNull();
    expect(m![1]).toContain("to_regclass('public.valor_serie_oficial')");
  });
});
