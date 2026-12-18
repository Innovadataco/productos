// E3' T5a · parte 2 · (f) los tres BAJOs del security-reviewer, ROJO primero. Datos inventados.
//  - BAJO-1: el id de `versiones.umbrales` con la forma del ID de la fila (`^[a-z0-9-]{1,64}$`).
//  - BAJO-2: `puntas.valor.hora` es null o `^\d{2}:\d{2}$` (la misma forma que la hora de la entrada).
//  - BAJO-3: el umbral del dividendo en días es un entero (`^\d{1,9}$`, como la columna Int); los demás siguen con decimal.
// Cada negativo lleva su control positivo en la misma prueba.
import { describe, expect, it } from "vitest";
import { copiarSenalesDueno } from "@/operar/guardadas/dto-dueno";
import { ErrorFilaSimulacion } from "@/operar/guardadas/fila";
import { leerFilaGuardada } from "@/operar/guardadas/senales-guardadas";
import { umbralCumple, valorCumpleForma } from "@/operar/guardadas/formas-valor";
import { filaV6, LISTA_V6_FICTICIA, UMBRALES_FICTICIOS } from "./apoyo/fila-v6.ficticio";
import { a8Lineas } from "./apoyo/fila-v7.ficticio";

const conColor = (l: { readonly estado: string }) => ({ ...l, color: l.estado === "AVISO" ? "ROJO" : "NEUTRO" });
const conLinea = (clave: string, cambios: object) => LISTA_V6_FICTICIA.map((l) => (l.clave === clave ? { ...l, ...cambios } : l));
const origen = (lista: readonly unknown[]) => ({ lista: a8Lineas(lista as { clave: string }[]).map((l) => conColor(l as { estado: string })), historia: { usados: 3, noVerificados: 1 } }) as never;
function falloDe(fila: unknown): string {
  try {
    leerFilaGuardada(fila);
    return "NO_LANZA";
  } catch (e) {
    return e instanceof ErrorFilaSimulacion ? `${e.code}:${e.campo}` : `OTRO:${String(e)}`;
  }
}

describe("BAJO-1 · el id de versiones.umbrales tiene la forma del ID de la fila", () => {
  it("un id de minúsculas, dígitos y guiones (1 a 64) se lee; un id con otra forma da FORMA:versiones.umbrales", () => {
    for (const id of ["umbrales-ficticio-1", "a", "a".repeat(64), "ck9x8z7y6w"]) expect(falloDe(filaV6({ umbrales: { id, version: 1 } })), id).toBe("NO_LANZA");
    for (const id of ["A", "con espacio", "ñ", "a".repeat(65), "a_b", "../x", "x\n"]) expect(falloDe(filaV6({ umbrales: { id, version: 1 } })), JSON.stringify(id)).toBe("FORMA:versiones.umbrales");
    expect(UMBRALES_FICTICIOS.id).toMatch(/^[a-z0-9-]{1,64}$/);
  });
});

describe("BAJO-2 · puntas.valor.hora es null o HH:MM", () => {
  const puntas = (hora: unknown) => conLinea("puntas", { valor: { ...LISTA_V6_FICTICIA[5].valor, hora } });
  it("null y «10:15» pasan en la lectura y la copia; otro texto da FORMA en la lectura y RangeError en la copia", () => {
    for (const hora of [null, "10:15", "00:00", "23:59"]) {
      expect(falloDe(filaV6({ lista: puntas(hora) })), String(hora)).toBe("NO_LANZA");
      expect(() => copiarSenalesDueno(origen(puntas(hora))), String(hora)).not.toThrow();
    }
    for (const hora of ["abc", "", "9:15", "10:15:00", "10:15 ", "1015", "x".repeat(200)]) {
      expect(falloDe(filaV6({ lista: puntas(hora) })), JSON.stringify(hora)).toBe("FORMA:resultado.senales");
      expect(() => copiarSenalesDueno(origen(puntas(hora))), JSON.stringify(hora)).toThrow(RangeError);
    }
  });
  it("la forma exacta: `valorCumpleForma` con el mismo criterio", () => {
    const valor = LISTA_V6_FICTICIA[5].valor;
    expect(valorCumpleForma("puntas", { ...valor, hora: "10:15" }, true)).toBe(true);
    expect(valorCumpleForma("puntas", { ...valor, hora: "abc" }, true)).toBe(false);
  });
});

describe("BAJO-3 · el umbral del dividendo en días es un entero de 1 a 9 cifras", () => {
  const dividendo = (valor: string) => conLinea("dividendo", { umbral: { valor, unidad: "dias" } });
  it("«15» y «999999999» pasan; «14.5», «0.5», «1234567890» y «» no", () => {
    for (const valor of ["15", "7", "0", "999999999"]) {
      expect(falloDe(filaV6({ lista: dividendo(valor) })), valor).toBe("NO_LANZA");
      expect(() => copiarSenalesDueno(origen(dividendo(valor))), valor).not.toThrow();
    }
    for (const valor of ["14.5", "7.0", "0.5", "1234567890", "", "-1", "1e1"]) {
      expect(falloDe(filaV6({ lista: dividendo(valor) })), valor).toBe("FORMA:resultado.senales");
      expect(() => copiarSenalesDueno(origen(dividendo(valor))), valor).toThrow(RangeError);
    }
  });
  it("las demás unidades siguen con decimal: la comisión y las puntas admiten «0.5»", () => {
    expect(umbralCumple("comision", { valor: "0.5", unidad: "%" })).toBe(true);
    expect(umbralCumple("puntas", { valor: "12.25", unidad: "%" })).toBe(true);
    expect(umbralCumple("dividendo", { valor: "15", unidad: "dias" })).toBe(true);
    expect(umbralCumple("dividendo", { valor: "15.5", unidad: "dias" })).toBe(false);
  });
});
