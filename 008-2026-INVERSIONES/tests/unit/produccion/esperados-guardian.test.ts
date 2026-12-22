// INV-SPEC-18 · F1 (ROJO) · el guardián del esquema y la matriz de privilegios nombran las dos tablas nuevas: `movimiento_esperado` y `parametro_esperados_version`.
// Esta prueba no reemplaza a verificar-esquema.test.ts ni a verificar-privilegios.test.ts (que comparan las listas con lo que dicen las migraciones, en los dos
// sentidos): fija QUÉ debe nombrar el guardián de estas dos tablas, así que se pone verde solo cuando la migración (F3) y el guardián las traen. La parte de
// inv_precios (el ciclo diario escribe los esperados) la define la F3 tras la revisión de seguridad y NO está aquí.
// Diseño: movimiento_esperado es genérica (tipo CHECK = 'DIVIDENDO'), con `version`, solo inserción y retiro (`inv_solo_retiro('calculadoEn')`), único (tipo, clave, version)
// y único parcial vigente (tipo, clave) WHERE reemplazadoEn IS NULL, `movimientoRealId` con CHECK IS NULL (preparado para la SPEC 20) y `monedaDecreto` (NO `moneda`:
// el candado espejo-check exige una sola migración con `_moneda_cop_chk`). Permisos: inv_dueno dueño; inv_app SELECT + INSERT por columna + UPDATE("reemplazadoEn");
// inv_ia, inv_lectura e inv_alertas sin acceso; nadie DELETE ni TRUNCATE.
// F3c (ROJO; la migración se corrige EN SITIO): el guardián suma (a) el índice único parcial de la clave natural de los vigentes, (b) el disparador BEFORE INSERT de la secuencia de la
// versión (función `inv_esperados_version_secuencia`, con el md5 de su cuerpo en la migración) y el CHECK del tope, (c) cuatro CHECK de coherencia de montos, (d) la lista `no_nulas`
// (las columnas NOT NULL de las dos tablas) y la comprobación de la siembra v1, (e) el CHECK del autor del parámetro; y la matriz y privilegios.sql quitan retencionDividendoId del INSERT.
// F3c · N1 (ROJO; revisión de seguridad del delta e006a27ff): el guardián suma además la función `inv_esperados_clave_natural` (md5 de su cuerpo en la migración, SECURITY INVOKER, search_path fijo, en la lista
// de funciones de verificar-privilegios.sql) y el disparador BEFORE INSERT `movimiento_esperado_clave_natural` (que NO termina en `_solo_insercion`): a todo rol que no sea el dueño le exigen que `clave` sea el
// sha256 del JSON canónico de los campos naturales (esperados-clave-natural.test.ts lo prueba contra la base). Con ellos, movimiento_esperado tiene CUATRO disparadores y la migración TRES funciones.
// Contrato de los nombres: ver NUEVOS_CHECK_* abajo. Defaults, CHECK de más, columnas extra y RLS NO se vigilan (deuda heredada de todo el guardián).
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { leer008 } from "./falsos";
import { MOVIMIENTO_ESPERADO_INSERT } from "./permisos-esperados";
import { claveDeFila, filasDeLaMatriz, grantsDe, sinComentarios } from "./matriz-privilegios";

const T_MOV = "movimiento_esperado";
const T_PAR = "parametro_esperados_version";
const guardian = leer008("scripts/verificar-esquema.sql");
const matriz = leer008("scripts/verificar-privilegios.sql");
const privilegios = leer008("docker/migrador/privilegios.sql");
const migracion = leer008("prisma/migrations/20261222030000_movimientos_esperados/migration.sql");

/** Los CHECK que la F3c agrega a movimiento_esperado (el último es el tope de la versión) y a su parámetro. */
const NUEVOS_CHECK_MOV = [
  "movimiento_esperado_cop_bruto_chk", "movimiento_esperado_pesos_centavos_chk", "movimiento_esperado_bruto_positivo_chk", "movimiento_esperado_tenencia_negativa_chk", "movimiento_esperado_version_tope_chk",
] as const;
const NUEVO_CHECK_PAR = "parametro_esperados_version_autor_chk";

const bloque = (nombre: string): string => {
  const m = new RegExp(`\\b${nombre}\\s+text\\[\\]\\s*:=\\s*ARRAY\\[([\\s\\S]*?)\\];`).exec(guardian);
  if (!m) throw new Error(`falta la lista ${nombre} en verificar-esquema.sql`);
  return m[1]!;
};
/** Las filas de una lista del guardián que son de `tabla`: el texto completo de cada fila `['tabla', 'nombre', 'definición']`. */
const filasDe = (lista: string, tabla: string): string[] => [...bloque(lista).matchAll(/^\s*(\['[^\n]*\]),?\s*$/gm)].map((m) => m[1]!).filter((f) => f.startsWith(`['${tabla}'`));
const nombresDe = (lista: string, tabla: string): string[] => filasDe(lista, tabla).map((f) => /^\['[^']+',\s*'([^']+)'/.exec(f)![1]!);

describe("verificar-esquema.sql nombra las dos tablas", () => {
  it("tablas: movimiento_esperado y parametro_esperados_version, en la lista (una por CREATE TABLE)", () => {
    const tablas = [...bloque("tablas").matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(tablas).toEqual(expect.arrayContaining([T_MOV, T_PAR]));
  });

  it("movimiento_esperado · índices: único (tipo, clave, version) y único parcial vigente (tipo, clave) WHERE reemplazadoEn IS NULL", () => {
    const filas = filasDe("indices", T_MOV).join("\n");
    expect(filas).toMatch(/CREATE UNIQUE INDEX \S+ ON public\.movimiento_esperado USING btree \(tipo, clave, version\)'/);
    expect(filas).toMatch(/CREATE UNIQUE INDEX \S+ ON public\.movimiento_esperado USING btree \(tipo, clave\) WHERE \("reemplazadoEn" IS NULL\)'/);
  });

  it("movimiento_esperado · restricciones: tipo = 'DIVIDENDO', movimientoRealId IS NULL, coherencia por estado y moneda del decreto (…_moneda_decreto_chk)", () => {
    const filas = filasDe("restricciones", T_MOV).join("\n");
    expect(filas).toMatch(/tipo = ''DIVIDENDO''/);
    expect(filas).toMatch(/"movimientoRealId" IS NULL/);
    expect(filas).toMatch(/estado/);
    expect(filas).toMatch(/"monedaDecreto"/);
    // NO se llama *_moneda_cop_chk: ese sufijo está reservado (espejo-check.test.ts exige UNA sola migración con él y reglas-datos-oficiales.test.ts lista todas las de la base).
    expect(nombresDe("restricciones", T_MOV).some((n) => /_moneda_decreto_chk$/.test(n)), "la coherencia por moneda del decreto").toBe(true);
    expect(nombresDe("restricciones", T_MOV).some((n) => /_moneda_cop_chk$/.test(n)), "el sufijo *_moneda_cop_chk está reservado a las otras seis tablas").toBe(false);
  });

  it("movimiento_esperado · índice NUEVO: único parcial de la clave natural de los vigentes, además del de (tipo, clave)", () => {
    const filas = filasDe("indices", T_MOV);
    expect(nombresDe("indices", T_MOV)).toContain("movimiento_esperado_vigente_natural_key");
    expect(filas.join("\n")).toMatch(/CREATE UNIQUE INDEX movimiento_esperado_vigente_natural_key ON public\.movimiento_esperado USING btree \(tipo, "instrumentoId", "tipoDividendo", "fechaAnuncio", cuota\) WHERE \("reemplazadoEn" IS NULL\)'/);
    expect(filas.join("\n"), "el índice de (tipo, clave) sigue").toMatch(/CREATE UNIQUE INDEX \S+ ON public\.movimiento_esperado USING btree \(tipo, clave\) WHERE \("reemplazadoEn" IS NULL\)'/);
  });

  it("restricciones: movimiento_esperado tiene 22 filas (17 + los cinco CHECK nuevos) y parametro_esperados_version 6 (5 + el del autor), con sus nombres", () => {
    const mov = nombresDe("restricciones", T_MOV).filter((n) => n.startsWith("movimiento_esperado_") && n.endsWith("_chk"));
    expect(mov, "los CHECK nuevos de movimiento_esperado").toEqual(expect.arrayContaining([...NUEVOS_CHECK_MOV]));
    expect(mov).toHaveLength(22);
    const par = nombresDe("restricciones", T_PAR);
    expect(par).toContain(NUEVO_CHECK_PAR);
    expect(par).toHaveLength(6);
    // Los sufijos reservados no se tocan: ninguno de los nuevos es *_moneda_cop_chk ni *_solo_insercion.
    for (const n of [...NUEVOS_CHECK_MOV, NUEVO_CHECK_PAR]) expect(n, n).not.toMatch(/_moneda_cop_chk$|_solo_insercion$/);
  });

  it("restricciones: la del tope dice version <= 100000 y la del autor «version = 1 OR autorId IS NOT NULL»", () => {
    const tope = filasDe("restricciones", T_MOV).find((f) => f.includes("movimiento_esperado_version_tope_chk"));
    expect(tope, "falta la fila movimiento_esperado_version_tope_chk").toBeDefined();
    expect(tope!).toMatch(/100000/);
    const autor = filasDe("restricciones", T_PAR).find((f) => f.includes(NUEVO_CHECK_PAR));
    expect(autor, `falta la fila ${NUEVO_CHECK_PAR}`).toBeDefined();
    expect(autor!).toMatch(/"autorId" IS NOT NULL/);
  });

  it("disparadores: movimiento_esperado tiene cuatro (la clave natural y la secuencia de la versión BEFORE INSERT por fila, el retiro y el retiro_sucesor) y el parámetro uno", () => {
    expect(nombresDe("disparadores", T_MOV).sort()).toEqual(["movimiento_esperado_clave_natural", "movimiento_esperado_retiro", "movimiento_esperado_retiro_sucesor", "movimiento_esperado_version_secuencia"]);
    const filas = filasDe("disparadores", T_MOV).join("\n");
    expect(filas).toMatch(/CREATE TRIGGER movimiento_esperado_version_secuencia BEFORE INSERT ON public\.movimiento_esperado FOR EACH ROW EXECUTE FUNCTION inv_esperados_version_secuencia\(\)/);
    expect(filas).toMatch(/CREATE TRIGGER movimiento_esperado_clave_natural BEFORE INSERT ON public\.movimiento_esperado FOR EACH ROW EXECUTE FUNCTION inv_esperados_clave_natural\(\)/);
    expect(nombresDe("disparadores", T_PAR)).toEqual(["parametro_esperados_version_solo_insercion"]);
  });

  it("disparador de la clave natural: la migración lo crea BEFORE INSERT por fila, sin que su nombre acabe en `_solo_insercion` (sufijo reservado de inv_solo_insercion)", () => {
    expect(migracion).toMatch(/CREATE TRIGGER "movimiento_esperado_clave_natural" BEFORE INSERT ON "movimiento_esperado" FOR EACH ROW EXECUTE FUNCTION "inv_esperados_clave_natural"\(\);/);
    expect("movimiento_esperado_clave_natural").not.toMatch(/_solo_insercion$/);
    expect(nombresDe("disparadores", T_MOV).filter((n) => n.endsWith("_solo_insercion"))).toEqual([]);
  });

  it("funciones: inv_esperados_clave_natural, inv_esperados_version_secuencia e inv_esperados_retiro_sucesor, SECURITY INVOKER con search_path fijo, con el md5 del cuerpo que tienen en la migración", () => {
    for (const f of ["inv_esperados_clave_natural", "inv_esperados_version_secuencia", "inv_esperados_retiro_sucesor"]) {
      const cuerpo = new RegExp(`CREATE FUNCTION "${f}"\\(\\) RETURNS trigger LANGUAGE plpgsql\\nSET search_path = pg_catalog, public, pg_temp AS \\$\\$([\\s\\S]*?)\\$\\$;`).exec(migracion)?.[1];
      expect(cuerpo, `${f} no está en la migración`).toBeDefined();
      const fila = new RegExp(`\\['${f}', '([0-9a-f]{32})', 'search_path=pg_catalog, public, pg_temp'\\]`).exec(bloque("funciones"));
      expect(fila, `${f} no está en la lista funciones del guardián`).not.toBeNull();
      expect(fila![1], f).toBe(createHash("md5").update(cuerpo!).digest("hex"));
    }
    // La secuencia exenta al dueño como el retiro con sucesora (el dueño y el superusuario no son la frontera: el guardián exige que ningún rol de servicio sea miembro suyo).
    const cuerpoSecuencia = /CREATE FUNCTION "inv_esperados_version_secuencia"[\s\S]*?\$\$([\s\S]*?)\$\$;/.exec(migracion)?.[1] ?? "";
    expect(cuerpoSecuencia).toMatch(/pg_has_role\(/);
    expect(cuerpoSecuencia).toMatch(/\bmax\(/i);
  });

  it("funciones: la migración trae SOLO tres funciones inv_esperados_* y la de la clave natural exime al dueño (pg_has_role) y recalcula el sha256 del JSON canónico de planificar.ts", () => {
    expect([...migracion.matchAll(/CREATE FUNCTION "(inv_esperados_\w+)"/g)].map((m) => m[1]).sort()).toEqual(["inv_esperados_clave_natural", "inv_esperados_retiro_sucesor", "inv_esperados_version_secuencia"]);
    expect(migracion).not.toMatch(/SECURITY\s+DEFINER/i);
    const cuerpo = /CREATE FUNCTION "inv_esperados_clave_natural"[\s\S]*?\$\$([\s\S]*?)\$\$;/.exec(migracion)?.[1] ?? "";
    expect(cuerpo, "falta el cuerpo de inv_esperados_clave_natural").not.toBe("");
    // El dueño y el superusuario quedan exentos, como en la secuencia y en el retiro con sucesora.
    expect(cuerpo).toMatch(/pg_has_role\(/);
    // La misma construcción que `claveDeEsperado`: sha256 hex del texto UTF-8 de ["DIVIDENDO", id, tipo, 'AAAA-MM-DD', cuota], con to_json(text)::text para los textos (sin espacios).
    expect(cuerpo).toMatch(/sha256\(/);
    expect(cuerpo).toMatch(/convert_to\([\s\S]*?'UTF8'\)/);
    expect(cuerpo).toMatch(/encode\([\s\S]*?'hex'\)/);
    expect(cuerpo).toMatch(/to_json\(/);
    expect(cuerpo).toMatch(/to_char\([\s\S]*?'YYYY-MM-DD'\)/);
    expect(cuerpo).toMatch(/"fechaAnuncio"/);
    expect(cuerpo).toMatch(/"instrumentoId"/);
    expect(cuerpo).toMatch(/"tipoDividendo"/);
    expect(cuerpo).toMatch(/\bcuota\b/);
    // El rechazo: check_violation (23514) con el texto fijo.
    expect(cuerpo).toMatch(/check_violation|23514/);
    expect(cuerpo).toMatch(/la clave no corresponde a sus campos naturales/);
  });

  it("verificar-privilegios.sql lista inv_esperados_clave_natural entre las funciones del árbol (la misma lista del guardián del esquema)", () => {
    expect(matriz).toMatch(/'inv_esperados_clave_natural'/);
    expect(bloque("funciones")).toMatch(/\['inv_esperados_clave_natural', '[0-9a-f]{32}', 'search_path=pg_catalog, public, pg_temp'\]/);
  });

  // (d) El guardián solo veía el TIPO de cada columna: un DROP NOT NULL pasaba en silencio y los CHECK de estado, provisional y monedaDecreto tratan NULL como válido.
  it("no_nulas: una fila ['tabla', 'columna'] por cada columna NOT NULL de las dos tablas, que son justo las del CREATE TABLE de la migración", () => {
    const sinComentarios = migracion.replace(/--.*$/gm, "");
    const deLaMigracion = (tabla: string): string[] => {
      const cuerpo = new RegExp(`CREATE TABLE "${tabla}" \\(([\\s\\S]*?)\\n\\);`).exec(sinComentarios)?.[1] ?? "";
      return [...cuerpo.matchAll(/^\s+"(\w+)"\s[^\n]*\bNOT NULL\b/gm)].map((m) => m[1]!);
    };
    const delGuardian = (tabla: string): string[] => [...bloque("no_nulas").matchAll(/\[\s*'([^']+)'\s*,\s*'([^']+)'\s*\]/g)].filter((m) => m[1] === tabla).map((m) => m[2]!);
    for (const tabla of [T_MOV, T_PAR]) {
      const esperadas = deLaMigracion(tabla);
      expect(esperadas.length, `no se leyó el CREATE TABLE de ${tabla}`).toBeGreaterThan(5);
      expect(delGuardian(tabla).sort(), tabla).toEqual([...esperadas].sort());
    }
  });

  it("la siembra v1: el guardián comprueba que existe la fila 'parametro-esperados-v1' con version 1 y sin autor, y aborta si no", () => {
    expect(guardian).toMatch(/parametro-esperados-v1/);
    const trozo = guardian.slice(Math.max(0, guardian.indexOf("parametro-esperados-v1") - 400), guardian.indexOf("parametro-esperados-v1") + 600);
    expect(trozo).toMatch(/parametro_esperados_version/);
    expect(trozo).toMatch(/"autorId" IS NULL/);
    expect(trozo).toMatch(/RAISE EXCEPTION/);
  });

  it("movimiento_esperado · disparador: inv_solo_retiro('calculadoEn') para INSERT, UPDATE y DELETE", () => {
    const filas = filasDe("disparadores", T_MOV).join("\n");
    expect(filas).toMatch(/BEFORE INSERT OR DELETE OR UPDATE ON public\.movimiento_esperado FOR EACH ROW EXECUTE FUNCTION inv_solo_retiro\(''calculadoEn''\)/);
  });

  it("movimiento_esperado · llaves: la primaria y la de la especie", () => {
    const filas = filasDe("llaves", T_MOV).join("\n");
    expect(filas).toMatch(/PRIMARY KEY \(id\)/);
    expect(filas).toMatch(/FOREIGN KEY \("instrumentoId"\) REFERENCES instrumento\(id\) ON UPDATE RESTRICT ON DELETE RESTRICT/);
  });

  it("movimiento_esperado · tipos de columna: vigila el tipo de las columnas de dinero, cantidad y fechas, con monedaDecreto y SIN una columna `moneda`", () => {
    const columnas = filasDe("tipos_columnas", T_MOV).map((f) => /^\['[^']+',\s*'([^']+)'/.exec(f)![1]!);
    for (const c of ["id", "tipo", "clave", "version", "estado", "instrumentoId", "monedaDecreto", "cantidad", "cantidadFija", "brutoCop", "retencionCop", "netoCop", "provisional", "movimientoRealId", "calculadoEn", "reemplazadoEn"]) {
      expect(columnas, c).toContain(c);
    }
    expect(columnas).not.toContain("moneda");
  });

  it("parametro_esperados_version · índice único de la versión, CHECK de rangos (tolerancia, retención por defecto) y solo inserción", () => {
    expect(filasDe("indices", T_PAR).join("\n")).toMatch(/UNIQUE INDEX \S+ ON public\.parametro_esperados_version USING btree \(version\)/);
    const restricciones = filasDe("restricciones", T_PAR).join("\n");
    expect(restricciones).toMatch(/"toleranciaPct"/);
    expect(restricciones).toMatch(/"toleranciaPesos"/);
    expect(restricciones).toMatch(/"retencionPorDefectoPct"/);
    expect(filasDe("disparadores", T_PAR).join("\n")).toMatch(/BEFORE DELETE OR UPDATE ON public\.parametro_esperados_version FOR EACH ROW EXECUTE FUNCTION inv_solo_insercion\(\)/);
    const columnas = filasDe("tipos_columnas", T_PAR).map((f) => /^\['[^']+',\s*'([^']+)'/.exec(f)![1]!);
    expect(columnas).toEqual(expect.arrayContaining(["id", "version", "toleranciaPct", "toleranciaPesos", "retencionPorDefectoPct"]));
  });

  it("ningún rol de servicio es miembro del dueño de las dos tablas (los disparadores eximen al dueño): inv_app, inv_ia, inv_precios e inv_alertas", () => {
    const m = /WHERE r\.rolname IN \(([^)]*)\)\s+AND c\.oid IN \(([^)]*(?:\)[^)]*)*?)\)\s+AND pg_has_role\(r\.oid, c\.relowner, 'MEMBER'\)/g;
    const bloques = [...guardian.matchAll(m)].filter((x) => x[2]!.includes(`public.${T_MOV}`));
    expect(bloques.length, "falta el bloque de membresía de movimiento_esperado").toBeGreaterThan(0);
    for (const rol of ["inv_app", "inv_ia", "inv_precios", "inv_alertas"]) expect(bloques[0]![1], rol).toContain(`'${rol}'`);
    expect(bloques[0]![2]).toContain(`public.${T_PAR}`);
  });
});

describe("la matriz de privilegios (verificar-privilegios.sql) y docker/migrador/privilegios.sql", () => {
  const filasMatriz = filasDeLaMatriz(matriz).map(claveDeFila);
  const grants = grantsDe(privilegios).filas;
  const deTabla = (filas: readonly string[], tabla: string) => filas.filter((f) => f.split("|")[1] === tabla);
  const COLUMNAS_INSERT = ["id", "tipo", "clave", "version", "instrumentoId", "tipoDividendo", "fechaAnuncio", "cuota", "decretoId", "decretoVersion", "estado", "fechaDerecho", "fechaPago", "cantidad", "cantidadFija", "monedaDecreto", "brutoCop", "retencionCop", "netoCop", "retencionOrigen", "provisional"];
  /** Las 29 columnas del GRANT INSERT de inv_app (F3c): las 33 de la tabla menos calculadoEn, reemplazadoEn, movimientoRealId y retencionDividendoId. */
  const INSERT_DE_INV_APP = [...MOVIMIENTO_ESPERADO_INSERT].sort();

  it("inv_app · movimiento_esperado: INSERT por columna (sin calculadoEn ni reemplazadoEn) y UPDATE solo de reemplazadoEn: en la matriz y en privilegios.sql", () => {
    for (const [nombre, filas] of [["matriz", filasMatriz], ["privilegios.sql", grants]] as const) {
      const propias = deTabla(filas, T_MOV).filter((f) => f.startsWith("inv_app|"));
      const inserts = propias.filter((f) => f.endsWith("|INSERT")).map((f) => f.split("|")[2]!);
      expect(inserts, `${nombre}: INSERT por columna`).toEqual(expect.arrayContaining(COLUMNAS_INSERT));
      expect(inserts, `${nombre}: calculadoEn lo pone la base`).not.toContain("calculadoEn");
      expect(inserts, `${nombre}: reemplazadoEn solo se actualiza`).not.toContain("reemplazadoEn");
      expect(propias.filter((f) => f.endsWith("|UPDATE")), `${nombre}: UPDATE`).toEqual([`inv_app|${T_MOV}|reemplazadoEn|UPDATE`]);
    }
  });

  it("F3c · el INSERT de inv_app son EXACTAMENTE 29 columnas y ya no incluye retencionDividendoId (matriz y privilegios.sql)", () => {
    expect(INSERT_DE_INV_APP).toHaveLength(29);
    expect(INSERT_DE_INV_APP).not.toContain("retencionDividendoId");
    for (const [nombre, filas] of [["matriz", filasMatriz], ["privilegios.sql", grants]] as const) {
      const inserts = deTabla(filas, T_MOV).filter((f) => f.startsWith("inv_app|") && f.endsWith("|INSERT")).map((f) => f.split("|")[2]!);
      expect(inserts, `${nombre}: retencionDividendoId no se inserta hasta la SPEC 20`).not.toContain("retencionDividendoId");
      expect([...inserts].sort(), `${nombre}: las 29 columnas del INSERT`).toEqual(INSERT_DE_INV_APP);
    }
  });

  it("nadie (ningún rol) tiene DELETE, TRUNCATE ni REFERENCES sobre las dos tablas, ni UPDATE sobre parametro_esperados_version", () => {
    for (const filas of [filasMatriz, grants]) {
      const nuevas = [...deTabla(filas, T_MOV), ...deTabla(filas, T_PAR)];
      expect(nuevas.length, "las dos tablas no están en la matriz").toBeGreaterThan(0);
      expect(nuevas.filter((f) => /\|(DELETE|TRUNCATE|REFERENCES)$/.test(f))).toEqual([]);
      expect(deTabla(filas, T_PAR).filter((f) => f.endsWith("|UPDATE"))).toEqual([]);
    }
  });

  it("inv_app lee las dos tablas con su SELECT general (la matriz lo da para toda tabla de public)", () => {
    expect(filasMatriz).toContain("inv_app|*tablas||SELECT");
    expect(sinComentarios(privilegios)).toMatch(/GRANT SELECT ON ALL TABLES IN SCHEMA public TO inv_app;/);
  });

  it("la matriz y privilegios.sql dicen LO MISMO de las dos tablas (en los dos sentidos)", () => {
    const deLaMatriz = [...deTabla(filasMatriz, T_MOV), ...deTabla(filasMatriz, T_PAR)].sort();
    const deLosGrant = [...deTabla(grants, T_MOV), ...deTabla(grants, T_PAR)].sort();
    expect(deLaMatriz.length, "la matriz no nombra las tablas").toBeGreaterThan(0);
    expect(deLaMatriz).toEqual(deLosGrant);
  });

  it("GUARDA (verde a propósito) · inv_ia, inv_lectura e inv_alertas NO tienen ninguna fila ni GRANT sobre las dos tablas", () => {
    for (const rol of ["inv_ia", "inv_lectura", "inv_alertas"]) {
      for (const filas of [filasMatriz, grants]) {
        expect([...deTabla(filas, T_MOV), ...deTabla(filas, T_PAR)].filter((f) => f.startsWith(`${rol}|`)), rol).toEqual([]);
      }
    }
  });

  it("GUARDA (verde a propósito) · la matriz no da a ningún rol un comodín de escritura que alcance las tablas nuevas (solo inv_app SELECT e inv_respaldo SELECT con *tablas)", () => {
    const comodines = filasMatriz.filter((f) => f.split("|")[1] === "*tablas" && !/\|SELECT$/.test(f));
    expect(comodines).toEqual([]);
  });
});
