// docker/migrador/privilegios.sql · inv_app y los decretos (D1, /edicion/decretos): exactamente los permisos de la lista
// única (permisos-decretos.ts), todos POR COLUMNA, después del REVOKE ALL de cada corrida; ningún instante (los pone la base);
// el UPDATE de dividendo_decretado es solo de "reemplazadoEn"; nada de DELETE; la cabecera dice el riesgo residual; y lo que
// inv_ia e inv_alertas leen de los decretos no cambia. Que muerdan en una PostgreSQL real lo prueba roles-base.test.ts (CI).
import { describe, expect, it } from "vitest";
import { leer008 } from "./falsos";
import { CARGA_ARCHIVO_INSERT, DIVIDENDO_DECRETADO_INSERT, FILA_DE_CARGA_INSERT, FILA_FUENTE_INSERT, PERMISOS_APP_DECRETOS, PROHIBIDAS_APP_DECRETOS } from "./permisos-decretos";
import { filasPermisos, type Permiso } from "./permisos-precios";
import { grantsDe } from "./matriz-privilegios";

const crudo = leer008("docker/migrador/privilegios.sql");
const sql = crudo.replace(/--.*$/gm, "");
const TABLAS = ["carga_archivo", "fila_fuente", "fila_de_carga", "dividendo_decretado"];
const RE_GRANT = /GRANT\s+([A-Z]+)\s*(?:\(([^)]*)\))?\s+ON\s+TABLE\s+public\.([a-z_]+)\s+TO\s+inv_app\s*;/g;
const deApp = (): Permiso[] =>
  [...sql.matchAll(RE_GRANT)]
    .filter((m) => TABLAS.includes(m[3]!))
    .map((m) => ({ tabla: m[3]!, privilegio: m[1]! as Permiso["privilegio"], columnas: m[2] ? m[2].split(",").map((c) => c.trim().replace(/^"|"$/g, "")) : [] }));

const esquema = leer008("prisma/schema.prisma").replace(/\/\/.*$/gm, "");
const modelos = new Map([...esquema.matchAll(/model (\w+) \{([\s\S]*?)\n\}/g)].map((m) => [m[1]!, m[2]!]));
function columnasDe(tabla: string): string[] {
  const cuerpo = [...modelos.values()].find((c) => new RegExp(`@@map\\("${tabla}"\\)`).test(c)) ?? "";
  expect(cuerpo, tabla).not.toBe("");
  return cuerpo
    .split("\n")
    .map((l) => /^\s+(\w+)\s+(\w+)(\[\])?/.exec(l))
    .filter((m): m is RegExpExecArray => m !== null && !modelos.has(m[2]!) && (!m[3] || m[2] === "String"))
    .map((m) => m[1]!);
}

describe("privilegios de inv_app para los decretos (D1)", () => {
  it("exactamente los permisos de la lista única, todos por columna (ninguno de tabla completa)", () => {
    expect(deApp().length).toBeGreaterThan(0);
    expect(filasPermisos(deApp())).toEqual(filasPermisos(PERMISOS_APP_DECRETOS));
    expect([...sql.matchAll(/GRANT\s+(?!SELECT)[A-Z]+\s+ON\s+TABLE\s+public\.(carga_archivo|fila_fuente|fila_de_carga|dividendo_decretado)\s+TO\s+inv_app/g)]).toEqual([]);
  });

  it("todo GRANT a inv_app sobre esas cuatro tablas tiene la forma de la lista (nada se escapa), y sin DELETE, TRUNCATE ni REFERENCES", () => {
    const todos = [...sql.matchAll(/GRANT[^;]*\bON\s+TABLE\s+public\.(carga_archivo|fila_fuente|fila_de_carga|dividendo_decretado)\s+TO\s+inv_app\b/g)];
    expect(todos).toHaveLength(PERMISOS_APP_DECRETOS.length);
    for (const m of todos) expect(m[0]).not.toMatch(/DELETE|TRUNCATE|REFERENCES|TRIGGER|\bALL\b/);
  });

  it("las columnas de cada INSERT existen en el esquema; fila_fuente, fila_de_carga y decretos llevan todas menos sus instantes", () => {
    for (const t of TABLAS) expect(columnasDe(t).length, t).toBeGreaterThan(2);
    for (const c of CARGA_ARCHIVO_INSERT) expect(columnasDe("carga_archivo"), c).toContain(c);
    expect([...FILA_FUENTE_INSERT].sort()).toEqual([...columnasDe("fila_fuente")].sort());
    expect([...FILA_DE_CARGA_INSERT].sort()).toEqual([...columnasDe("fila_de_carga")].sort());
    expect([...DIVIDENDO_DECRETADO_INSERT].sort()).toEqual(columnasDe("dividendo_decretado").filter((c) => c !== "registradoEn" && c !== "reemplazadoEn").sort());
  });

  it("ningún permiso de inv_app nombra un instante ni lo de la reversión de una carga", () => {
    for (const [tabla, prohibidas] of Object.entries(PROHIBIDAS_APP_DECRETOS)) {
      for (const columna of prohibidas) expect(columnasDe(tabla), `${tabla}.${columna}`).toContain(columna);
      for (const p of deApp().filter((x) => x.tabla === tabla && x.privilegio === "INSERT")) for (const c of prohibidas) expect(p.columnas, `${tabla}.${c}`).not.toContain(c);
    }
    expect(deApp().filter((p) => p.privilegio === "UPDATE")).toEqual([{ tabla: "dividendo_decretado", privilegio: "UPDATE", columnas: ["reemplazadoEn"] }]);
  });

  it("los GRANT van después del REVOKE ALL de cada corrida (parten de cero) y la base da los instantes (DEFAULT clock_timestamp)", () => {
    const revoke = sql.indexOf("REVOKE ALL ON ALL TABLES IN SCHEMA public FROM inv_app;");
    expect(revoke).toBeGreaterThan(-1);
    for (const t of TABLAS) expect(sql.search(new RegExp(`GRANT (INSERT|UPDATE) \\([^)]*\\) ON TABLE public\\.${t} TO inv_app;`)), t).toBeGreaterThan(revoke);
    const esquemaCrudo = leer008("prisma/schema.prisma");
    expect(esquemaCrudo).toMatch(/cargadoEn\s+DateTime\s+@default\(dbgenerated\("clock_timestamp\(\)"\)\)/);
    expect(esquemaCrudo).toMatch(/registradoEn\s+DateTime\s+@default\(dbgenerated\("clock_timestamp\(\)"\)\)/);
  });

  it("la cabecera explica la ampliación y su riesgo residual: decretos falsos sí, fecharlos, editarlos o borrarlos no", () => {
    const cabecera = crudo.slice(0, crudo.indexOf("DO $$"));
    expect(cabecera).toMatch(/dividendo_decretado[^\n]*\n(?:--[^\n]*\n)*?--[^\n]*Riesgo residual/);
    expect(cabecera).toMatch(/decretos falsos/);
    expect(cabecera).toMatch(/fecharlos, editarlos ni borrarlos/);
  });

  it("el riesgo residual no dice que el autor delata: lo único que delata es la hora que pone la base; y nombra la migración que acota fuentes y retiros", () => {
    const plano = crudo.slice(0, crudo.indexOf("DO $$")).replace(/\n--\s*/g, " ");
    expect(plano).not.toMatch(/la hora de la base y el autor\) lo delata/);
    expect(plano).toMatch(/el autor NO delata/);
    expect(plano).toMatch(/lo único que lo delata es la hora que pone la base/);
    expect(plano).toContain("20261127220000_decretos_integridad");
    // B-1: con la clave de inv_app se puede «anular» una cuota con una versión siguiente anulada=true (con nota): riesgo residual dicho.
    expect(plano).toMatch(/anular[^.]*versión siguiente[^.]*anulada/);
    expect(plano).not.toMatch(/retirar una versión vigente sin sucesor;/);
  });

  it("la migración de «quién registró» dice la verdad de registradoEn: lo pisa el disparador y el DEFAULT queda por paridad con Prisma", () => {
    const m = leer008("prisma/migrations/20261127210000_decreto_registrado_por/migration.sql").replace(/\n--\s*/g, " ");
    expect(m).toMatch(/registradoEn[^.]*lo pisa el disparador inv_solo_retiro con now\(\)/);
    expect(m).toMatch(/DEFAULT queda solo por paridad con Prisma/);
    expect(m).not.toMatch(/la base las pone, como en las demás tablas/);
  });

  it("lo que inv_ia e inv_alertas leen de los decretos no cambia (la columna nueva no les llega: falla cerrada)", () => {
    expect(sql).toMatch(/GRANT SELECT \(id, "instrumentoId", tipo, cuota, "valorPorAccion", moneda, "fechaAnuncio", "fechaEx", "fechaPago", "referenciaOficial", version, anulada, "reemplazadoEn"\) ON TABLE public\.dividendo_decretado TO inv_ia;/);
    expect(sql).toMatch(/GRANT SELECT \(id, "instrumentoId", "fechaEx", "fechaPago", anulada, "reemplazadoEn"\) ON TABLE public\.dividendo_decretado TO inv_alertas;/);
    expect(sql).not.toMatch(/registradoPorId[^;]*\bTO\s+inv_(ia|alertas)/);
  });

  // INV-SPEC-17 / D-042: la columna "dominioEmisor" de instrumento la escribe SOLO inv_dueno; inv_app la lee (SELECT de la tabla entera, de crear-roles-prod.sql).
  it("D-042 · inv_app NO tiene UPDATE ni INSERT sobre instrumento (ni de tabla ni de columna, ni de \"dominioEmisor\"): la columna la escribe solo inv_dueno", () => {
    const deInstrumento = [...sql.matchAll(/GRANT\s+([^;]*?)\s+ON\s+TABLE\s+public\.instrumento\s+TO\s+([a-z_,\s]+);/g)];
    expect(deInstrumento.length).toBeGreaterThan(0); // control positivo: inv_precios, inv_ia e inv_alertas sí tienen su SELECT por columna
    for (const m of deInstrumento.filter((x) => /\binv_app\b/.test(x[2]!))) expect(m[0], m[0]).not.toMatch(/UPDATE|INSERT|DELETE|ALL/);
    expect(sql).not.toMatch(/dominioEmisor[^;]*\bTO\s+inv_app/);
    expect(sql).not.toMatch(/GRANT\s+(UPDATE|INSERT)[^;]*ON\s+TABLE\s+public\.instrumento\s+TO\s+inv_app/);
    expect(deApp().filter((p) => p.tabla === "instrumento")).toEqual([]);
  });

  it("D-042 · inv_app LEE el dominio: tiene SELECT de toda tabla de public (privilegios.sql), instrumento incluida", () => {
    expect(sql).toMatch(/GRANT\s+SELECT\s+ON\s+ALL\s+TABLES\s+IN\s+SCHEMA\s+public\s+TO\s+inv_app/);
    expect(grantsDe(crudo).filas).toContain("inv_app|*tablas||SELECT");
  });

  it("D-042 · inv_ia, inv_alertas e inv_precios no leen el dominio: sus SELECT sobre instrumento son por columna y ninguna es \"dominioEmisor\" (falla cerrada)", () => {
    const filas = grantsDe(crudo).filas.filter((f) => f.startsWith("inv_ia|instrumento|") || f.startsWith("inv_alertas|instrumento|") || f.startsWith("inv_precios|instrumento|"));
    expect(filas.length).toBeGreaterThan(0);
    for (const f of filas) {
      expect(f, f).toMatch(/\|SELECT$/);
      expect(f, f).not.toContain("dominioEmisor");
      expect(f.split("|")[2], f).not.toBe(""); // nunca de tabla completa
    }
    expect(sql).not.toMatch(/dominioEmisor/);
  });

  it("D-042 · fuera de inv_app (que lee toda tabla), solo inv_ia, inv_alertas e inv_precios tocan instrumento, y por columna", () => {
    const matriz = grantsDe(crudo).filas.filter((f) => /\|instrumento\|/.test(f)).map((f) => f.split("|")[0]);
    expect(new Set(matriz)).toEqual(new Set(["inv_ia", "inv_alertas", "inv_precios"]));
  });
});
