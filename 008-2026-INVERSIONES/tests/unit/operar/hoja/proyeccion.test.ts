// HOJA-PI · el plegable «Proyección» de la hoja de vida (parte pura): p5, mediana y p95 a 3, 6 y 12 meses DESDE EL PRECIO ACTUAL,
// iguales a los de escenariosEspecie con los parámetros de /operar. Datos inventados (id-fict-a).
import { describe, expect, it, vi } from "vitest";
import { armarAbanico } from "@/app/proyecciones/abanico";
import { SEMILLA_PANTALLA, TRAYECTORIAS_PANTALLA } from "@/app/proyecciones/controles";
import { escenariosEspecie } from "@/operar/decision/escenarios-especie";
import { armarProyeccionHoja, escenariosHoja, MESES_PROYECCION_HOJA } from "@/operar/hoja/proyeccion";
import { armarRenglonProyeccion } from "@/operar/hoja/renglones";
import type { Seccion } from "@/operar/hoja/tipos";
import { PARAMETROS_ESPECIE } from "@/operar/practico/proyeccion";
import { validarParametros } from "@/proyecciones/parametros";
import { accion, diasHabiles, entradas, serieAleatoria, dia as diaP } from "../../proyecciones/ficticio";
import { D, especieViva } from "./ficticio";

function ok<T>(s: Seccion<T>): T {
  if (s.tipo !== "OK") throw new Error(`se esperaba OK y llegó ${JSON.stringify(s)}`);
  return s.valor;
}

const festivos = ["2026-05-18", "2026-12-08", "2027-01-11", "2027-05-17"].map(diaP);
const dias = diasHabiles("2026-01-05", 380, festivos);
const cierres = serieAleatoria(dias, 100, 7);
const accionA = accion("id-fict-a", 60, cierres);
const historia = entradas([accionA], { noHabiles: festivos });
const datos = especieViva({ entradas: historia });
const REFERENCIA = 131.5;

function esperado() {
  const parametros = validarParametros({ ...PARAMETROS_ESPECIE, trayectorias: TRAYECTORIAS_PANTALLA, semilla: SEMILLA_PANTALLA });
  if (!parametros.ok) throw new Error("parámetros");
  const e = escenariosEspecie({ historia, accion: accionA, referencia: REFERENCIA, parametros: parametros.valor });
  if (e.estado !== "OK") throw new Error("escenarios");
  return e;
}

describe("armarProyeccionHoja · igualdad con escenariosEspecie", () => {
  it("los horizontes son 3, 6 y 12 meses, en ese orden", () => {
    expect([...MESES_PROYECCION_HOJA]).toEqual([3, 6, 12]);
    expect(ok(armarProyeccionHoja(datos, D(REFERENCIA))).horizontes.map((h) => h.meses)).toEqual([3, 6, 12]);
  });

  it.each([3, 6, 12])("a %i meses, p5, mediana y p95 son los de escenariosEspecie, desde el precio actual", (meses) => {
    const h = ok(armarProyeccionHoja(datos, D(REFERENCIA))).horizontes.find((x) => x.meses === meses)!;
    const a = esperado().abanicos.get(meses)!;
    expect([h.p5, h.mediana, h.p95]).toEqual([a.p5, a.p50, a.p95]);
  });

  it("arranca del precio actual (no del último cierre): otra referencia da otra proyección, y la referencia viaja", () => {
    const uno = ok(armarProyeccionHoja(datos, D(REFERENCIA)));
    const otro = ok(armarProyeccionHoja(datos, D(REFERENCIA * 2)));
    expect([uno.referencia, otro.referencia]).toEqual([REFERENCIA, REFERENCIA * 2]);
    expect(otro.horizontes[2]!.mediana).toBeGreaterThan(uno.horizontes[2]!.mediana * 1.5);
  });

  it("a 12 meses coincide con el renglón de una línea (HOJA-1): una sola cifra para los dos", () => {
    const h = ok(armarProyeccionHoja(datos, D(REFERENCIA))).horizontes[2]!;
    const r = ok(armarRenglonProyeccion(datos, D(REFERENCIA)));
    expect([h.mediana, h.p5, h.p95]).toEqual([r.mediana, r.rango.p5, r.rango.p95]);
  });

  it("p5 ≤ mediana ≤ p95 en cada horizonte, y el abanico se abre con el plazo", () => {
    const hs = ok(armarProyeccionHoja(datos, D(REFERENCIA))).horizontes;
    for (const h of hs) {
      expect(h.p5).toBeLessThanOrEqual(h.mediana);
      expect(h.mediana).toBeLessThanOrEqual(h.p95);
    }
    const ancho = hs.map((h) => h.p95 - h.p5);
    expect(ancho[0]!).toBeLessThan(ancho[1]!);
    expect(ancho[1]!).toBeLessThan(ancho[2]!);
  });

  it("es determinista: la misma semilla da lo mismo", () => {
    expect(armarProyeccionHoja(datos, D(REFERENCIA))).toEqual(armarProyeccionHoja(datos, D(REFERENCIA)));
  });
});

describe("armarProyeccionHoja · los puntos del abanico", () => {
  const v = ok(armarProyeccionHoja(datos, D(REFERENCIA)));

  it("van en los meses 0, 1, 3, 6 y 12; el mes 0 es el precio actual en todas las curvas", () => {
    expect(v.puntos.map((p) => p.mes)).toEqual([0, 1, 3, 6, 12]);
    const p0 = v.puntos[0]!;
    expect([p0.p5, p0.p50, p0.p95]).toEqual([REFERENCIA, REFERENCIA, REFERENCIA]);
  });

  it("de 1 a 12 meses, p5 ≤ p50 ≤ p95, y son los de escenariosEspecie", () => {
    const e = esperado();
    for (const p of v.puntos.filter((x) => x.mes > 0)) {
      expect([p.p5 <= p.p50, p.p50 <= p.p95]).toEqual([true, true]);
      const a = e.abanicos.get(p.mes)!;
      expect([p.p5, p.p50, p.p95]).toEqual([a.p5, a.p50, a.p95]);
    }
  });

  it("HOJA-SEC M3 · el tipo es estrecho: cada punto trae solo mes, p5, p50 y p95 (ni p25, ni p75, ni lo aportado, que nadie lee)", () => {
    for (const p of v.puntos) expect(Object.keys(p).sort()).toEqual(["mes", "p5", "p50", "p95"]);
  });

  it("HOJA-SEC M3 · el abanico de la hoja no trae curvas de p25, p75 ni lo aportado (vacías), y el «Mes 1» sí va a la gráfica", () => {
    const a = armarAbanico(v.historia, v);
    for (const curva of [a.p25, a.p75, a.aportado]) expect(curva.every((x) => x === null)).toBe(true);
    expect(a.mes.filter((m) => m !== null)).toEqual([0, 1, 3, 6, 12]);
    expect(a.p50.at(-1)).toBe(v.puntos.at(-1)!.p50);
    expect(a.p50[a.indiceHoy + 1]).toBe(v.puntos[1]!.p50);
  });

  it("`hoy` es la fecha de la hoja", () => {
    expect(v.hoy).toBe("2027-06-15");
  });

  it("HOJA-SEC M5 · `fechaReferencia` es el día del precio actual: por omisión, el de hoy; si se le da otro, ese", () => {
    expect(v.fechaReferencia).toBe("2027-06-15");
    expect(ok(armarProyeccionHoja(datos, D(REFERENCIA), new Date("2027-06-12T00:00:00Z"))).fechaReferencia).toBe("2027-06-12");
  });

  it("HOJA-SEC M5 · la fecha del precio no cambia ninguna cifra", () => {
    expect(ok(armarProyeccionHoja(datos, D(REFERENCIA), new Date("2027-06-12T00:00:00Z"))).horizontes).toEqual(v.horizontes);
  });
});

describe("armarProyeccionHoja · la historia que se pinta antes de «Hoy»", () => {
  const v = ok(armarProyeccionHoja(datos, D(REFERENCIA)));

  it("un punto por mes (el último cierre de cada mes), hasta hoy, de los últimos 12 meses, en orden", () => {
    const dias = v.historia.map((p) => p.dia);
    expect(dias).toEqual([...dias].sort());
    expect(new Set(dias.map((d) => d.slice(0, 7))).size).toBe(dias.length - 1);
    expect(dias.every((d) => d >= "2026-06-15" && d <= "2027-06-15")).toBe(true);
    const ultimoMayo = cierres.filter((c) => c.dia.toISOString().startsWith("2027-05")).at(-1)!;
    expect(v.historia.find((p) => p.dia === ultimoMayo.dia.toISOString().slice(0, 10))!.valor).toBe(ultimoMayo.precio);
  });

  it("termina en hoy con el precio actual, para que la línea real empalme con el abanico", () => {
    expect(v.historia.at(-1)).toEqual({ dia: "2027-06-15", valor: REFERENCIA });
  });
});

describe("armarProyeccionHoja · sin cifras", () => {
  it("sin precio actual: datos insuficientes SIN_CIERRES, sin sortear nada", () => {
    expect(armarProyeccionHoja(datos, null)).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_CIERRES" });
  });

  it("una referencia no positiva no se proyecta", () => {
    expect(armarProyeccionHoja(datos, D(0))).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_CIERRES" });
    expect(armarProyeccionHoja(datos, D(-3))).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_CIERRES" });
  });

  it("con historia corta, el motivo es HISTORIA_CORTA y no hay ninguna cifra", () => {
    const corta = especieViva({ entradas: entradas([accion("id-fict-a", 60, cierres.slice(0, 40))], { noHabiles: festivos }) });
    expect(armarProyeccionHoja(corta, D(100))).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "HISTORIA_CORTA" });
  });

  it("sin cierres de Yahoo: SIN_CIERRES", () => {
    const sin = especieViva({ entradas: entradas([accion("id-fict-a", 60, [])], { noHabiles: festivos }) });
    expect(armarProyeccionHoja(sin, D(100))).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_CIERRES" });
  });

  it("la acción no está en la historia: SIN_CIERRES", () => {
    const otra = especieViva({ entradas: entradas([accion("otra", 60, cierres)], { noHabiles: festivos }) });
    expect(armarProyeccionHoja(otra, D(100))).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_CIERRES" });
  });

  it("un fallo del motor es un error con su código, sin el mensaje del sistema", () => {
    const aviso = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const rota = especieViva({ entradas: { ...historia, posiciones: [{ ...accionA, cierres: null as never }] } });
    expect(armarProyeccionHoja(rota, D(REFERENCIA))).toEqual({ tipo: "ERROR", codigo: "CALCULO_FALLIDO" });
    expect(aviso.mock.calls.flat().join(" ")).not.toContain("null");
    aviso.mockRestore();
  });
});

describe("escenariosHoja · la parte común con el renglón", () => {
  it("da el estado OK de escenariosEspecie con sus abanicos a 3, 6 y 12 meses", () => {
    const c = ok(escenariosHoja(datos, D(REFERENCIA)));
    expect(c.referencia).toBe(REFERENCIA);
    expect([...c.escenarios.abanicos.keys()]).toEqual(expect.arrayContaining([3, 6, 12]));
    expect(c.escenarios.abanicos.get(12)).toEqual(esperado().abanicos.get(12));
  });

  it("los mismos motivos sin cifras que la proyección", () => {
    expect(escenariosHoja(datos, null)).toEqual({ tipo: "DATOS_INSUFICIENTES", motivo: "SIN_CIERRES" });
  });
});
