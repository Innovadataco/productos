// D-038 R8 · B2 · la decisión que NO se envía a la pantalla y se guarda en `resultado.decisionNoEnviada` tiene tope propio (32 KiB, en octetos del jsonb):
// pasado el tope se guarda el marcador `{ omitida: "TAMANO", bytes }`. Puro. Datos inventados.
import { describe, expect, it } from "vitest";
import { aJsonGuardable } from "@/operar/guardadas/json";
import { decisionParaGuardar } from "@/operar/guardadas/decision-guardada";
import { armarFila, ErrorFilaSimulacion, octetosJsonb, TOPE_DECISION_NO_ENVIADA } from "@/operar/guardadas/fila";
import { partesFicticias } from "./apoyo/fila.ficticio";

/** Una decisión con la FORMA real (cifras, secciones, tick: `decisionParaGuardar` la copia campo por campo) y `n` caracteres de relleno ASCII en una cifra: sus octetos son los de la base más n. */
const conRelleno = (n: number, caracter = "x") => ({ cifras: [{ clave: "paga", texto: caracter.repeat(n) }], secciones: [], tick: null }) as never;
const BASE = octetosJsonb({ cifras: [{ clave: "paga", texto: "" }], secciones: [], tick: null });

describe("decisionParaGuardar", () => {
  it("el tope es de 32 KiB", () => {
    expect(TOPE_DECISION_NO_ENVIADA).toBe(32 * 1024);
  });
  it("una decisión chica se guarda entera (copia guardable)", () => {
    const d = conRelleno(10);
    expect(decisionParaGuardar(d)).toEqual(aJsonGuardable(d));
  });
  it("el borde: exactamente 32768 octetos se guarda entera; con 32769 va el marcador con sus bytes exactos", () => {
    const justa = conRelleno(TOPE_DECISION_NO_ENVIADA - BASE);
    expect(octetosJsonb(justa)).toBe(32768);
    expect(decisionParaGuardar(justa)).toEqual(aJsonGuardable(justa));
    const pasada = conRelleno(TOPE_DECISION_NO_ENVIADA - BASE + 1);
    expect(octetosJsonb(pasada)).toBe(32769);
    expect(decisionParaGuardar(pasada)).toEqual({ omitida: "TAMANO", bytes: 32769 });
  });
  it("cuenta octetos, no caracteres: el texto no ASCII pesa más", () => {
    const d = conRelleno(20_000, "é");
    const m = decisionParaGuardar(d) as { omitida: string; bytes: number };
    expect(m.omitida).toBe("TAMANO");
    expect(m.bytes).toBe(octetosJsonb(d));
    expect(m.bytes).toBeGreaterThan(40_000);
  });
});

describe("armarFila · el marcador de la decisión omitida", () => {
  const fila = (decisionNoEnviada: unknown) => {
    const p = partesFicticias();
    return () => armarFila({ ...p, resultado: { ...p.resultado, decisionEnviada: false, decisionNoEnviada: decisionNoEnviada as never } });
  };
  const codigo = (f: () => unknown): string => {
    try { f(); return "NO_LANZO"; } catch (e) { return e instanceof ErrorFilaSimulacion ? e.code : "OTRO"; }
  };
  it("acepta el marcador y lo deja igual en la fila", () => {
    const f = fila({ omitida: "TAMANO", bytes: 32769 })();
    expect(f.resultado.decisionEnviada).toBe(false);
    expect(f.resultado.decisionNoEnviada).toEqual({ omitida: "TAMANO", bytes: 32769 });
  });
  it.each([
    ["omitida con otro valor", { omitida: "OTRA", bytes: 40000 }],
    ["bytes en el tope exacto (no pasó)", { omitida: "TAMANO", bytes: 32768 }],
    ["bytes menor que el tope", { omitida: "TAMANO", bytes: 100 }],
    ["bytes no entero", { omitida: "TAMANO", bytes: 40000.5 }],
    ["bytes texto", { omitida: "TAMANO", bytes: "40000" }],
    ["sin bytes", { omitida: "TAMANO" }],
    ["una clave de más", { omitida: "TAMANO", bytes: 40000, extra: "x" }],
  ])("rechaza el marcador con %s", (_n, marcador) => {
    expect(codigo(fila(marcador))).toBe("FORMA");
  });
  it("rechaza una decisión completa que pasa del tope (debió ir como marcador)", () => {
    expect(codigo(fila({ relleno: "x".repeat(TOPE_DECISION_NO_ENVIADA) }))).toBe("FORMA");
  });
});
