// D-038 R2b · candado: los topes de fila.ts son los CHECK de la migración (leída como texto, sin base). Si uno cambia sin el otro, rojo.
// Con la app más estricta que la base nada se rompe; con la app más laxa, Postgres rechaza (23514) y la simulación no se guarda.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { armarFila, ErrorFilaSimulacion, FORMATO_SIMULACION, MAX_NEMOTECNICO, MAX_TRAYECTORIAS, TOPES_JSONB } from "@/operar/guardadas/fila";
import { partesFicticias } from "./apoyo/fila.ficticio";
import { ruta008 } from "../../produccion/falsos";

const dir = ruta008("prisma/migrations");
const carpeta = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && /^\d{14}_simulacion_guardada$/.test(d.name));
const SQL = carpeta.length === 1 ? readFileSync(path.join(dir, carpeta[0]!.name, "migration.sql"), "utf8").replace(/--.*$/gm, "") : "";

/** El cuerpo del CHECK `simulacion_guardada_<nombre>_chk`. */
function check(sql: string, nombre: string): string {
  const m = new RegExp(`CONSTRAINT "simulacion_guardada_${nombre}_chk" CHECK \\((.*)\\);`).exec(sql);
  if (!m) throw new Error(`falta el CHECK ${nombre}`);
  return m[1]!;
}
const entero = (sql: string, nombre: string, re: RegExp): number => {
  const m = re.exec(check(sql, nombre));
  if (!m) throw new Error(`el CHECK ${nombre} no tiene la forma esperada`);
  return Number(m[1]);
};
const maxNemotecnico = (sql: string): number => entero(sql, "nemotecnico", /BETWEEN 1 AND (\d+)\)?$/);
const maxTrayectorias = (sql: string): number => entero(sql, "reproduccion", /"trayectorias" BETWEEN 1 AND (\d+)/);
const limiteDiezA = (sql: string, nombre: string, columna: string): bigint => {
  const m = new RegExp(`"${columna}" < (\\d+)`).exec(check(sql, nombre));
  if (!m) throw new Error(`el CHECK ${nombre} no tiene tope`);
  return BigInt(m[1]!);
};
const topesTamano = (sql: string): Record<string, number> =>
  Object.fromEntries([...check(sql, "tamano").matchAll(/octet_length\("(\w+)"::text\) <= (\d+)/g)].map((m) => [m[1]!, Number(m[2])]));
const regexDe = (sql: string, nombre: string, columna: string): RegExp => {
  const m = new RegExp(`"${columna}" ~ '([^']+)'`).exec(check(sql, nombre));
  if (!m) throw new Error(`el CHECK ${nombre} no tiene regex`);
  return new RegExp(m[1]!);
};

const acepta = (f: () => unknown): boolean => {
  try {
    f();
    return true;
  } catch (e) {
    if (!(e instanceof ErrorFilaSimulacion)) throw e;
    return false;
  }
};
const conEntradas = (cambio: Record<string, unknown>) => {
  const p = partesFicticias();
  return { ...p, entradas: { ...p.entradas, ...cambio } };
};

describe("fila.ts frente a los CHECK de la migración", () => {
  it("la migración se leyó", () => {
    expect(SQL).toContain("simulacion_guardada_nemotecnico_chk");
  });

  it("nemotécnico: la constante es el tope del CHECK", () => {
    expect(MAX_NEMOTECNICO).toBe(maxNemotecnico(SQL));
  });
  it("trayectorias: la constante es el tope del CHECK", () => {
    expect(MAX_TRAYECTORIAS).toBe(maxTrayectorias(SQL));
  });
  it("control positivo: con el texto alterado, la atadura se pone en rojo", () => {
    const nem = SQL.replace(/(nemotecnico"\) BETWEEN 1 AND )\d+/, "$1999");
    const tray = SQL.replace(/("trayectorias" BETWEEN 1 AND )\d+/, "$1999999");
    expect(maxNemotecnico(nem)).not.toBe(MAX_NEMOTECNICO);
    expect(maxTrayectorias(tray)).not.toBe(MAX_TRAYECTORIAS);
    expect(maxNemotecnico(SQL)).toBe(MAX_NEMOTECNICO);
  });

  it("topes de tamaño del jsonb: los mismos octetos", () => {
    expect(topesTamano(SQL)).toEqual(TOPES_JSONB);
    expect(topesTamano(SQL.replace("<= 4096", "<= 4097"))).not.toEqual(TOPES_JSONB);
  });

  it.each([
    ["cantidad", "cantidad", "cantidad"],
    ["precio_limite", "precioLimite", "precioLimite"],
  ])("%s: el último valor bajo 10^13 pasa y 10^13 no", (nombre, columna, campo) => {
    const tope = limiteDiezA(SQL, nombre, columna);
    expect(tope).toBe(10n ** 13n);
    expect(acepta(() => armarFila(conEntradas({ [campo]: String(tope - 1n) }) as never))).toBe(true);
    expect(acepta(() => armarFila(conEntradas({ [campo]: String(tope) }) as never))).toBe(false);
  });
  it("saldo: bajo 10^13 pasa y 10^13 no", () => {
    const tope = limiteDiezA(SQL, "saldo", "saldo");
    const con = (s: string) => {
      const p = partesFicticias(s);
      return armarFila(p);
    };
    expect(tope).toBe(10n ** 13n);
    expect(acepta(() => con(String(tope - 1n)))).toBe(true);
    expect(acepta(() => con(String(tope)))).toBe(false);
  });
  it("precio usado: bajo 10^13 pasa y 10^13 no", () => {
    const tope = limiteDiezA(SQL, "precio_usado", "precioUsado");
    const con = (v: string) => {
      const p = partesFicticias();
      return armarFila({ ...p, precio: { ...p.precio, precio: v } });
    };
    expect(tope).toBe(10n ** 13n);
    expect(acepta(() => con(String(tope - 1n)))).toBe(true);
    expect(acepta(() => con(String(tope)))).toBe(false);
  });

  it("instrumentoId: la regex del CHECK y la de la app aceptan lo mismo", () => {
    const re = regexDe(SQL, "instrumento", "instrumentoId");
    for (const id of ["a", "a-1", "a".repeat(64), "a".repeat(65), "", "A", "a_b", "a b"]) {
      expect(acepta(() => armarFila(conEntradas({ instrumentoId: id }) as never)), JSON.stringify(id)).toBe(re.test(id));
    }
  });
  it("formato y huella: lo que arma la app cumple las regex del CHECK", () => {
    const f = armarFila(partesFicticias());
    expect(regexDe(SQL, "formato", "formato").test(FORMATO_SIMULACION)).toBe(true);
    expect(regexDe(SQL, "huella", "huella").test(f.huella)).toBe(true);
    expect(regexDe(SQL, "huella", "huella").test("A".repeat(64))).toBe(false);
  });
});
