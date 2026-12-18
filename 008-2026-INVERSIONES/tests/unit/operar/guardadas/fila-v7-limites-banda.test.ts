// E3b (a) · A4 · regla de coherencia de la fila v7: unas puntas SIN_DATO «LIMITES_DE_BANDA» solo existen si la banda se revisó, o sea, si `entradas.banda.precioTrii` NO es nulo (sin precio de trii marcado la banda no se revisa y ese motivo es imposible).
// Se exige en la lectura (`leerFilaGuardada`) y en el escritor (`armarFilaDueno`), con el mismo código FORMA y campo «entradas.banda» de la regla vecina (REVISADA <=> precioTrii). Rojo primero; cada caso negativo lleva su control positivo. Datos inventados.
import { describe, expect, it } from "vitest";
import { copiarEntradasDueno, copiarPrecioDueno, copiarResultadoDueno, copiarSenalesDueno, copiarVersionesDueno, copiarVistaDueno } from "@/operar/guardadas/dto-dueno";
import { armarFilaDueno, ErrorFilaSimulacion } from "@/operar/guardadas/fila";
import { leerFilaGuardada } from "@/operar/guardadas/senales-guardadas";
import { versionesDeDueno } from "@/operar/guardadas/versiones";
import { filaDelLector } from "../senales/apoyo/lector-umbrales.ficticio";
import { entradasFicticias, precioFicticio } from "./apoyo/fila.ficticio";
import { UMBRALES_FICTICIOS } from "./apoyo/fila-v6.ficticio";
import { BANDA_CON_PRECIO, BANDA_SIN_PRECIO, filaV7, LISTA_V7_FICTICIA } from "./apoyo/fila-v7.ficticio";

function falloDeLectura(fila: unknown): string {
  try {
    leerFilaGuardada(fila);
    return "NO_LANZA";
  } catch (e) {
    return e instanceof ErrorFilaSimulacion ? `${e.code}:${e.campo}` : `OTRO:${String(e)}`;
  }
}
const LIMITES = LISTA_V7_FICTICIA.map((l) => (l.clave === "puntas" ? { clave: "puntas", estado: "SIN_DATO", valor: null, umbral: l.umbral, motivoSinDato: "LIMITES_DE_BANDA" } : l));
const FILA_MARCADA = await filaDelLector({ ...UMBRALES_FICTICIOS, puntasBandaPct: 1, puntasBandaToleranciaPct: 0.5 });
const BASE_VERSIONES = { instanteCalculo: new Date("2027-03-02T15:26:40.000Z"), hoy: new Date("2027-03-02T00:00:00Z"), cierre: null, tarifas: {}, semilla: 1, trayectorias: 2 };

describe("fila v7 · LIMITES_DE_BANDA exige el precio de trii marcado (lectura)", () => {
  it("CONTROL POSITIVO · LIMITES_DE_BANDA con precio de trii marcado en las entradas se lee", () => {
    expect(falloDeLectura(filaV7({ lista: LIMITES, banda: BANDA_CON_PRECIO }))).toBe("NO_LANZA");
  });
  it("LIMITES_DE_BANDA con `entradas.banda.precioTrii` nulo se rechaza: FORMA en `entradas.banda`", () => {
    expect(falloDeLectura(filaV7({ lista: LIMITES, banda: BANDA_SIN_PRECIO }))).toBe("FORMA:entradas.banda");
  });
  it("sin la marca en `recibidas` y sin precio de trii, también (el caso real de una orden sin el precio escrito por el dueño)", () => {
    expect(falloDeLectura(filaV7({ lista: LIMITES, banda: BANDA_SIN_PRECIO, recibidas: {} }))).toBe("FORMA:entradas.banda");
  });
  it("otros SIN_DATO de las puntas (no escritas, libro cruzado) NO exigen el precio de trii: se leen con la banda sin precio", () => {
    for (const motivo of ["PUNTAS_NO_ESCRITAS", "COMPRA_MAYOR_QUE_VENTA", "FALTA_UNA"]) {
      const lista = LISTA_V7_FICTICIA.map((l) => (l.clave === "puntas" ? { clave: "puntas", estado: "SIN_DATO", valor: null, umbral: l.umbral, motivoSinDato: motivo } : l));
      expect(falloDeLectura(filaV7({ lista, banda: BANDA_SIN_PRECIO })), motivo).toBe("NO_LANZA");
    }
  });
  it("una fila sin fila de umbrales (puntas SIN_UMBRALES, banda sin precio y sin porcentajes) sigue leyéndose: la regla es solo de LIMITES_DE_BANDA", () => {
    const sinFila = LISTA_V7_FICTICIA.map((l) => (l.umbral === null ? l : { clave: l.clave, estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" }));
    expect(falloDeLectura(filaV7({ lista: sinFila, umbrales: null, banda: { precioTrii: null, bandaPct: null, toleranciaPct: null } }))).toBe("NO_LANZA");
  });
});

describe("fila v7 · LIMITES_DE_BANDA exige el precio de trii marcado (escritor)", () => {
  const partes = (precioActual: string | null, marca: boolean) => {
    const entradas = copiarEntradasDueno({ ...entradasFicticias(null), precioActual, recibidas: { ...entradasFicticias(null).recibidas, ...(marca ? { precioActualEscritoPorDueno: "SI" } : {}) } }, FILA_MARCADA);
    return {
      entradas,
      precio: copiarPrecioDueno(precioFicticio()),
      versiones: copiarVersionesDueno({ ...versionesDeDueno(BASE_VERSIONES, null) }, FILA_MARCADA),
      resultado: copiarResultadoDueno({
        tecnica: copiarVistaDueno({ tipo: "DUENO", especies: [{ nemotecnico: "FICTICIA-A", cantidadAntes: "1", cantidadDespues: "2" }], valorOrden: "$ 1", comision: { fuente: "TARIFA", valor: null, texto: "t" }, notas: [], decision: { sinCifras: "PASA_DEL_TOPE" }, condiciones: "c" } as never),
        decisionEnviada: true,
        decisionNoEnviada: null,
        degradadas: [],
        senales: copiarSenalesDueno({ lista: LIMITES.map((l) => ({ ...l, color: "NEUTRO" })), historia: { usados: 3, noVerificados: 1 } } as never),
      }),
    };
  };
  it("CONTROL POSITIVO · con precio de trii marcado (clave «SI» y precio actual), armar la fila con LIMITES_DE_BANDA es válido", () => {
    expect(() => armarFilaDueno(partes("2199", true))).not.toThrow();
  });
  it("sin la marca (o sin precio actual), armar la fila con LIMITES_DE_BANDA lanza FORMA en `entradas.banda`", () => {
    for (const [precio, marca] of [["2199", false], [null, true], [null, false]] as const) {
      const intento = () => armarFilaDueno(partes(precio, marca));
      expect(intento, `${precio} ${marca}`).toThrow(ErrorFilaSimulacion);
      try {
        intento();
      } catch (e) {
        expect((e as ErrorFilaSimulacion).campo).toBe("entradas.banda");
      }
    }
  });
});
