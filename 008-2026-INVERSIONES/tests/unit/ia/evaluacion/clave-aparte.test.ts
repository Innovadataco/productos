/**
 * La clave de los pares va APARTE (revisión de seguridad del frente D): en una subcarpeta 0700 (`clave/`), para que a Jelk se le
 * entregue SOLO `pares-a-ciegas.md` y no la carpeta de resultados entera (con la clave dentro, el par deja de ser a ciegas).
 */
import { mkdtempSync, readdirSync, statSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { abrirCorridas, ARCHIVOS, escribirPlantilla } from "@/ia/evaluacion/archivos";
import { casosSimulacion, hashDeCasos } from "@/ia/evaluacion/casos";
import { escribirInforme } from "@/ia/evaluacion/informe";
import { abrirCarpeta, ErrorSalida } from "@/ia/evaluacion/salida";

const MODELO = "ficticio-a:7b";
const casos = casosSimulacion();
const nueva = () => abrirCarpeta(path.join(mkdtempSync(path.join(tmpdir(), "d-clave-")), "r"), { raicesProhibidas: [] });

describe("subcarpeta", () => {
  it("crea la subcarpeta 0700 y se puede escribir adentro; no se pisa un archivo", () => {
    const c = nueva();
    const sub = c.subcarpeta("clave");
    expect(statSync(sub.ruta).mode & 0o777).toBe(0o700);
    sub.escribirArchivo("x.json", "{}\n");
    expect(statSync(path.join(sub.ruta, "x.json")).mode & 0o777).toBe(0o600);
    expect(() => sub.escribirArchivo("x.json", "{}\n")).toThrow(ErrorSalida);
    expect(c.subcarpeta("clave").existe("x.json")).toBe(true);
  });

  it("un nombre inválido o con barras se rechaza", () => {
    const c = nueva();
    for (const nombre of ["../fuera", "a/b", "", "A"]) expect(() => c.subcarpeta(nombre), nombre).toThrow(ErrorSalida);
  });
});

describe("el informe pone la clave en clave/", () => {
  it("la raíz no trae la clave; clave/ (0700) trae clave-pares.json (0600) con la semilla", () => {
    const c = nueva();
    escribirPlantilla(c, casos, "INVENTADOS");
    const corridas = abrirCorridas(c, { modelo: MODELO, origen: "INVENTADOS", casosHash: hashDeCasos(casos), pasadas: 1, limiteMs: 60_000 });
    casos.forEach((x, i) => corridas.anotar({
      caso: x.id, tipo: "SIMULACION", modelo: MODELO, pasada: 1, orden: i + 1, inicio: "2027-03-17T19:00:00.000Z", estado: "PUBLICADO", motivos: [], detalle: null, hallazgos: [],
      latenciaMs: 20_000, duracionMs: 20_100, agotado: false, tokensEntrada: 1200, tokensSalida: 200, caracteresPedido: 4000, modeloDigest: "d".repeat(64),
      salidaCruda: "{}", salidaHash: "a".repeat(64), texto: `Texto de la IA del caso ${x.id}.`, citados: 2, hechos: 5, hechosHash: x.paquete.hash,
      promptVersion: "resumen-simulacion-v1", promptHash: "c".repeat(64), validadorVersion: "validador-v4",
    }));
    corridas.terminar({ estado: "COMPLETA", corridas: casos.length, motivo: null, detalle: null }, { tags: 1, generar: casos.length, rechazados: 0 });
    escribirInforme(c, { fuentes: [MODELO, "lista"], pares: 10, semilla: 4613 });
    expect(readdirSync(c.ruta)).not.toContain("clave-pares.json");
    expect(readdirSync(c.ruta)).toContain("clave");
    expect(statSync(path.join(c.ruta, "clave")).mode & 0o777).toBe(0o700);
    expect(ARCHIVOS.subcarpetaClave).toBe("clave");
    const archivo = path.join(c.ruta, "clave", ARCHIVOS.clave);
    expect(statSync(archivo).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(archivo, "utf8"))).toMatchObject({ semilla: 4613 });
    expect(readFileSync(path.join(c.ruta, ARCHIVOS.pares), "utf8")).not.toContain("clave");
  });
});
