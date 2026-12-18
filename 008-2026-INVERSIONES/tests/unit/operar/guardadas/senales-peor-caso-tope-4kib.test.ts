// E3' T5a: las tres con umbral van como AVISO (con su umbral de 49 caracteres, `cantidadDesde`, `medio` y `hora`). E2' · ronda 4 · D3 · el peor caso LEGÍTIMO de las seis señales (cada cifra con 48 caracteres, más que los ~45 de un porcentaje a 40 cifras; dividendo en pesos con `cobra` y `acciones` de 20 cifras, ganancia de una venta)
// queda por debajo del tope de 4 KiB del bloque (TOPE_BYTES_SENALES, ensamblar.ts:27; A). El tope ya tiene prueba de borde (tests/unit/operar/senales-servidor/tope-bytes.test.ts), pero con relleno,
// no con el valor real de las señales: esta lo hace con el campo nuevo. Datos inventados.
import { describe, expect, it } from "vitest";
import { copiarSenalesDueno } from "@/operar/guardadas/dto-dueno";
import { senalInformativa } from "@/operar/senales/construir";
import { TOPE_BYTES_SENALES, exigirTopeDeBytes } from "@/operar/senales-servidor/ensamblar";

const N = (relleno = "9"): string => relleno.repeat(48);
const ACCIONES_20 = "9".repeat(20);

const NU = `${"9".repeat(24)}.${"9".repeat(24)}`; // un umbral decimal de 49 caracteres, el más largo que admite la fila (24 y 24 cifras)
const DIAS = "999999999"; // el umbral del dividendo son días: entero de hasta 9 cifras
const Q = "9".repeat(15); // cantidadDesde.cantidad: hasta 15 cifras
const peorCaso = (acciones: string) =>
  copiarSenalesDueno({
    lista: [
      { clave: "dividendo", estado: "AVISO", color: "ROJO", valor: { moneda: "COP", fechaEx: "2027-06-17", dias: 9999999, fechaPago: "2027-06-24", valorPorAccion: N(), total: N(), acciones, cobra: "POR_VERIFICAR", antesDeLaEx: "LO_RECIBE_SI_COMPRA_ANTES" }, umbral: { valor: DIAS, unidad: "dias" }, motivoSinDato: null },
      { clave: "comision", estado: "AVISO", color: "ROJO", valor: { total: N(), pct: N(), cantidadDesde: { tipo: "DESDE", cantidad: Q } }, umbral: { valor: NU, unidad: "%" }, motivoSinDato: null },
      senalInformativa("no-perder", { precio: N(), distanciaPct: N() }),
      senalInformativa("ganancia-real", { aplica: true, recibeNeto: N(), costoPromedio: N(), costoDeLoVendido: N(), ganancia: N() }),
      { clave: "historia", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" },
      senalInformativa("tendencia", { tendencia: "IGUAL", media50: N(), media200: N(), diferenciaPct: N(), volatilidadMensualPct: N() }),
      { clave: "puntas", estado: "AVISO", color: "ROJO", valor: { compra: N(), venta: N(), diferencia: N(), medio: N(), diferenciaPct: N(), hora: "23:59", banda: "SIN_PRECIO_TRII" }, umbral: { valor: NU, unidad: "%" }, motivoSinDato: null },
      // E3b (b) · B4 · la 8 con sus cuatro plazos y las cifras más largas que admite la fila (30 enteras y 2 decimales).
      senalInformativa("escenarios", { lado: "VENTA", referencia: `${"9".repeat(30)}.99`, plazos: [1, 3, 6, 12].map((meses) => ({ meses: meses as 1 | 3 | 6 | 12, estado: "OK" as const, probabilidadPct: "100.00", p5: `-${"9".repeat(30)}.99` })) }),
    ],
    historia: { usados: 999999, noVerificados: 999999 },
  } as never);
const octetos = (s: unknown): number => Buffer.byteLength(JSON.stringify(s), "utf8");

describe("el peor caso legítimo de las señales cabe en el tope de 4 KiB", () => {
  it("con todas las cifras a 48 caracteres, los umbrales decimales a 49 y `acciones` de 20 cifras: menos de TOPE_BYTES_SENALES, y `exigirTopeDeBytes` no lanza", () => {
    const s = peorCaso(ACCIONES_20);
    expect(octetos(s), `mide ${octetos(s)} de ${TOPE_BYTES_SENALES}`).toBeLessThan(TOPE_BYTES_SENALES);
    expect(() => exigirTopeDeBytes(s)).not.toThrow();
  });
  it("`acciones` pesa lo suyo: sin el campo el bloque mide menos (la prueba mira el campo nuevo, no un relleno)", () => {
    expect(octetos(peorCaso(ACCIONES_20))).toBeGreaterThan(octetos(peorCaso("0")));
  });
});
