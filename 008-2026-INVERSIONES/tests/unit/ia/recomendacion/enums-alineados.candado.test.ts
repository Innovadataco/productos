// Candado R-IA1: cada enum de ids.ts es IGUAL al del módulo dueño (src/operar/…). Los dueños declaran sus códigos como TIPOS
// (no hay constante en tiempo de ejecución), así que se leen del texto fuente: no hay import, ni ciclo, ni capa cruzada
// (src/ia no importa de src/operar). Con R_IA_DUENOS apuntando a una carpeta con veredicto.ts, plan.ts, plazo.ts, secciones.ts
// y dia.ts se prueban los módulos que aún no están en esta rama; sin esa variable, se prueban los que ya están en `src/operar`.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { entradaDeId } from "@/ia/recomendacion/ids";

const RAIZ = resolve(__dirname, "../../../../src/operar");
const OVERRIDE = process.env.R_IA_DUENOS;
function ruta(archivo: string, ubicacion: string): string {
  return OVERRIDE ? join(OVERRIDE, archivo) : join(RAIZ, ubicacion, archivo);
}

/** Los códigos de `export type NOMBRE = …;`: los `codigo:`/`estado:` de una unión de objetos o, si no, los literales entre comillas. */
export function codigosDeTipo(fuente: string, nombre: string): string[] {
  const m = new RegExp(`export type ${nombre} =([\\s\\S]*?);\\s*\\n`).exec(fuente);
  if (m === null) throw new Error(`No se encontró el tipo ${nombre}.`);
  const cuerpo = m[1] as string;
  const conClave = [...cuerpo.matchAll(/(?:codigo|estado): "([A-Z_]+)"/g)].map((x) => x[1] as string);
  return (conClave.length > 0 ? conClave : [...cuerpo.matchAll(/"([A-Z_]+)"/g)].map((x) => x[1] as string)).sort();
}
const enumDe = (id: string): string[] => Object.keys(entradaDeId(id)?.etiquetas ?? {}).sort();

interface Caso { nombre: string; archivo: string; ubicacion: string; tipo: string; ids: string[]; menos?: string[] }
const CASOS: Caso[] = [
  { nombre: "lado de la operación", archivo: "tipos.ts", ubicacion: "simulador", tipo: "LadoSimulado", ids: ["OP_LADO"] },
  { nombre: "veredicto", archivo: "veredicto.ts", ubicacion: "decision", tipo: "CodigoVeredicto", ids: ["VERED_DECISION", "MEM_1_RECOMENDACION", "MEM_3_RECOMENDACION"] },
  { nombre: "motivos del veredicto", archivo: "veredicto.ts", ubicacion: "decision", tipo: "Motivo", ids: ["VERED_MOTIVO_1", "VERED_MOTIVO_3"] },
  { nombre: "estado del plan", archivo: "plan.ts", ubicacion: "decision", tipo: "CodigoEstadoPlan", ids: ["PLAN_ESTADO"] },
  { nombre: "calidad de la sección", archivo: "secciones.ts", ubicacion: "decision", tipo: "Calidad", ids: ["CALIDAD_B", "CALIDAD_C", "CALIDAD_D", "CALIDAD_E", "CALIDAD_N", "CALIDAD_F", "CALIDAD_G", "CALIDAD_H", "CALIDAD_V"] },
  { nombre: "estado del día", archivo: "dia.ts", ubicacion: "decision", tipo: "EstadoDia", ids: ["N_ESTADO"] },
  { nombre: "tendencia de la última hora", archivo: "dia.ts", ubicacion: "decision", tipo: "Tendencia", ids: ["N_TENDENCIA_1H"] },
  { nombre: "plazo mínimo (además de la fecha)", archivo: "plazo.ts", ubicacion: "decision", tipo: "PlazoMinimo", ids: ["VERED_PLAZO_MINIMO"], menos: ["FECHA"] },
];

describe("los enums del paquete son los del módulo dueño", () => {
  it("el lector de tipos entiende uniones de literales, de objetos y Extract", () => {
    expect(codigosDeTipo('export type A = "X" | "Y_Z";\n', "A")).toEqual(["X", "Y_Z"]);
    expect(codigosDeTipo('export type B =\n  | { readonly codigo: "P"; readonly n: number }\n  | { readonly codigo: "Q" };\n', "B")).toEqual(["P", "Q"]);
    expect(codigosDeTipo('export type C = Extract<D, "COMPRAR" | "VENDER">;\n', "C")).toEqual(["COMPRAR", "VENDER"]);
    expect(() => codigosDeTipo("", "Z")).toThrow();
  });
  for (const caso of CASOS) {
    const archivo = ruta(caso.archivo, caso.ubicacion);
    it.skipIf(!existsSync(archivo))(`${caso.nombre}: ${caso.ids[0]} = ${caso.tipo} de ${caso.archivo}`, () => {
      const dueño = codigosDeTipo(readFileSync(archivo, "utf8"), caso.tipo).filter((c) => !(caso.menos ?? []).includes(c));
      expect(dueño.length).toBeGreaterThan(0);
      for (const id of caso.ids) expect(enumDe(id), id).toEqual(dueño);
    });
  }
  it("al menos el lado de la operación se compara aquí mismo (su dueño ya está en la rama)", () => {
    expect(existsSync(ruta("tipos.ts", "simulador")) || OVERRIDE !== undefined).toBe(true);
  });
});
