// E3' T5a · parte 2 · (b) MEDIO-1 del code-reviewer: en una fila v6, dividendo, comisión y puntas NUNCA son INFORMATIVA (ni con la fila de umbrales citada ni sin ella).
// Las pruebas nacen en verde (el código ya existía: dto-dueno.ts `tieneUmbral(clave) ||` y fila.ts `delUmbral ||`); lo que faltaba era el candado, y se prueba por mutación (una por cada `||`). Datos inventados.
// Lectura: FORMA con `umbrales` citado (las otras señales con umbral siguen) y con `umbrales` null (todas SIN_UMBRALES). Copia: RangeError. Cada negativo con su control positivo.
import { describe, expect, it } from "vitest";
import { copiarSenalesDueno } from "@/operar/guardadas/dto-dueno";
import { ErrorFilaSimulacion } from "@/operar/guardadas/fila";
import { valorCumpleForma } from "@/operar/guardadas/formas-valor";
import { leerFilaGuardada } from "@/operar/guardadas/senales-guardadas";
import { filaV6, LISTA_V6_FICTICIA } from "./apoyo/fila-v6.ficticio";
import { a7Lineas } from "./apoyo/fila-v7.ficticio";

/** El valor de cada clave en la forma SIN umbral (la de FORMAS_VALOR): lo que traería una INFORMATIVA. */
const VALOR_INFORMATIVO = {
  dividendo: LISTA_V6_FICTICIA[0].valor,
  comision: { total: "330.0000", pct: "0.3000" },
  puntas: { compra: "2200", venta: "2210", diferencia: "10", diferenciaPct: "0.4535" },
} as const;
const CLAVES = ["dividendo", "comision", "puntas"] as const;
const informativa = (clave: (typeof CLAVES)[number]) => ({ clave, estado: "INFORMATIVA", valor: VALOR_INFORMATIVO[clave], umbral: null, motivoSinDato: null });
const sinFila = (l: (typeof LISTA_V6_FICTICIA)[number]) => (l.umbral === null ? l : { clave: l.clave, estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" });
/** Con la fila citada: la lista de la v6 con esa clave como INFORMATIVA. */
const conFila = (clave: (typeof CLAVES)[number]) => LISTA_V6_FICTICIA.map((l) => (l.clave === clave ? informativa(clave) : l));
/** Sin fila: dividendo, comisión y puntas SIN_UMBRALES, salvo esa clave que va INFORMATIVA. */
const sinLaFila = (clave: (typeof CLAVES)[number]) => LISTA_V6_FICTICIA.map((l) => (l.clave === clave ? informativa(clave) : sinFila(l)));
const conColor = (l: { readonly estado: string }) => ({ ...l, color: l.estado === "AVISO" ? "ROJO" : "NEUTRO" });
const origen = (lista: readonly unknown[]) => ({ lista: a7Lineas(lista as { clave: string }[]).map((l) => conColor(l as { estado: string })), historia: { usados: 3, noVerificados: 1 } }) as never;
function falloDeLectura(fila: unknown): string {
  try {
    leerFilaGuardada(fila);
    return "NO_LANZA";
  } catch (e) {
    return e instanceof ErrorFilaSimulacion ? `${e.code}:${e.campo}` : `OTRO:${String(e)}`;
  }
}

describe("MEDIO-1 · INFORMATIVA en dividendo, comisión y puntas de una fila v6", () => {
  it("control: el valor de cada clave SÍ cumple la forma sin umbral (la INFORMATIVA falla por la regla, no por la forma), y la lista v6 sin cambios se lee y se copia", () => {
    for (const clave of CLAVES) expect(valorCumpleForma(clave, VALOR_INFORMATIVO[clave]), clave).toBe(true);
    expect(falloDeLectura(filaV6())).toBe("NO_LANZA");
    expect(falloDeLectura(filaV6({ lista: LISTA_V6_FICTICIA.map(sinFila), umbrales: null }))).toBe("NO_LANZA");
    expect(() => copiarSenalesDueno(origen(LISTA_V6_FICTICIA))).not.toThrow();
  });
  it("la lectura, con `umbrales` citado: una INFORMATIVA en cada una de las tres da FORMA:resultado.senales", () => {
    for (const clave of CLAVES) expect(falloDeLectura(filaV6({ lista: conFila(clave) })), clave).toBe("FORMA:resultado.senales");
  });
  it("la lectura, con `umbrales` null: una INFORMATIVA en cada una de las tres (y las otras SIN_UMBRALES) da FORMA:resultado.senales", () => {
    for (const clave of CLAVES) expect(falloDeLectura(filaV6({ lista: sinLaFila(clave), umbrales: null })), clave).toBe("FORMA:resultado.senales");
  });
  it("la copia: una INFORMATIVA en cada una de las tres lanza RangeError (con la lista completa y con la lista sin fila)", () => {
    for (const clave of CLAVES) {
      expect(() => copiarSenalesDueno(origen(conFila(clave))), clave).toThrow(RangeError);
      expect(() => copiarSenalesDueno(origen(sinLaFila(clave))), clave).toThrow(RangeError);
    }
  });
});
