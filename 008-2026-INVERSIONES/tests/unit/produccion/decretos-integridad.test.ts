// Integridad de lo que inv_app escribe para los decretos (D1, ronda de seguridad): migración *_decretos_integridad.
//  - A1: inv_app solo puede insertar cargas CARGADO de REGISTRO_DECRETOS, filas crudas de esa fuente (con su primera carga de la
//    misma fuente) y «vistas» de esa fuente; una fila sembrada con la llave de una fila futura de Trii o del FIC haría que la
//    importación real la saltara sin avisar. BEFORE INSERT para todo rol que NO tenga los privilegios del dueño (patrón de
//    *_instantes_base), SECURITY INVOKER y search_path fijo.
//  - M1: retirar una vigente sin crear su sucesora no se puede (CONSTRAINT TRIGGER diferido: se mira al cerrar la transacción).
//  - el guardián lista los tres disparadores, el diferido y sus cuatro funciones con el md5 exacto de su código.
// La conducta contra PostgreSQL la prueba tests/integracion/decretos-permisos.test.ts. Puro.
import { createHash } from "node:crypto";
import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { leer008, ruta008 } from "./falsos";

const dirs = readdirSync(ruta008("prisma/migrations"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const nombre = dirs.find((d) => d.endsWith("_decretos_integridad"));
const crudo = nombre ? leer008(`prisma/migrations/${nombre}/migration.sql`) : "";
const codigo = crudo.replace(/--.*$/gm, "");
const guardian = leer008("scripts/verificar-esquema.sql");
const SET = "search_path=pg_catalog, public, pg_temp";

const FUNCIONES = ["inv_decretos_carga_insercion", "inv_decretos_fila_fuente_insercion", "inv_decretos_fila_de_carga_insercion", "inv_decretos_retiro_sucesor", "inv_decretos_fila_fuente_usada"] as const;
const cuerpos = new Map([...crudo.matchAll(/CREATE FUNCTION "([^"]+)"\(\)[\s\S]*?AS \$\$([\s\S]*?)\$\$;/g)].map((m) => [m[1]!, m[2]!]));

describe("migración *_decretos_integridad", () => {
  it("existe, corre después de decreto_registrado_por y nace con lock_timeout de 5 s", () => {
    expect(nombre).toBeDefined();
    expect(nombre! > "20261127210000_decreto_registrado_por").toBe(true);
    expect(codigo).toMatch(/^\s*SET LOCAL lock_timeout = '5s';/);
  });

  it("aditiva: solo funciones y disparadores (nada de DROP, ALTER, UPDATE, DELETE ni INSERT)", () => {
    for (const prohibido of [/\bDROP\b/i, /\bALTER\b/i, /\bTRUNCATE\b/i, /^\s*(UPDATE|DELETE|INSERT)\b/im, /SECURITY\s+DEFINER/i]) expect(codigo).not.toMatch(prohibido);
  });

  it("las cinco funciones, cada una SECURITY INVOKER con su search_path fijo", () => {
    expect([...cuerpos.keys()].sort()).toEqual([...FUNCIONES].sort());
    for (const f of FUNCIONES) expect(codigo, f).toMatch(new RegExp(`CREATE FUNCTION "${f}"\\(\\) RETURNS trigger LANGUAGE plpgsql\\s+SET search_path = pg_catalog, public, pg_temp AS \\$\\$`));
  });

  it("las de inserción eximen solo a quien tiene los privilegios del dueño de la tabla (el migrador y las cargas reales)", () => {
    for (const f of FUNCIONES) {
      expect(cuerpos.get(f), f).toContain("pg_catalog.pg_has_role((SELECT c.relowner FROM pg_catalog.pg_class c WHERE c.oid OPERATOR(pg_catalog.=) TG_RELID), 'USAGE')");
    }
  });

  it("carga_archivo: solo REGISTRO_DECRETOS y CARGADO", () => {
    const c = cuerpos.get("inv_decretos_carga_insercion")!;
    expect(c).toMatch(/NEW\."tipoFuente" IS DISTINCT FROM 'REGISTRO_DECRETOS'/);
    expect(c).toMatch(/NEW\.estado IS DISTINCT FROM 'CARGADO'/);
    expect(c).toContain("ERRCODE = 'check_violation'");
  });

  it("fila_fuente: su fuente y la de su primera carga son REGISTRO_DECRETOS; fila_de_carga: la de la carga y la de la fila", () => {
    const f = cuerpos.get("inv_decretos_fila_fuente_insercion")!;
    expect(f).toMatch(/NEW\."tipoFuente" IS DISTINCT FROM 'REGISTRO_DECRETOS'/);
    expect(f).toMatch(/FROM public\.carga_archivo [a-z]+ WHERE [a-z]+\.id = NEW\."primeraCargaId"/);
    const v = cuerpos.get("inv_decretos_fila_de_carga_insercion")!;
    expect(v).toMatch(/FROM public\.carga_archivo [a-z]+ WHERE [a-z]+\.id = NEW\."cargaId"/);
    expect(v).toMatch(/FROM public\.fila_fuente [a-z]+ WHERE [a-z]+\.id = NEW\."filaFuenteId"/);
    for (const x of [f, v]) expect(x).toContain("ERRCODE = 'check_violation'");
  });

  it("tres disparadores BEFORE INSERT, uno por tabla", () => {
    const d = [...codigo.matchAll(/CREATE TRIGGER "([^"]+)" ([^;]+);/g)].map((m) => `${m[1]} ${m[2]}`.replace(/\s+/g, " "));
    expect(d.sort()).toEqual([
      'carga_archivo_decretos_insercion BEFORE INSERT ON "carga_archivo" FOR EACH ROW EXECUTE FUNCTION "inv_decretos_carga_insercion"()',
      'fila_de_carga_decretos_insercion BEFORE INSERT ON "fila_de_carga" FOR EACH ROW EXECUTE FUNCTION "inv_decretos_fila_de_carga_insercion"()',
      'fila_fuente_decretos_insercion BEFORE INSERT ON "fila_fuente" FOR EACH ROW EXECUTE FUNCTION "inv_decretos_fila_fuente_insercion"()',
    ].sort());
  });

  it("la carga es de ESTA transacción (xmin): ni una fila ni una «vista» se cuelgan de una carga ya confirmada", () => {
    const xmin = /k\.xmin OPERATOR\(pg_catalog\.=\) pg_catalog\.pg_current_xact_id\(\)::pg_catalog\.xid/;
    expect(cuerpos.get("inv_decretos_fila_fuente_insercion")!).toMatch(xmin);
    expect(cuerpos.get("inv_decretos_fila_de_carga_insercion")!).toMatch(xmin);
  });

  it("B-3: al cerrar, una fila cruda de REGISTRO_DECRETOS solo existe si un decreto la usa con SU llave natural (sha256 del mismo JSON de guardar.ts)", () => {
    expect(codigo).toMatch(/CREATE CONSTRAINT TRIGGER "fila_fuente_decretos_usada"\s+AFTER INSERT ON "fila_fuente"\s+DEFERRABLE INITIALLY DEFERRED\s+FOR EACH ROW EXECUTE FUNCTION "inv_decretos_fila_fuente_usada"\(\);/);
    const u = cuerpos.get("inv_decretos_fila_fuente_usada")!;
    expect(u).toContain('d."filaFuenteId" = NEW.id');
    expect(u).toContain("encode(sha256(convert_to(");
    for (const trozo of ["'[\"REGISTRO_DECRETOS\",'", "to_json(d.\"instrumentoId\")::text", "to_json(d.tipo::text)::text", "to_char(d.\"fechaAnuncio\", 'YYYY-MM-DD')", "d.cuota", "d.version"]) expect(u, trozo).toContain(trozo);
    expect(u).toContain("ERRCODE = 'check_violation'");
  });

  it("M1: un CONSTRAINT TRIGGER diferido AFTER UPDATE exige, al cerrar, la sucesora vigente con la versión siguiente (solo a quien no es el dueño)", () => {
    expect(codigo).toMatch(/CREATE CONSTRAINT TRIGGER "dividendo_decretado_retiro_sucesor"\s+AFTER UPDATE ON "dividendo_decretado"\s+DEFERRABLE INITIALLY DEFERRED\s+FOR EACH ROW EXECUTE FUNCTION "inv_decretos_retiro_sucesor"\(\);/);
    const s = cuerpos.get("inv_decretos_retiro_sucesor")!;
    expect(s).toContain("s.version = NEW.version + 1");
    for (const campo of ['"instrumentoId"', '"fechaAnuncio"', "tipo", "cuota"]) expect(s).toMatch(new RegExp(`s\\.${campo.replace(/"/g, '"')} .*= NEW\\.${campo.replace(/"/g, '"')}`));
    expect(s).toContain('s."reemplazadoEn" IS NULL');
    expect(s).toContain("ERRCODE = 'check_violation'");
  });
});

describe("el guardián vigila lo de la migración *_decretos_integridad", () => {
  it("lista los cinco disparadores con su definición exacta", () => {
    for (const d of [
      "['carga_archivo', 'carga_archivo_decretos_insercion', 'CREATE TRIGGER carga_archivo_decretos_insercion BEFORE INSERT ON public.carga_archivo FOR EACH ROW EXECUTE FUNCTION inv_decretos_carga_insercion()']",
      "['fila_fuente', 'fila_fuente_decretos_insercion', 'CREATE TRIGGER fila_fuente_decretos_insercion BEFORE INSERT ON public.fila_fuente FOR EACH ROW EXECUTE FUNCTION inv_decretos_fila_fuente_insercion()']",
      "['fila_de_carga', 'fila_de_carga_decretos_insercion', 'CREATE TRIGGER fila_de_carga_decretos_insercion BEFORE INSERT ON public.fila_de_carga FOR EACH ROW EXECUTE FUNCTION inv_decretos_fila_de_carga_insercion()']",
      "['fila_fuente', 'fila_fuente_decretos_usada', 'CREATE CONSTRAINT TRIGGER fila_fuente_decretos_usada AFTER INSERT ON public.fila_fuente DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION inv_decretos_fila_fuente_usada()']",
      "['dividendo_decretado', 'dividendo_decretado_retiro_sucesor', 'CREATE CONSTRAINT TRIGGER dividendo_decretado_retiro_sucesor AFTER UPDATE ON public.dividendo_decretado DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION inv_decretos_retiro_sucesor()']",
    ]) expect(guardian).toContain(d);
  });

  it("lista las cinco funciones con el md5 exacto de su código y su search_path", () => {
    expect(cuerpos.size).toBe(5);
    for (const f of FUNCIONES) {
      const md5 = createHash("md5").update(cuerpos.get(f) ?? "x").digest("hex");
      expect(guardian, f).toContain(`['${f}', '${md5}', '${SET}']`);
    }
  });
});

describe("el guardián: ningún rol de la app es miembro del dueño de las tablas de los decretos", () => {
  it("la prueba de membresía incluye carga_archivo, fila_fuente, fila_de_carga y dividendo_decretado, para inv_app, inv_ia, inv_precios e inv_alertas", () => {
    const bloques = [...guardian.matchAll(/FOR x IN\s+SELECT r\.rolname \|\| ' en ' \|\| c\.relname[\s\S]*?END LOOP;/g)].map((m) => m[0]);
    const mio = bloques.find((b) => b.includes("to_regclass('public.fila_fuente')") && b.includes("to_regclass('public.dividendo_decretado')"));
    expect(mio, "falta el bloque de membresía de los decretos").toBeDefined();
    for (const t of ["carga_archivo", "fila_fuente", "fila_de_carga", "dividendo_decretado"]) expect(mio!, t).toContain(`to_regclass('public.${t}')`);
    for (const r of ["inv_app", "inv_ia", "inv_precios", "inv_alertas"]) expect(mio!, r).toContain(`'${r}'`);
    expect(mio!).toContain("pg_has_role(r.oid, c.relowner, 'MEMBER')");
  });
});
