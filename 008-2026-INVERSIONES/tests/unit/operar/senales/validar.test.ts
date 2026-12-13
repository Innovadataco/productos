// D-039 E2' A2 · `validarSenal` y el registro de las señales emitidas (NOTAS-E2 p1 y p8). Solo vale una señal que salió de un constructor de
// construir.ts, en esta misma ejecución: una copia por spread, una falsificada o una que vuelve de JSON no pasa (por eso lo guardado se recalcula).
// Las señales salen congeladas a fondo. Rojo primero: `validarSenal` aún no existe y los constructores de hoy no congelan. Datos FICTICIOS.
import { describe, expect, it } from "vitest";
import { senalConUmbral, senalInformativa, senalSinDato, umbralDeFila, validarSenal } from "@/operar/senales/construir";
import { senalComision } from "@/operar/senales/comision";
import { D, tarifaTrii } from "./apoyo/tarifas.ficticio";
import { FILA_FICTICIA } from "./apoyo/umbrales.ficticio";

const comisionConFila = (q: bigint) => senalComision({ lado: "COMPRA", cantidad: q, precio: D("15100"), tarifas: { COMPRA: tarifaTrii() }, umbrales: FILA_FICTICIA });
const informativa = () => senalInformativa("tendencia", { tendencia: "SUBE", media50: "10", media200: "9", diferenciaPct: "11.1", volatilidadMensualPct: "2.5" });
const sinDato = () => senalSinDato("no-perder", "TARIFA");
const medida = { numerador: D("20"), denominador: D("100") };
const sinAviso = () => senalConUmbral("comision", { total: "1", pct: "0.5", cantidadDesde: { tipo: "NUNCA_BAJA" } }, umbralDeFila(FILA_FICTICIA, "comision"), { numerador: D("0.5"), denominador: D("100") });
const conAviso = () => senalConUmbral("comision", { total: "20", pct: "20", cantidadDesde: { tipo: "NUNCA_BAJA" } }, umbralDeFila(FILA_FICTICIA, "comision"), medida);

/** El rechazo de `validarSenal`: TypeError con este mensaje FIJO (no cita lo recibido). El stub del commit de tipos lanza un Error simple «E2' · sin implementar»: no satisface esto. */
const MENSAJE_RECHAZO = "Señal: no salió de un constructor de señales.";
function rechaza(x: unknown): void {
  let lanzado: unknown;
  try {
    validarSenal(x);
  } catch (e) {
    lanzado = e;
  }
  expect(lanzado, "debe lanzar").toBeInstanceOf(TypeError);
  expect((lanzado as Error).message).toBe(MENSAJE_RECHAZO);
}

describe("validarSenal · lo emitido pasa", () => {
  it("pasan las señales de los tres constructores (informativa, sin dato, con umbral: SIN_AVISO y AVISO)", () => {
    for (const s of [informativa(), sinDato(), sinAviso(), conAviso()]) expect(() => validarSenal(s)).not.toThrow();
    expect(conAviso().estado).toBe("AVISO");
    expect(sinAviso().estado).toBe("SIN_AVISO");
  });
  it("pasa la que arma una señal pura de verdad (comisión con tarifa), con y sin fila", () => {
    expect(() => validarSenal(comisionConFila(98n))).not.toThrow();
    expect(() => validarSenal(senalComision({ lado: "COMPRA", cantidad: 98n, precio: D("15100"), tarifas: { COMPRA: tarifaTrii() }, umbrales: null }))).not.toThrow();
  });
});

describe("validarSenal · lo que no salió de un constructor no pasa (NOTAS p1)", () => {
  it("una copia por spread de una emitida NO pasa, aunque sea idéntica campo por campo", () => {
    const emitida = informativa();
    const copia = { ...emitida };
    expect(copia).toEqual(emitida);
    rechaza(copia);
  });
  it("una señal falsificada con spread (`{...sinAviso, estado: \"AVISO\", color: \"ROJO\"}`) NO pasa", () => {
    const falsa = { ...sinAviso(), estado: "AVISO", color: "ROJO" };
    rechaza(falsa);
  });
  it("un objeto escrito a mano con la forma exacta de una INFORMATIVA NO pasa", () => {
    const aMano = { clave: "tendencia", estado: "INFORMATIVA", color: "NEUTRO", valor: { tendencia: "SUBE", media50: "1", media200: "1", diferenciaPct: "0", volatilidadMensualPct: "1" }, umbral: null, motivoSinDato: null };
    rechaza(aMano);
  });
  it("una vuelta por JSON NO pasa (NOTAS p8: lo guardado se recalcula, no se acepta)", () => {
    for (const s of [informativa(), sinDato(), conAviso()]) {
      const devuelta: unknown = JSON.parse(JSON.stringify(s));
      expect(devuelta).toEqual(JSON.parse(JSON.stringify(s)));
      rechaza(devuelta);
    }
  });
  it("lo que no es un objeto no pasa: null, undefined, números, textos, listas", () => {
    for (const x of [null, undefined, 0, 1, "comision", true, [], [informativa()]]) rechaza(x);
  });
  it("CONTROL POSITIVO · la emitida de la que salieron las copias sí pasa (el rechazo es por la copia, no por la forma)", () => {
    const emitida = informativa();
    expect(() => validarSenal(emitida)).not.toThrow();
    rechaza({ ...emitida });
  });
});

describe("las señales salen congeladas a fondo", () => {
  it("la señal y su valor están congelados (Object.isFrozen), en los tres constructores", () => {
    for (const s of [informativa(), sinDato(), sinAviso(), conAviso()]) {
      expect(Object.isFrozen(s)).toBe(true);
      if (s.valor !== null) expect(Object.isFrozen(s.valor)).toBe(true);
    }
  });
  it("el umbral que trae una señal con umbral también está congelado", () => {
    const s = conAviso();
    expect(s.umbral).not.toBeNull();
    expect(Object.isFrozen(s.umbral)).toBe(true);
  });
  it("asignar a una señal emitida o a su valor LANZA (los módulos van en modo estricto)", () => {
    const s = informativa() as unknown as { estado: string; valor: { media50: string } };
    expect(() => { s.estado = "AVISO"; }).toThrow(TypeError);
    expect(() => { s.valor.media50 = "999"; }).toThrow(TypeError);
    const aviso = conAviso() as unknown as { color: string };
    expect(() => { aviso.color = "NEUTRO"; }).toThrow(TypeError);
  });
  it("agregar una clave o borrar una existente también lanza", () => {
    const s = informativa() as unknown as Record<string, unknown>;
    expect(() => { s.extra = 1; }).toThrow(TypeError);
    expect(() => { delete s.valor; }).toThrow(TypeError);
  });
  it("el valor de una señal pura real (comisión) sale congelado y no se puede alterar", () => {
    const s = comisionConFila(98n);
    expect(Object.isFrozen(s)).toBe(true);
    expect(Object.isFrozen(s.valor)).toBe(true);
    expect(() => { (s.valor as unknown as { total: string }).total = "0"; }).toThrow(TypeError);
  });
});
