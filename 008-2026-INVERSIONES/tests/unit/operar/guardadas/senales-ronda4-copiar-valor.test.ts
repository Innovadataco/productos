// E2' · ronda 4 · seguridad #2 · `copiarValorJson` y la copia de las señales usan el `esPlano` de esquema-claves.ts (sin getters propios, sin Proxy, sin `toJSON`) y llevan topes de claves y de elementos.
// Rojo primero: hoy un valor con getter propio o con Proxy se copia (y el getter corre). Datos inventados.
import { describe, expect, it, vi } from "vitest";
import { copiarSenalesDueno } from "@/operar/guardadas/dto-dueno";

const FIJO = "Señales del dueño: el origen no cumple la forma de E2'.";
const linea = (clave: string, valor: unknown) => ({ clave, estado: "INFORMATIVA", color: "NEUTRO", valor, umbral: null, motivoSinDato: null });
// E3' T5a: la comisión es una señal con umbral: SIN_AVISO con su valor con umbral y su umbral.
const lineaUmbral = (clave: string, valor: unknown) => ({ clave, estado: "SIN_AVISO", color: "NEUTRO", valor, umbral: { valor: "1", unidad: "%" }, motivoSinDato: null });
const COMISION = { total: "150.0000", pct: "0.31185031", cantidadDesde: { tipo: "NUNCA_BAJA" } };
const origen = (comision: unknown = COMISION, extra: { linea?: unknown; historia?: unknown } = {}) =>
  ({
    lista: [
      { clave: "dividendo", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" },
      extra.linea ?? lineaUmbral("comision", comision),
      linea("no-perder", { precio: "1303", distanciaPct: "0.230769" }),
      linea("ganancia-real", { aplica: false, nota: "NO_APLICA_EN_COMPRA" }),
      { clave: "historia", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" },
      { clave: "tendencia", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "HISTORIA_INSUFICIENTE" },
      { clave: "puntas", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" },
      { clave: "escenarios", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "OCUPADO" },
    ],
    historia: extra.historia ?? { usados: 3, noVerificados: 1 },
  }) as never;
const rechaza = (o: unknown): void => {
  let e: unknown;
  try {
    copiarSenalesDueno(o as never);
  } catch (x) {
    e = x;
  }
  expect(e).toBeInstanceOf(RangeError);
  expect((e as RangeError).message).toBe(FIJO);
};

describe("seguridad #2 · lo que se copia no ejecuta código ajeno", () => {
  it("CONTROL: el origen limpio se copia", () => {
    expect(() => copiarSenalesDueno(origen())).not.toThrow();
  });
  it("un `valor` con un getter propio se rechaza y el getter NO corre", () => {
    const espia = vi.fn(() => "150.0000");
    const sucio = { pct: "0.31185031" };
    Object.defineProperty(sucio, "total", { get: espia, enumerable: true });
    rechaza(origen(sucio));
    expect(espia).not.toHaveBeenCalled();
  });
  it("un `valor` que es un Proxy se rechaza y sus trampas NO corren", () => {
    const trampa = vi.fn();
    const proxy = new Proxy({ ...COMISION }, { get: (t, k, r) => { trampa(); return Reflect.get(t, k, r); }, ownKeys: (t) => { trampa(); return Reflect.ownKeys(t); } });
    rechaza(origen(proxy));
    expect(trampa).not.toHaveBeenCalled();
  });
  it("una línea con un getter propio se rechaza y el getter NO corre", () => {
    const espia = vi.fn(() => COMISION);
    const l: Record<string, unknown> = { clave: "comision", estado: "SIN_AVISO", color: "NEUTRO", umbral: { valor: "1", unidad: "%" }, motivoSinDato: null };
    Object.defineProperty(l, "valor", { get: espia, enumerable: true });
    rechaza(origen(COMISION, { linea: l }));
    expect(espia).not.toHaveBeenCalled();
  });
  it("la historia con un getter propio se rechaza y el getter NO corre", () => {
    const espia = vi.fn(() => 3);
    const h: Record<string, unknown> = { noVerificados: 1 };
    Object.defineProperty(h, "usados", { get: espia, enumerable: true });
    rechaza(origen(COMISION, { historia: h }));
    expect(espia).not.toHaveBeenCalled();
  });
  it("CANDADO: un `valor` con `toJSON` propio se rechaza", () => {
    rechaza(origen({ ...COMISION, toJSON: () => "x" }));
  });
});

describe("seguridad #2 · topes de claves y de elementos", () => {
  it("CANDADO: un `valor` con más claves que el tope se rechaza (RangeError de mensaje fijo)", () => {
    rechaza(origen({ ...COMISION, ...Object.fromEntries(Array.from({ length: 600 }, (_x, i) => [`k${i}`, "x"])) }));
  });
  it("CANDADO: un `valor` con un arreglo de más elementos que el tope se rechaza", () => {
    rechaza(origen({ ...COMISION, lista: Array.from({ length: 600 }, () => "x") }));
  });
});
