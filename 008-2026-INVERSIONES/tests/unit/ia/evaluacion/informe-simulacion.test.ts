/**
 * El informe de SIMULACION (frente D2 y D3), con corridas inventadas (sin red): las métricas aparte de las de los tres tipos de
 * hoy, la fuente «lista» (el paso 1) para los pares, el aviso de que con 14 casos el 90 % es débil y de que los pares no son del
 * todo ciegos, y la clave aparte.
 */
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { abrirCorridas, ARCHIVOS, escribirPlantilla, ErrorArchivos } from "@/ia/evaluacion/archivos";
import { casosSimulacion, hashDeCasos } from "@/ia/evaluacion/casos";
import { escribirInforme } from "@/ia/evaluacion/informe";
import { abrirCarpeta, type Carpeta } from "@/ia/evaluacion/salida";
import type { CasoEvaluacion, RegistroCorrida } from "@/ia/evaluacion/tipos";

const MODELO = "ficticio-a:7b";
const casos = casosSimulacion();
const carpeta = (): Carpeta => abrirCarpeta(path.join(mkdtempSync(path.join(tmpdir(), "d-informe-")), "r"), { raicesProhibidas: [] });
const salida = (c: CasoEvaluacion): string =>
  JSON.stringify({ frases: c.paquete.hechos.filter((h) => h.importancia === "ALTA").map((h) => ({ segmentos: [{ texto: "El punto queda en" }, { ref: h.id }, { texto: "." }] })), revisar: [] });

function registro(c: CasoEvaluacion, pasada: 1 | 2, orden: number, extra: Partial<RegistroCorrida> = {}): RegistroCorrida {
  return {
    caso: c.id, tipo: "SIMULACION", modelo: MODELO, pasada, orden, inicio: "2027-03-17T19:00:00.000Z", estado: "PUBLICADO", motivos: [], detalle: null, hallazgos: [],
    latenciaMs: 21_000 + orden, duracionMs: 21_100 + orden, agotado: false, tokensEntrada: 1200, tokensSalida: 200, caracteresPedido: 4000, modeloDigest: "d".repeat(64),
    salidaCruda: salida(c), salidaHash: "a".repeat(64), texto: `Texto redactado por la IA del caso ${c.id}.`, citados: 2, hechos: 5, hechosHash: c.paquete.hash,
    promptVersion: "resumen-simulacion-v1", promptHash: "c".repeat(64), validadorVersion: "validador-v4", ...extra,
  };
}

function correrFicticio(c: Carpeta, extra: (x: CasoEvaluacion) => Partial<RegistroCorrida> = () => ({})): void {
  const corridas = abrirCorridas(c, { modelo: MODELO, origen: "INVENTADOS", casosHash: hashDeCasos(casos), pasadas: 2, limiteMs: 60_000 });
  let orden = 0;
  for (const pasada of [1, 2] as const) for (const x of casos) corridas.anotar(registro(x, pasada, ++orden, extra(x)));
  corridas.terminar({ estado: "COMPLETA", corridas: orden, motivo: null, detalle: null }, { tags: orden + 1, generar: orden, rechazados: 0 });
}

const leerJson = (c: Carpeta, nombre: string): any => JSON.parse(readFileSync(path.join(c.ruta, nombre === ARCHIVOS.clave ? ARCHIVOS.subcarpetaClave : "", nombre), "utf8"));

describe("escribirInforme con casos de SIMULACION", () => {
  it("la IA frente a la lista: 10 pares con la clave aparte, sin nombrar las fuentes, con las métricas de SIMULACION", () => {
    const c = carpeta();
    escribirPlantilla(c, casos, "INVENTADOS");
    correrFicticio(c);
    const r = escribirInforme(c, { fuentes: [MODELO, "lista"], pares: 10, semilla: 4613 });
    expect(r).toMatchObject({ modelos: 1, pares: 10, sinPar: 0, aptos: [], aptosSimulacion: [MODELO] });
    const md = readFileSync(path.join(c.ruta, ARCHIVOS.pares), "utf8");
    expect(md).toContain("## Par 10");
    expect(md).toContain("¿Cuál le dice mejor dónde mirar? (A, B o igual): ___");
    expect(md).not.toContain(MODELO);
    expect(md).not.toMatch(/\blista\b/);
    const clave = leerJson(c, ARCHIVOS.clave);
    expect(clave.pares).toHaveLength(10);
    for (const p of clave.pares) expect(new Set([p.a, p.b])).toEqual(new Set([MODELO, "lista"]));
  });

  it("el texto de la lista de cada par es el de la plantilla (itemsParaRevisar del caso)", () => {
    const c = carpeta();
    escribirPlantilla(c, casos, "INVENTADOS");
    correrFicticio(c);
    escribirInforme(c, { fuentes: [MODELO, "lista"], pares: 10, semilla: 4613 });
    const md = readFileSync(path.join(c.ruta, ARCHIVOS.pares), "utf8");
    const clave = leerJson(c, ARCHIVOS.clave);
    for (const p of clave.pares as { caso: string }[]) {
      const lista = casos.find((x) => x.id === p.caso)!.lista!;
      for (const linea of lista.split("\n")) expect(md).toContain(`> ${linea}`);
    }
  });

  it("las métricas: metricas.json lleva «simulacion» con el criterio; los tres tipos de hoy no aparecen", () => {
    const c = carpeta();
    escribirPlantilla(c, casos, "INVENTADOS");
    correrFicticio(c);
    escribirInforme(c, { fuentes: [MODELO, "lista"], pares: 10, semilla: 4613 });
    const json = leerJson(c, ARCHIVOS.metricasJson);
    expect(json.modelos).toEqual([]);
    expect(json.simulacion).toHaveLength(1);
    expect(json.simulacion[0]).toMatchObject({ modelo: MODELO, corridas: 26, publicadas: 26, debil: true, criterio: { apto: true, claridad: "PENDIENTE" } });
  });

  it("metricas.md dice que con 14 casos el 90 % es estadísticamente débil y que los pares no son del todo ciegos", () => {
    const c = carpeta();
    escribirPlantilla(c, casos, "INVENTADOS");
    correrFicticio(c);
    escribirInforme(c, { fuentes: [MODELO, "lista"], pares: 10, semilla: 4613 });
    const md = readFileSync(path.join(c.ruta, ARCHIVOS.metricasMd), "utf8");
    expect(md).toContain("14 casos");
    expect(md).toContain("estadísticamente débil");
    expect(md).toContain("no son del todo ciegos");
    expect(md).toContain("6 de 10");
    expect(md).toContain("p95");
    expect(md).toContain("60 s");
    expect(md).toContain("ALTA");
    expect(md).toContain("LA META de publicación (un dato por caso, su pasada 1): 13 de 13");
    expect(md).toContain("corridas RECHAZADAS");
  });

  it("un modelo que no cumple sale no apto: una recomendación en lo publicado", () => {
    const c = carpeta();
    escribirPlantilla(c, casos, "INVENTADOS");
    correrFicticio(c, (x) => (x.id === "SIM-01" ? { texto: "Conviene vender la especie." } : {}));
    expect(escribirInforme(c, { fuentes: [MODELO, "lista"], pares: 10, semilla: 4613 }).aptosSimulacion).toEqual([]);
  });

  it("un caso sin texto de la IA queda sin par", () => {
    const c = carpeta();
    escribirPlantilla(c, casos, "INVENTADOS");
    correrFicticio(c, (x) => (x.id === "SIM-02" ? { estado: "RECHAZADO", motivos: ["FORMATO"], texto: null } : {}));
    expect(escribirInforme(c, { fuentes: [MODELO, "lista"], pares: "TODOS", semilla: 4613 })).toMatchObject({ pares: 12, sinPar: 1 });
  });

  it("corridas de un paquete distinto al de los casos del código: CASOS_DISTINTOS", () => {
    const c = carpeta();
    escribirPlantilla(c, casos, "INVENTADOS");
    correrFicticio(c, (x) => (x.id === "SIM-03" ? { hechosHash: "f".repeat(64) } : {}));
    expect(() => escribirInforme(c, { fuentes: [MODELO, "lista"], pares: 10, semilla: 4613 })).toThrow(ErrorArchivos);
  });

  it("«lista» sin casos de SIMULACION en la plantilla (no hay lista): FUENTE_SIN_LISTA", () => {
    const c = carpeta();
    escribirPlantilla(c, casos.map((x) => ({ id: x.id, tipo: x.tipo, paquete: x.paquete })), "INVENTADOS");
    correrFicticio(c);
    let codigo = "";
    try {
      escribirInforme(c, { fuentes: [MODELO, "lista"], pares: 10, semilla: 4613 });
    } catch (e) {
      codigo = e instanceof ErrorArchivos ? e.codigo : "OTRO";
    }
    expect(codigo).toBe("SIN_LISTA");
  });
});
