// Riesgo de la acción en la hoja de vida (HOJA-R, H4b): lo que hoy muestra /analisis por especie (rendimiento a 1, 3, 6 y
// 12 m, volatilidad, caída, peso y contribución al riesgo), tomado de la fila de analizar() sin recalcular. Igualdad fila
// por fila con el motor y con la fila común (la que antes compartía /analisis, ya retirada). Puro. Datos inventados (FICTICIA-*, 2026 y 2027).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { analizar } from "@/analisis/analizar";
import type { Analisis, AnalisisEspecie } from "@/analisis/tipos";
import { conSigno, filaDeRiesgo, porcentaje } from "@/operar/hoja/fila-riesgo";
import { ESPECIE_CERRADA, riesgoDeLaEspecie, type RiesgoDeLaEspecie } from "@/operar/hoja/riesgo";
import { cerrada, D, dia, portafolio, retornosRepetidos, serieDeRetornos, type EspecieFicticia } from "../../analisis/fixtures/portafolio.ficticio";
import { DIAS_300, FESTIVOS } from "./apoyo.ficticio";

const especie = (id: string, cantidad: number, inicial: number, escala: number, dias = DIAS_300): EspecieFicticia => ({
  id, cantidad, cierres: serieDeRetornos(dias, inicial, retornosRepetidos(dias.length - 1, escala)),
});

const entradas = portafolio(
  [
    especie("FICTICIA-A", 37, 1237.4, 1),
    especie("FICTICIA-B", 11, 4613.27, 2),
    especie("FICTICIA-C", 23, 905.61, 1.3, DIAS_300.slice(200)),
    { id: "FICTICIA-N", cantidad: 13, cierres: [], cierreTablero: null, soloTablero: true },
  ],
  { historia: { noHabiles: FESTIVOS }, cerradas: [cerrada("FICTICIA-X", { precio: D("905.61"), fecha: dia("2027-03-30") })] },
);
const a: Analisis = analizar(entradas);
const fila = (r: RiesgoDeLaEspecie) => {
  if (r.estado !== "EN_PORTAFOLIO") throw new Error(`debía estar en el portafolio: ${r.estado}`);
  return r;
};
const delMotor = (id: string): AnalisisEspecie => a.especies.find((e) => e.instrumentoId === id)!;

describe("riesgo de la acción · igualdad con analizar() fila por fila", () => {
  it("el portafolio de prueba tiene las cuatro situaciones (cubierta, sin historia, sin cierre, cerrada)", () => {
    expect(a.especies.map((e) => e.instrumentoId).sort()).toEqual(["FICTICIA-A", "FICTICIA-B", "FICTICIA-C", "FICTICIA-N"]);
    expect(delMotor("FICTICIA-A").riesgo.estado).toBe("CUBIERTA");
    expect(delMotor("FICTICIA-C").riesgo.estado).toBe("SIN_HISTORIA");
    expect(delMotor("FICTICIA-N").riesgo.estado).toBe("SIN_VALOR");
    expect(a.sinTenencia.map((s) => s.instrumentoId)).toEqual(["FICTICIA-X"]);
  });

  it.each(["FICTICIA-A", "FICTICIA-B"])("%s: cada cifra sale de su fila de analizar()", (id) => {
    const e = delMotor(id);
    if (e.historia.estado !== "CON_HISTORIA" || e.riesgo.estado !== "CUBIERTA" || e.peso === null) throw new Error("la fila debía estar completa");
    const r = fila(riesgoDeLaEspecie(a, id));
    expect(r.id).toBe(id);
    expect(r.peso).toBe(porcentaje(e.peso));
    expect(r.ventanas).toEqual(e.historia.ventanas.map((v) => (v.estado === "CALCULADA" ? conSigno(v.total) : "sin historia")));
    expect(r.volatilidad).toBe(porcentaje(e.riesgo.volatilidadAnual));
    expect(r.contribucion).toBe(porcentaje(e.riesgo.contribucion!.contribucionPct));
    expect(r.caida).toBe(e.historia.caidaMaxima.estado === "CAIDA" ? porcentaje(e.historia.caidaMaxima.fraccion) : "sin caída");
  });

  it.each(["FICTICIA-A", "FICTICIA-B"])("%s: el dividendo sobre el precio (12 m) sale de dividendo12m del motor (BORRADO: viene de /analisis)", (id) => {
    const e = delMotor(id);
    const r = fila(riesgoDeLaEspecie(a, id));
    expect(e.dividendo12m).not.toBeNull();
    expect(e.dividendo12m!.descartados).toBe(0);
    expect(r.dividendo).toBe(porcentaje(e.dividendo12m!.fraccion));
  });

  it("el dividendo sin base se dice en palabras, nunca como 0: sin cierre, o sin historia", () => {
    expect(fila(riesgoDeLaEspecie(a, "FICTICIA-N")).dividendo).toBe("sin cierre");
    const sinDiv = { ...a, especies: a.especies.map((e) => (e.instrumentoId === "FICTICIA-A" ? { ...e, dividendo12m: null } : e)) } as Analisis;
    expect(fila(riesgoDeLaEspecie(sinDiv, "FICTICIA-A")).dividendo).toBe("sin historia");
  });

  it("un dividendo con pagos descartados no se pinta como un 0 limpio: lo dice", () => {
    const con = { ...a, especies: a.especies.map((e) => (e.instrumentoId === "FICTICIA-A" ? { ...e, dividendo12m: { fraccion: 0, pagos: 0, conBruto: false, descartados: 2 } } : e)) } as Analisis;
    expect(fila(riesgoDeLaEspecie(con, "FICTICIA-A")).dividendo).toBe("0,0 % (2 pagos sin tenencia clara)");
    const uno = { ...a, especies: a.especies.map((e) => (e.instrumentoId === "FICTICIA-A" ? { ...e, dividendo12m: { fraccion: 0.0123, pagos: 1, conBruto: true, descartados: 1 } } : e)) } as Analisis;
    expect(fila(riesgoDeLaEspecie(uno, "FICTICIA-A")).dividendo).toBe("1,2 % (1 pago sin tenencia clara)");
  });

  it("las contribuciones de las especies cubiertas suman el 100 % del riesgo", () => {
    const suma = ["FICTICIA-A", "FICTICIA-B"].reduce((s, id) => s + (delMotor(id).riesgo.estado === "CUBIERTA" ? (delMotor(id).riesgo as { contribucion: { contribucionPct: number } }).contribucion.contribucionPct : 0), 0);
    expect(suma).toBeCloseTo(1, 6);
  });

  it("todas las filas vivas coinciden con la fila común del motor (peso, ventanas, volatilidad, caída, dividendo y contribución): la misma que usaba /analisis, ya retirada", () => {
    expect(a.especies).toHaveLength(4);
    for (const e of a.especies) {
      const r = fila(riesgoDeLaEspecie(a, e.instrumentoId));
      const comun = filaDeRiesgo(e);
      expect({ peso: r.peso, ventanas: r.ventanas, volatilidad: r.volatilidad, caida: r.caida, dividendo: r.dividendo, contribucion: r.contribucion }).toEqual(comun);
    }
  });

  it("sin historia suficiente: se dice con palabras, nunca con un 0", () => {
    const r = fila(riesgoDeLaEspecie(a, "FICTICIA-C"));
    expect(r.volatilidad).toBe("sin historia suficiente");
    expect(r.contribucion).toBe("sin historia suficiente");
    expect(r.ventanas).toEqual(["sin historia", "sin historia", "sin historia", "sin historia"]);
  });

  it("sin cierre en el tablero: peso, volatilidad y contribución dicen «sin cierre»", () => {
    const r = fila(riesgoDeLaEspecie(a, "FICTICIA-N"));
    expect([r.peso, r.volatilidad, r.contribucion]).toEqual(["sin cierre", "sin cierre", "sin cierre"]);
  });
});

describe("riesgo de la acción · especie cerrada o desconocida", () => {
  it("una especie cerrada lleva «la especie ya no está en el portafolio», sin peso ni contribución", () => {
    const r = riesgoDeLaEspecie(a, "FICTICIA-X");
    expect(r).toEqual({ estado: "CERRADA", id: "FICTICIA-X", texto: "la especie ya no está en el portafolio" });
    expect(ESPECIE_CERRADA).toBe("la especie ya no está en el portafolio");
    expect(Object.keys(r)).not.toEqual(expect.arrayContaining(["peso"]));
    expect(Object.keys(r)).not.toEqual(expect.arrayContaining(["contribucion"]));
    expect(JSON.stringify(r)).not.toMatch(/\b0(,0)? %|"0"|:0\b/);
  });

  it("una especie que el análisis no conoce no se declara cerrada: no se afirma lo que no se sabe", () => {
    expect(riesgoDeLaEspecie(a, "FICTICIA-NO-EXISTE")).toEqual({ estado: "SIN_ANALISIS", id: "FICTICIA-NO-EXISTE", texto: "el análisis no trae esta especie" });
  });

  it("un portafolio sin ninguna especie viva: la cerrada sigue diciendo lo mismo", () => {
    const vacio = analizar(portafolio([], { historia: { noHabiles: FESTIVOS }, cerradas: [cerrada("FICTICIA-X", null)] }));
    expect(riesgoDeLaEspecie(vacio, "FICTICIA-X").estado).toBe("CERRADA");
  });
});

describe("riesgo de la acción · un solo analizar(), nada recalculado", () => {
  const fuente = readFileSync(join(process.cwd(), "src", "operar", "hoja", "riesgo.ts"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

  it("el módulo no importa el motor para calcular: solo tipos y la fila común", () => {
    expect(fuente).not.toMatch(/import\s+(?!type)[^;]*from\s+"@\/analisis\/(analizar|historia-propia|riesgo-comun|riesgo|ventanas|caida|volatilidad)"/);
    expect(fuente).not.toMatch(/\banalizar\s*\(/);
    expect(fuente).not.toMatch(/historiaPropia|riesgoComun|armarHistoria/);
  });

  it("es determinista y no toca el análisis recibido", () => {
    const antes = JSON.stringify(a, (_, v) => (typeof v === "bigint" ? v.toString() : v));
    const uno = riesgoDeLaEspecie(a, "FICTICIA-A");
    expect(riesgoDeLaEspecie(a, "FICTICIA-A")).toEqual(uno);
    expect(JSON.stringify(a, (_, v) => (typeof v === "bigint" ? v.toString() : v))).toBe(antes);
  });
});
