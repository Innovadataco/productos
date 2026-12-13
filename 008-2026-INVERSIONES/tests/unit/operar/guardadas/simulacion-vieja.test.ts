// D-039 fase 1 (letras A y E) · la fila VIEJA (veredicto-v2) sigue siendo una fila válida: pasa los validadores de `src`, su huella es la que recalcularía el sistema, trae las claves
// del plan (control positivo) y la fila NUEVA (veredicto-v6) no trae ninguna. La versión del veredicto cambia sin migración y sin cambiar el formato ni la huella de lo ya guardado.
// Datos inventados (.ficticio.).
import { describe, expect, it } from "vitest";
import { VERSION_VEREDICTO } from "@/operar/decision/parametros";
import { armarFila, FORMATO_SIMULACION } from "@/operar/guardadas/fila";
import { CLAVES_DEL_PLAN, clavesDelPlanEn } from "@/operar/guardadas/claves-del-plan";
import { huellaSimulacion } from "@/operar/guardadas/huella";
import type { EntradasGuardadas, PrecioUsado, ResultadoGuardado, VersionesGuardadas } from "@/operar/guardadas/tipos";
import { resultadoFicticio } from "./apoyo/fila.ficticio";
import { FORMATO_VIEJO, HUELLA_VIEJA, VERSION_VEREDICTO_VIEJA, simulacionViejaFicticia } from "../../../e2e/apoyo/simulacion-vieja.ficticio";

const vieja = simulacionViejaFicticia("u-ficticio");
const partes = () => ({
  entradas: JSON.parse(JSON.stringify(vieja.entradas)) as EntradasGuardadas,
  precio: JSON.parse(JSON.stringify(vieja.precio)) as PrecioUsado,
  versiones: JSON.parse(JSON.stringify(vieja.versiones)) as VersionesGuardadas,
  resultado: JSON.parse(JSON.stringify(vieja.resultado)) as ResultadoGuardado,
});

describe("la fila vieja (veredicto-v2) del fixture e2e", () => {
  it("pasa los validadores de la fila: armarFila la acepta tal cual, sin migración", () => {
    const fila = armarFila(partes());
    expect(fila.formato).toBe(FORMATO_SIMULACION);
    expect(fila.versiones.veredicto).toBe("veredicto-v2");
    expect(fila.lado).toBe(vieja.lado);
    expect(fila.cantidad).toBe(vieja.cantidad);
  });
  it("su huella es la que recalcula el sistema desde sus partes (formato, entradas, precio y versiones), y el formato no cambió", () => {
    const p = partes();
    expect(FORMATO_VIEJO).toBe(FORMATO_SIMULACION);
    expect(vieja.formato).toBe(FORMATO_SIMULACION);
    expect(huellaSimulacion({ formato: FORMATO_SIMULACION, entradas: p.entradas, precio: p.precio, versiones: p.versiones })).toBe(HUELLA_VIEJA);
    expect(armarFila(p).huella).toBe(HUELLA_VIEJA);
    expect(vieja.huella).toBe(HUELLA_VIEJA);
  });
  it("la huella depende de la versión del veredicto: la fila vieja conserva la suya y la v3 recalculada es otra", () => {
    const p = partes();
    const comoV3 = armarFila({ ...p, versiones: { ...p.versiones, veredicto: "veredicto-v3" } });
    expect(comoV3.huella).not.toBe(HUELLA_VIEJA);
    expect(armarFila(p).huella).toBe(HUELLA_VIEJA);
  });
  it("las versiones: la vieja dice veredicto-v2 y el sistema de hoy escribe veredicto-v6", () => {
    expect(VERSION_VEREDICTO_VIEJA).toBe("veredicto-v2");
    expect(VERSION_VEREDICTO).toBe("veredicto-v6");
    expect(vieja.versiones.veredicto).not.toBe(VERSION_VEREDICTO);
  });
  it("CONTROL POSITIVO: la función encuentra en la v2 TODAS las claves exportadas, y la lista exportada tiene nombres estables", () => {
    expect([...CLAVES_DEL_PLAN]).toEqual([
      "versiones.plan",
      "tecnica.reglas",
      "tecnica.analisis.frases[Su plan]",
      "tecnica.decision.veredicto",
      "tecnica.decision.secciones[plan]",
      "practica.suPlan",
      "practica.datos.fuentes.lineas[Plan vigente desde]",
      "practica.dondeMirar.items[regla]",
      "practica.dondeMirar.mas[reglas]",
      "practica.dondeMirar.vacio[solo reglas]",
    ]);
    // la v2 completa trae todas menos «vacío solo de reglas» (no puede haber ítems y vacío a la vez): ese lo cubre la prueba por clave de abajo.
    const completa = { resultado: vieja.resultado, versiones: vieja.versiones };
    expect([...clavesDelPlanEn(completa)].sort()).toEqual(CLAVES_DEL_PLAN.filter((c) => c !== "practica.dondeMirar.vacio[solo reglas]").sort());
    expect([...clavesDelPlanEn(vieja.resultado, vieja.versiones)].sort()).toEqual([...clavesDelPlanEn(completa)].sort());
  });
  it("sin las claves del plan (la forma nueva), el detector no marca nada: la fila de la fábrica de pruebas trae cero", () => {
    expect(clavesDelPlanEn(resultadoFicticio())).toEqual([]);
    expect(clavesDelPlanEn({ resultado: resultadoFicticio(), versiones: { plan: null } })).toEqual([]);
    expect(clavesDelPlanEn(null)).toEqual([]);
    expect(clavesDelPlanEn({ practica: null, tecnica: { reglas: undefined } })).toEqual(["tecnica.reglas"]);
  });
  // Una por una: cada cosa aislada se detecta con SU nombre y con nada más.
  const sola = (cambios: Record<string, unknown>, versiones: unknown = null) => clavesDelPlanEn({ practica: {}, tecnica: {}, ...cambios }, versiones);
  it("versiones.plan no nulo se detecta, con la fila entera o con las dos partes; en null no", () => {
    expect(sola({}, { plan: { id: "p", version: 1, vigenteDesde: "2027-01-01" } })).toEqual(["versiones.plan"]);
    expect(clavesDelPlanEn({ resultado: { practica: {}, tecnica: {} }, versiones: { plan: { id: "p" } } })).toEqual(["versiones.plan"]);
    expect(sola({}, { plan: null })).toEqual([]);
  });
  it("la línea del plan vigente se detecta sin ancla: con espacio delante, con prefijo, en minúsculas y como «Sin plan vigente»", () => {
    for (const linea of ["Plan vigente desde 1-feb-2027", "  Plan vigente desde 1-feb-2027", "Fuente: Plan vigente desde 1-feb-2027", "plan vigente desde el 1-feb-2027", "Sin plan vigente", "• sin plan vigente"]) {
      expect(sola({ practica: { datos: { fuentes: { lineas: ["Cierre del 1-mar-2027", linea] } } } }), linea).toEqual(["practica.datos.fuentes.lineas[Plan vigente desde]"]);
    }
    expect(sola({ practica: { datos: { fuentes: { lineas: ["Cierre del 1-mar-2027"] } } } })).toEqual([]);
  });
  it("«Dónde mirar»: un ítem que nombra una regla del plan, la cuenta «y N más» que solo es de reglas y el vacío de solo reglas", () => {
    const item = (frase: string) => ({ nivel: "baja", importancia: "Importancia baja", frase });
    expect(sola({ practica: { dondeMirar: { items: [item("El precio límite frente al nivel de la regla de «A» queda cerca")], mas: null, vacio: null } } })).toEqual(["practica.dondeMirar.items[regla]"]);
    expect(sola({ practica: { dondeMirar: { items: [item("«A» sería más del 25 % de sus acciones")], mas: null, vacio: null } } })).toEqual([]);
    // «y N más» con menos de 3 ítems a la vista: lo que no cupo solo puede ser de reglas.
    expect(sola({ practica: { dondeMirar: { items: [item("«A» sería más del 25 % de sus acciones")], mas: "y 2 más en Ver detalle", vacio: null } } })).toEqual(["practica.dondeMirar.mas[reglas]"]);
    const tres = [item("a"), item("b"), item("c")];
    expect(sola({ practica: { dondeMirar: { items: tres, mas: "y 2 más en Ver detalle", vacio: null } } })).toEqual([]);
    expect(sola({ practica: { dondeMirar: { items: [], mas: null, vacio: "Fuera de las reglas de su plan, ninguna medida cambia de nivel con esta operación" } } })).toEqual(["practica.dondeMirar.vacio[solo reglas]"]);
    expect(sola({ practica: { dondeMirar: { items: [], mas: null, vacio: "Con esta operación ninguna medida cambia de nivel" } } })).toEqual([]);
  });
  it("la frase «Su plan para esta especie…» del análisis, en cualquier posición o con cualquier prefijo", () => {
    for (const f of ["Su plan para esta especie: Su regla de A dice: x", "  su plan para esta especie: y"]) expect(sola({ tecnica: { analisis: { frases: ["Una frase.", f] } } }), f).toEqual(["tecnica.analisis.frases[Su plan]"]);
    expect(sola({ tecnica: { analisis: { frases: ["Una frase."] } } })).toEqual([]);
  });
  it("las cinco de siempre, una por una (reglas, suPlan, veredicto, sección del plan)", () => {
    expect(sola({ tecnica: { reglas: [] } })).toEqual(["tecnica.reglas"]);
    expect(sola({ practica: { suPlan: { titulo: "Su plan dice" } } })).toEqual(["practica.suPlan"]);
    expect(sola({ tecnica: { decision: { veredicto: {} } } })).toEqual(["tecnica.decision.veredicto"]);
    expect(sola({ tecnica: { decision: { secciones: [{ clave: "plan" }] } } })).toEqual(["tecnica.decision.secciones[plan]"]);
  });
  it("las constantes de texto que la función usa son las de donde-mirar (no se desvían)", async () => {
    const { MAX_ITEMS_MIRAR, VACIO_SOLO_REGLAS } = await import("@/app/operar/practico/donde-mirar");
    expect(sola({ practica: { dondeMirar: { items: [], mas: null, vacio: VACIO_SOLO_REGLAS } } })).toEqual(["practica.dondeMirar.vacio[solo reglas]"]);
    const items = Array.from({ length: MAX_ITEMS_MIRAR }, () => ({ nivel: "baja", importancia: "x", frase: "«A» sería más del 25 %" }));
    expect(sola({ practica: { dondeMirar: { items, mas: "y 1 más en Ver detalle", vacio: null } } })).toEqual([]);
    expect(sola({ practica: { dondeMirar: { items: items.slice(1), mas: "y 1 más en Ver detalle", vacio: null } } })).toEqual(["practica.dondeMirar.mas[reglas]"]);
  });
});
