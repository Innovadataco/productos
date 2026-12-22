// INV-SPEC-18 · F1 (ROJO) · el guardián del esquema y la matriz de privilegios nombran las dos tablas nuevas: `movimiento_esperado` y `parametro_esperados_version`.
// Esta prueba no reemplaza a verificar-esquema.test.ts ni a verificar-privilegios.test.ts (que comparan las listas con lo que dicen las migraciones, en los dos
// sentidos): fija QUÉ debe nombrar el guardián de estas dos tablas, así que se pone verde solo cuando la migración (F3) y el guardián las traen. La parte de
// inv_precios (el ciclo diario escribe los esperados) la define la F3 tras la revisión de seguridad y NO está aquí.
// Diseño: movimiento_esperado es genérica (tipo CHECK = 'DIVIDENDO'), con `version`, solo inserción y retiro (`inv_solo_retiro('calculadoEn')`), único (tipo, clave, version)
// y único parcial vigente (tipo, clave) WHERE reemplazadoEn IS NULL, `movimientoRealId` con CHECK IS NULL (preparado para la SPEC 20) y `monedaDecreto` (NO `moneda`:
// el candado espejo-check exige una sola migración con `_moneda_cop_chk`). Permisos: inv_dueno dueño; inv_app SELECT + INSERT por columna + UPDATE("reemplazadoEn");
// inv_ia, inv_lectura e inv_alertas sin acceso; nadie DELETE ni TRUNCATE.
import { describe, expect, it } from "vitest";
import { leer008 } from "./falsos";
import { claveDeFila, filasDeLaMatriz, grantsDe, sinComentarios } from "./matriz-privilegios";

const T_MOV = "movimiento_esperado";
const T_PAR = "parametro_esperados_version";
const guardian = leer008("scripts/verificar-esquema.sql");
const matriz = leer008("scripts/verificar-privilegios.sql");
const privilegios = leer008("docker/migrador/privilegios.sql");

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
