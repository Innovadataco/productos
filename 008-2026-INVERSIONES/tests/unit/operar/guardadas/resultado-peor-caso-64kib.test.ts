// E2' · segunda ronda · #7 (database-reviewer, MEDIO) · el peor caso del `resultado` del dueño cabe en el CHECK de 64 KiB: la decisión no enviada en su tope de 32 KiB, la técnica grande,
// las señales de 4095 octetos y las 16 degradadas que admite la validación. Datos inventados. Si no cupiera, NO se tocan topes: es un hallazgo y se decide.
import { describe, expect, it } from "vitest";
import { copiarEntradasDueno, copiarPrecioDueno, copiarResultadoDueno, copiarSenalesDueno, copiarVistaDueno } from "@/operar/guardadas/dto-dueno";
import { armarFilaDueno, octetosJsonb, TOPE_DECISION_NO_ENVIADA, TOPES_JSONB } from "@/operar/guardadas/fila";
import { versionesDeDueno } from "@/operar/guardadas/versiones";
import { entradasFicticias, precioFicticio } from "./apoyo/fila.ficticio";

const TOPE_SENALES_PRUEBA = 4095;
const decisionDe = (relleno: number) => ({ cifras: [{ clave: "c", texto: "t" }], secciones: [{ clave: "s", titulo: "T", filas: [{ rotulo: "r", texto: "x".repeat(relleno) }] }], tick: { rotulo: "t", enBorde: false } });
/** La decisión más grande que el validador acepta: la que da exactamente el tope de octetos del jsonb. */
const decisionEnElTope = () => {
  let relleno = TOPE_DECISION_NO_ENVIADA - octetosJsonb(decisionDe(0));
  while (octetosJsonb(decisionDe(relleno)) > TOPE_DECISION_NO_ENVIADA) relleno -= 1;
  return decisionDe(relleno);
};
const lineaDe = (clave: string, valor: unknown) => ({ clave, estado: "INFORMATIVA", color: "NEUTRO", valor, umbral: null, motivoSinDato: null });
const origenSenales = (relleno: number) => ({
  lista: [
    { clave: "dividendo", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" },
    { clave: "comision", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" },
    lineaDe("no-perder", { precio: "x".repeat(relleno), distanciaPct: "0.3" }),
    lineaDe("ganancia-real", { aplica: false, nota: "NO_APLICA_EN_COMPRA" }),
    { clave: "historia", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" },
    { clave: "tendencia", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "HISTORIA_INSUFICIENTE" },
    { clave: "puntas", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" },
    { clave: "escenarios", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "OCUPADO" },
  ],
  historia: { usados: 999999, noVerificados: 999999 },
});
/** Las señales ajustadas a los octetos que se piden (los de `octetosJsonb` de la copia). */
const senalesDe = (octetos: number) => {
  let relleno = octetos;
  let s = copiarSenalesDueno(origenSenales(relleno) as never);
  while (octetosJsonb(s) > octetos) {
    relleno -= octetosJsonb(s) - octetos;
    s = copiarSenalesDueno(origenSenales(relleno) as never);
  }
  return s;
};

describe("el peor caso del resultado del dueño cabe en 64 KiB", () => {
  const versiones = versionesDeDueno({ instanteCalculo: new Date("2027-03-02T15:26:40.000Z"), hoy: new Date("2027-03-02T00:00:00Z"), cierre: null, tarifas: {}, semilla: 1, trayectorias: 2 }, null);
  const degradadas = Array.from({ length: 16 }, (_x, i) => ({ parte: (["ANALISIS", "CALENDARIO", "PRACTICA", "DECISION"] as const)[i % 4]!, error: "ErrorDeSimulacionFicticio" }));
  const tecnica = copiarVistaDueno({
    tipo: "DUENO",
    especies: [{ nemotecnico: "FICTICIA-A", cantidadAntes: "1.000.000", cantidadDespues: "2.000.000" }],
    valorOrden: "$ 999.999.999.999.999",
    comision: { fuente: "TARIFA", valor: "$ 999.999", texto: "t".repeat(300) },
    notas: Array.from({ length: 20 }, () => "n".repeat(400)),
    decision: { sinCifras: "PASA_DEL_TOPE" },
    condiciones: "c".repeat(2000),
  } as never);

  it("las señales armadas miden 4095 octetos y la decisión no enviada, su tope de 32 KiB", () => {
    expect(octetosJsonb(senalesDe(TOPE_SENALES_PRUEBA))).toBe(TOPE_SENALES_PRUEBA);
    expect(octetosJsonb(decisionEnElTope())).toBe(TOPE_DECISION_NO_ENVIADA);
  });

  it("decisión en 32 KiB + técnica grande + señales de 4095 + 16 degradadas: octetosJsonb(resultado) ≤ 65536, y la fila se arma", () => {
    const resultado = copiarResultadoDueno({ tecnica, decisionEnviada: false, decisionNoEnviada: decisionEnElTope() as never, degradadas, senales: senalesDe(TOPE_SENALES_PRUEBA) });
    const total = octetosJsonb(resultado);
    const holgura = TOPES_JSONB.resultado - total;
    expect(total, `resultado=${total} octetos, tecnica=${octetosJsonb(resultado.tecnica)}, holgura=${holgura}`).toBeLessThanOrEqual(65536);
    const fila = armarFilaDueno({ entradas: copiarEntradasDueno(entradasFicticias(null), null), precio: copiarPrecioDueno(precioFicticio()), versiones, resultado });
    expect(octetosJsonb(fila.resultado as never)).toBeLessThanOrEqual(TOPES_JSONB.resultado);
  });

  it("E3' T5a · el recuento con la v6: el resultado del peor caso (señales en 4095 octetos) mide 48642 y la holgura es 16894 (65536 − 48642)", () => {
    const resultado = copiarResultadoDueno({ tecnica, decisionEnviada: false, decisionNoEnviada: decisionEnElTope() as never, degradadas, senales: senalesDe(TOPE_SENALES_PRUEBA) });
    const total = octetosJsonb(resultado);
    expect(total).toBe(48642);
    expect(TOPES_JSONB.resultado - total).toBe(16894);
  });

  it("cuánta técnica cabe junto al peor caso de lo demás (cifra para el informe)", () => {
    const sinTecnica = copiarResultadoDueno({ tecnica: copiarVistaDueno({ ...({} as object), tipo: "DUENO", especies: [{ nemotecnico: "FICTICIA-A", cantidadAntes: "1", cantidadDespues: "2" }], valorOrden: "$ 1", comision: { fuente: "TARIFA", valor: null, texto: "t" }, notas: [], decision: { sinCifras: "PASA_DEL_TOPE" }, condiciones: "c" } as never), decisionEnviada: false, decisionNoEnviada: decisionEnElTope() as never, degradadas, senales: senalesDe(TOPE_SENALES_PRUEBA) });
    const base = octetosJsonb(sinTecnica);
    expect(TOPES_JSONB.resultado - base, `con la técnica mínima el resultado mide ${base}`).toBeGreaterThan(16 * 1024);
  });
});
