// E3b (b) · B1 · lo que el planner RAZONÓ y aquí queda FIJADO: con `reinvertirDividendos: false` (PARAMETROS_ESPECIE) el precio de cada trayectoria de `escenariosEspecie` NO depende de los dividendos, los decretos ni los movimientos
// (`proyecciones/simulacion.ts:112-121`: el dividendo solo se suma al precio si se reinvierte). Por eso el lector ampliado de la señal 8 los deja vacíos. Puro, sin base. Datos FICTICIOS.
// El CONTROL POSITIVO es la misma comparación con `reinvertirDividendos: true`, que SÍ cambia los precios: así la prueba tiene dientes (si los dividendos no entraran al motor, no podría distinguirse).
import { describe, expect, it } from "vitest";
import { escenariosEspecie, HORIZONTES_DECISION, type EscenariosEspecie } from "@/operar/decision/escenarios-especie";
import { PARAMETROS_ESPECIE } from "@/operar/practico/proyeccion";
import { armarHistoria } from "@/proyecciones/historia";
import type { AccionEntrada, ParametrosProyeccion } from "@/proyecciones/tipos";
import { accion, diasHabiles, entradas, serieAleatoria } from "../../proyecciones/ficticio";

const dias = diasHabiles("2019-01-02", 420);
const cierres = serieAleatoria(dias, 1000, 11);
const parametros = (extra: Partial<ParametrosProyeccion> = {}): ParametrosProyeccion => ({ ...PARAMETROS_ESPECIE, trayectorias: 400, semilla: 20_261_217, ...extra });
const REFERENCIA = 1000;

/** La misma especie con lo que `leerEntradas` trae y el lector ampliado no: dividendos pagados, un decreto de pago pasado y movimientos de tenencia. */
const conDividendos = (a: AccionEntrada): AccionEntrada => ({
  ...a,
  cantidad: 25,
  dividendos: [{ fechaPago: dias[300]!, montoNeto: 88_317, decretadoId: null }],
  decretos: [{ id: "decreto-ficticio-1", fechaEx: dias[190]!, fechaPago: dias[200]!, valorPorAccion: 40, recibido: false }],
  movimientos: [{ fecha: dias[5]!, cantidad: 25n }],
});

function correr(a: AccionEntrada, p: ParametrosProyeccion): Extract<EscenariosEspecie, { estado: "OK" }> {
  const r = escenariosEspecie({ historia: entradas([a]), accion: a, referencia: REFERENCIA, parametros: p });
  if (r.estado !== "OK") throw new Error(`se esperaba OK y llegó ${r.estado}`);
  return r;
}
/** Todos los precios de todos los plazos, como bytes: la comparación es exacta, no aproximada. */
const bytes = (r: Extract<EscenariosEspecie, { estado: "OK" }>): string =>
  HORIZONTES_DECISION.map((m) => Buffer.from(r.precios.get(m)!.buffer, r.precios.get(m)!.byteOffset, r.precios.get(m)!.byteLength).toString("hex")).join("|");

describe("el precio de cada trayectoria no depende de dividendos, decretos ni movimientos (reinvertirDividendos: false)", () => {
  const sin = accion("id-fict-a", 0, cierres);
  const con = conDividendos(sin);

  it("los precios de los cuatro plazos son idénticos byte a byte con y sin dividendos, decretos y movimientos (misma semilla)", () => {
    const a = correr(sin, parametros());
    const b = correr(con, parametros());
    expect(bytes(b)).toBe(bytes(a));
    expect([...b.abanicos]).toEqual([...a.abanicos]);
    expect(a.precios.size).toBe(4);
  });

  it("PARAMETROS_ESPECIE no reinvierte dividendos (la premisa de lo anterior)", () => {
    expect(PARAMETROS_ESPECIE.reinvertirDividendos).toBe(false);
  });

  it("la cantidad (0 o 25) tampoco mueve el precio: 0 acciones da los mismos escenarios que con acciones", () => {
    expect(bytes(correr(accion("id-fict-a", 0, cierres), parametros()))).toBe(bytes(correr(accion("id-fict-a", 25, cierres), parametros())));
  });

  it("CONTROL POSITIVO · con reinvertirDividendos: true los mismos dividendos SÍ cambian los precios: la comparación de arriba distingue", () => {
    const a = correr(sin, parametros({ reinvertirDividendos: true }));
    const b = correr(con, parametros({ reinvertirDividendos: true }));
    expect(bytes(b)).not.toBe(bytes(a));
  });

  it("CONTROL · otra semilla da otros precios (la igualdad no es trivial)", () => {
    expect(bytes(correr(sin, parametros({ semilla: 1 })))).not.toBe(bytes(correr(sin, parametros())));
  });

  it("0 acciones con historia completa: el motor da OK (la acción con cantidad 0 no es «sin cierres»: su valor es 0, no null)", () => {
    const r = escenariosEspecie({ historia: entradas([sin]), accion: sin, referencia: REFERENCIA, parametros: parametros() });
    expect(r.estado).toBe("OK");
    const p = armarHistoria(entradas([sin])).posiciones[0]!;
    expect(p.valorHoy).toBe(0);
    expect(p.estado).toBe("PROYECTADA");
  });
});
