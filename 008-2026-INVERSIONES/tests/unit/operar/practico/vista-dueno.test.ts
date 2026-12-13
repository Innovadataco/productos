// X2 · la rama del DUEÑO de `aVistaPractica(e, true)` y de `aRespuestaSimulacion(..., dueno)`, con una entrada que SÍ trae reglas, `planDesde` y cambios REGLA_* en dónde mirar:
// con `dueno = true` no sale nada del plan; con la misma entrada y `dueno = false` todo eso SÍ sale (el control positivo). Datos inventados (FICTICIA-*), 2027.
import { describe, expect, it } from "vitest";
import { MAX_ITEMS_MIRAR, VACIO_SOLO_REGLAS } from "@/app/operar/practico/donde-mirar";
import { aVistaPractica } from "@/app/operar/practico/vista";
import { aVistaDueno } from "@/app/operar/serializar-dueno";
import { aVistaDecision } from "@/app/operar/decision/vista";
import { compra } from "../decision/apoyo/calculos.ficticio";
import { aRespuestaSimulacion } from "@/app/operar/serializar-simulacion";
import { clavesDelPlanEn } from "@/operar/guardadas/claves-del-plan";
import { simularOperacion } from "@/operar/simulador/simular";
import { A, CONTEXTO, D, ESTADO, exito, idDe, operacion, regla } from "../simulador/apoyo/estado.ficticio";
import { tarifaSimple } from "../tarifa/apoyo/tarifa.ficticio";
import { cambioFicticio, dia, entradaCompleta } from "./apoyo/entrada-vista";

const REGLAS_FICTICIAS = [regla({ id: "p", instrumentoId: idDe(A), condicion: "NINGUNA", nivel: null, accion: "NO_VENDER" })];
const OP = operacion(A, "VENDER", 100n, "4613.27");
const CTX = { ...CONTEXTO, tarifas: { VENTA: tarifaSimple("VENTA", { version: 3, porcentaje: D("0.05") }) } };
const simulacion = () => simularOperacion({ ...ESTADO, reglas: REGLAS_FICTICIAS }, OP, CTX);

/** Con los tres cambios de reglas y uno propio: la entrada de la que sale todo lo del plan. */
const MEZCLA = [cambioFicticio("REGLA_TOCADA", "APARECE", 0, 1, "ALTA"), cambioFicticio("REGLA_EN_EL_NIVEL", "SUBE", 0, 1, "MEDIA"), cambioFicticio("REGLA_DISTANCIA", "SUBE", 0, 1, "MEDIA"), cambioFicticio("PESO_ESPECIE", "BAJA", 1, 0, "ALTA")];
const SOLO_REGLAS = [cambioFicticio("REGLA_TOCADA", "APARECE", 0, 1, "ALTA"), cambioFicticio("REGLA_EN_EL_NIVEL", "SUBE", 0, 1, "MEDIA")];
const entrada = (cambios: typeof MEZCLA, extra = {}) => {
  const base = entradaCompleta({ simulacion: exito(simulacion()), planDesde: dia("2027-01-02"), ...extra });
  return { ...base, analisis: { ...base.analisis!, cambios } };
};
const cuentan = (v: { dondeMirar: { items: readonly { frase: string }[] } }) => v.dondeMirar.items.map((i) => i.frase);

describe("la entrada de las pruebas SÍ trae lo del plan (si no, las ausencias del dueño serían vacuas)", () => {
  it("reglas afectadas, planDesde y cambios REGLA_*", () => {
    const e = entrada(MEZCLA);
    expect(e.simulacion.reglasAfectadas.length).toBeGreaterThan(0);
    expect(e.planDesde).not.toBeNull();
    expect(e.analisis.cambios.filter((c) => c.clave.startsWith("REGLA_"))).toHaveLength(3);
  });
});

describe("aVistaPractica · la FAMILIA (dueno = false) recibe lo del plan: el control positivo", () => {
  const v = aVistaPractica(entrada(MEZCLA), false);
  it("trae «Su plan dice», la línea del plan vigente y los cambios de reglas en dónde mirar", () => {
    expect(v.suPlan).toBeDefined();
    expect(v.datos.fuentes.lineas.some((l) => /^Plan vigente desde /.test(l))).toBe(true);
    expect(v.dondeMirar.items.length).toBeGreaterThan(0);
    expect(v.dondeMirar.mas).toMatch(/^y \d+ más en Ver detalle$/);
  });
  it("sin planDesde dice «Sin plan vigente»", () => {
    expect(aVistaPractica(entrada(MEZCLA, { planDesde: null }), false).datos.fuentes.lineas.some((l) => /^Sin plan vigente/.test(l))).toBe(true);
  });
  it("con solo cambios de reglas: ningún ítem, el vacío de «solo reglas» y su cuenta", () => {
    const s = aVistaPractica(entrada(SOLO_REGLAS), false);
    expect(s.dondeMirar.items).toEqual([]);
    expect(s.dondeMirar.vacio).toBe(VACIO_SOLO_REGLAS);
    expect(s.dondeMirar.mas).toBe("y 2 más en Ver detalle");
  });
  it("el detector de la F1 lo encuentra", () => {
    expect(clavesDelPlanEn({ practica: v })).toEqual(expect.arrayContaining(["practica.suPlan", "practica.datos.fuentes.lineas[Plan vigente desde]"]));
    expect(clavesDelPlanEn({ practica: aVistaPractica(entrada(SOLO_REGLAS), false) })).toEqual(expect.arrayContaining(["practica.dondeMirar.vacio[solo reglas]", "practica.dondeMirar.mas[reglas]"]));
  });
});

describe("aVistaPractica · el DUEÑO (dueno = true) no recibe nada del plan", () => {
  it("sin `suPlan` (ni la clave)", () => {
    const v = aVistaPractica(entrada(MEZCLA), true);
    expect(v).not.toHaveProperty("suPlan");
    expect(Object.keys(v)).not.toContain("suPlan");
  });
  it("sin «Plan vigente desde …» ni «Sin plan vigente», con planDesde o sin él", () => {
    for (const planDesde of [dia("2027-01-02"), null]) {
      const v = aVistaPractica(entrada(MEZCLA, { planDesde }), true);
      expect(v.datos.fuentes.lineas.filter((l) => /plan vigente/i.test(l))).toEqual([]);
    }
  });
  it("el filtro de CAMBIOS_DE_REGLAS: dónde mirar solo trae lo propio, sin ítem de regla ni su «y N más»", () => {
    const v = aVistaPractica(entrada(MEZCLA), true);
    expect(v.dondeMirar.items).toHaveLength(1);
    expect(cuentan(v).join(" ")).not.toMatch(/regla/i);
    expect(v.dondeMirar.mas).toBeNull();
    // la familia, con la misma entrada, sí ve ítems de regla y su cuenta
    const f = aVistaPractica(entrada(MEZCLA), false);
    expect(f.dondeMirar.items.length).toBeGreaterThan(v.dondeMirar.items.length);
    expect(f.dondeMirar.mas).not.toBeNull();
  });
  it("con solo cambios de reglas: sin ítems, sin «y N más» y con el vacío común, nunca el de «solo reglas»", () => {
    const v = aVistaPractica(entrada(SOLO_REGLAS), true);
    expect(v.dondeMirar.items).toEqual([]);
    expect(v.dondeMirar.mas).toBeNull();
    expect(v.dondeMirar.vacio).not.toBeNull();
    expect(v.dondeMirar.vacio).not.toBe(VACIO_SOLO_REGLAS);
    expect(v.dondeMirar.items.length).toBeLessThanOrEqual(MAX_ITEMS_MIRAR);
  });
  it("el detector de la F1 da [] sobre toda la vista del dueño, en las dos entradas", () => {
    expect(clavesDelPlanEn({ practica: aVistaPractica(entrada(MEZCLA), true) })).toEqual([]);
    expect(clavesDelPlanEn({ practica: aVistaPractica(entrada(SOLO_REGLAS), true) })).toEqual([]);
  });
});

describe("aRespuestaSimulacion · `reglas` en la técnica solo para la familia", () => {
  it("la familia las recibe (control positivo) y la vista del dueño (aVistaDueno) no trae ni la clave", () => {
    const r = aRespuestaSimulacion(simulacion(), idDe(A), ESTADO.posiciones, null, null, null, null);
    if (!r.ok) throw new Error("se esperaba ok");
    const familia = r.vista as unknown as { reglas?: readonly unknown[] };
    const sim = simulacion();
    if (!sim.ok) throw new Error("se esperaba ok");
    // El lado del dueño se arma con `aVistaDueno` real (senales null), no con el literal.
    const dueno = aVistaDueno({ simulacion: sim.simulacion, instrumentoId: idDe(A), precioEscrito: null, verificado: null, decision: aVistaDecision(compra(), null), avisoPunta: undefined, condiciones: "c", senales: null }) as unknown as Record<string, unknown>;
    expect(familia.reglas?.length).toBeGreaterThan(0);
    expect(Object.keys(dueno)).not.toContain("reglas");
    expect(clavesDelPlanEn({ tecnica: familia })).toContain("tecnica.reglas");
    expect(clavesDelPlanEn({ tecnica: dueno })).toEqual([]);
  });
});
