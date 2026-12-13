// D-039 fase 2 (Rojo 1 + G3) · `recibidas`: lo que el dueño escribió, también en una punta IGNORADA, sin controles y con tope de 32 puntos de código por valor.
// Si algo se recorta, la fila lo dice con `recortadas` (las claves recortadas); sin recorte, la marca no existe (las filas v2 y v3 viejas no la traen y siguen pasando `armarFila`).
// Datos inventados.
import { describe, expect, it } from "vitest";
import { leerPedidoSimulacion } from "@/operar/pantalla/entrada";
import { recibidasDe, TOPE_VALOR_RECIBIDO } from "@/operar/guardadas/recibidas";
import { armarFila } from "@/operar/guardadas/fila";
import { huellaSimulacion } from "@/operar/guardadas/huella";
import type { EntradasGuardadas } from "@/operar/guardadas/tipos";
import { entradasFicticias, partesFicticias } from "./apoyo/fila.ficticio";

const BASE = { instrumentoId: "ficticia-a", lado: "COMPRAR", cantidad: "100", precioLimite: "1.500,5", comisionista: "TRII", saldoComisionista: "", precioActual: "" };
const pedidoCon = (punta: Record<string, string> | null) => {
  const l = leerPedidoSimulacion({ ...BASE, ...(punta ?? {}) });
  if (l === null || !l.ok) throw new Error("pedido");
  return l.valor;
};
const MALA = { puntaCompra: "abc", puntaVenta: "1.305", puntaHora: "" };

describe("recibidasDe · la punta ignorada guarda lo escrito", () => {
  it("el tope es de 32 puntos de código (el de los lectores de la punta)", () => {
    expect(TOPE_VALOR_RECIBIDO).toBe(32);
  });
  it("con la punta ignorada se guardan las tres claves tal como las escribió (la compra mal escrita incluida)", () => {
    const { recibidas, recortadas } = recibidasDe(pedidoCon(MALA));
    expect(recibidas).toMatchObject({ puntaCompra: "abc", puntaVenta: "1.305", puntaHora: "" });
    expect(recortadas).toEqual([]);
  });
  it("con la punta bien leída, lo recibido es lo de siempre", () => {
    const { recibidas, recortadas } = recibidasDe(pedidoCon({ puntaCompra: "1.295", puntaVenta: "1.305", puntaHora: "10:35" }));
    expect(recibidas).toMatchObject({ puntaCompra: "1.295", puntaVenta: "1.305", puntaHora: "10:35" });
    expect(recortadas).toEqual([]);
  });
  it("sin punta no hay claves de punta ni marca", () => {
    const { recibidas, recortadas } = recibidasDe(pedidoCon(null));
    expect(Object.keys(recibidas).sort()).toEqual(Object.keys(BASE).sort());
    expect(recortadas).toEqual([]);
  });
});

describe("recibidasDe · el tope de 32 puntos de código y su marca", () => {
  it("1.000 caracteres quedan en 32, con la marca de esa clave", () => {
    const { recibidas, recortadas } = recibidasDe(pedidoCon({ puntaCompra: "1.295", puntaVenta: "1.305", puntaHora: "x".repeat(1000) }));
    expect(recibidas.puntaHora).toBe("x".repeat(32));
    expect(recortadas).toEqual(["puntaHora"]);
  });
  it("32 exactos pasan enteros y sin marca", () => {
    const { recibidas, recortadas } = recibidasDe(pedidoCon({ puntaCompra: "1.295", puntaVenta: "1.305", puntaHora: "y".repeat(32) }));
    expect(recibidas.puntaHora).toBe("y".repeat(32));
    expect(recortadas).toEqual([]);
  });
  it("33 caracteres: queda en 32 y con marca (el borde)", () => {
    const { recibidas, recortadas } = recibidasDe(pedidoCon({ puntaCompra: "1.295", puntaVenta: "1.305", puntaHora: "y".repeat(33) }));
    expect(Array.from(recibidas.puntaHora!)).toHaveLength(32);
    expect(recortadas).toEqual(["puntaHora"]);
  });
  it("si tras quitar los controles quedan 32 o menos, no hay marca (la marca mide lo que queda, no lo que llegó)", () => {
    const { recibidas, recortadas } = recibidasDe(pedidoCon({ puntaCompra: "1.295", puntaVenta: "1.305", puntaHora: `${"w".repeat(32)}\u0007\u202E\u200B` }));
    expect(recibidas.puntaHora).toBe("w".repeat(32));
    expect(recortadas).toEqual([]);
  });
  it("los controles y las marcas de dirección salen y el resto se corta a 32", () => {
    const { recibidas, recortadas } = recibidasDe(pedidoCon({ puntaCompra: `a\u0007b\u202Ec\u200B${"q".repeat(100)}`, puntaVenta: "1.305", puntaHora: "" }));
    expect(recibidas.puntaCompra).toBe(`abc${"q".repeat(29)}`);
    expect(recortadas).toEqual(["puntaCompra"]);
  });
  it("cuenta puntos de código, no unidades UTF-16: 40 emojis quedan en 32 emojis, sin partir ninguno", () => {
    const { recibidas, recortadas } = recibidasDe(pedidoCon({ puntaCompra: "😀".repeat(40), puntaVenta: "1.305", puntaHora: "" }));
    expect(recibidas.puntaCompra).toBe("😀".repeat(32));
    expect(recibidas.puntaCompra!.isWellFormed()).toBe(true);
    expect(recortadas).toEqual(["puntaCompra"]);
  });
  it("un sustituto suelto sale bien formado (U+FFFD) y no rompe el guardado", () => {
    const { recibidas } = recibidasDe(pedidoCon({ puntaCompra: "a\uD800b", puntaVenta: "1.305", puntaHora: "" }));
    expect(recibidas.puntaCompra).toBe("a�b");
    expect(recibidas.puntaCompra!.isWellFormed()).toBe(true);
  });
  it("varias claves largas: la marca las nombra a todas, en el orden del pedido", () => {
    const { recortadas } = recibidasDe(pedidoCon({ puntaCompra: "a".repeat(50), puntaVenta: "b".repeat(50), puntaHora: "c".repeat(50) }));
    expect(recortadas).toEqual(["puntaCompra", "puntaVenta", "puntaHora"]);
  });
});

describe("en la fila · `entradas.recortadas`", () => {
  const entradasCon = (punta: Record<string, string>): EntradasGuardadas => {
    const { recibidas, recortadas } = recibidasDe(pedidoCon(punta));
    return { ...entradasFicticias(), recibidas, ...(recortadas.length === 0 ? {} : { recortadas }) };
  };
  const filaCon = (entradas: EntradasGuardadas) => armarFila({ ...partesFicticias(), entradas });

  it("la fila con una punta ignorada y un valor de 1.000 caracteres pasa `armarFila` y guarda 32 y la marca (sin el corte, el valor de 256+ la tumbaría)", () => {
    const f = filaCon(entradasCon({ puntaCompra: "1.295", puntaVenta: "1.305", puntaHora: "x".repeat(1000) }));
    expect(f.entradas.recibidas.puntaHora).toBe("x".repeat(32));
    expect(f.entradas.recortadas).toEqual(["puntaHora"]);
  });
  it("sin recorte, la fila no trae la clave `recortadas`: es idéntica en forma (y en huella) a la de antes", () => {
    const sin = filaCon(entradasCon(MALA));
    expect("recortadas" in sin.entradas).toBe(false);
    const base = partesFicticias();
    const f0 = armarFila(base);
    expect(f0.huella).toBe(huellaSimulacion({ formato: f0.formato, entradas: f0.entradas, precio: f0.precio, versiones: f0.versiones }));
    expect("recortadas" in f0.entradas).toBe(false);
  });
  it("una fila vieja (sin la clave) sigue pasando `armarFila` con la misma huella", () => {
    const antes = armarFila(partesFicticias());
    const otra = armarFila(partesFicticias());
    expect(otra.huella).toBe(antes.huella);
  });
  it("la marca cambia la huella: dos simulaciones iguales, una con la punta recortada, no comparten huella", () => {
    const larga = filaCon({ ...entradasFicticias(), recibidas: { ...entradasFicticias().recibidas, puntaHora: "x".repeat(32) }, recortadas: ["puntaHora"] });
    const justa = filaCon({ ...entradasFicticias(), recibidas: { ...entradasFicticias().recibidas, puntaHora: "x".repeat(32) } });
    expect(larga.huella).not.toBe(justa.huella);
  });
  it.each([
    ["una clave que no está en recibidas", { recortadas: ["puntaHora"] }],
    ["una lista vacía (sin recorte no hay marca)", { recortadas: [] as string[] }],
    ["una clave repetida", { recortadas: ["puntaCompra", "puntaCompra"] }],
    ["un valor que no es texto", { recortadas: [3] }],
    ["no es una lista", { recortadas: "puntaCompra" }],
  ])("`armarFila` rechaza %s", (_n, extra) => {
    const e = { ...entradasFicticias(), recibidas: { ...entradasFicticias().recibidas, puntaCompra: "x".repeat(32) }, ...extra } as unknown as EntradasGuardadas;
    expect(() => filaCon(e)).toThrow(/Simulación guardada inválida \(FORMA en entradas/);
  });
  it("`armarFila` rechaza una marca sobre un valor que no tiene 32 puntos de código (la marca no puede mentir)", () => {
    const e = { ...entradasFicticias(), recibidas: { ...entradasFicticias().recibidas, puntaCompra: "corto" }, recortadas: ["puntaCompra"] } as EntradasGuardadas;
    expect(() => filaCon(e)).toThrow(/FORMA en entradas/);
  });
});

describe("recibidasDe · una clave AJENA se descarta antes de medir (lista blanca del pedido, ronda 2)", () => {
  // Por HTTP no se alcanza (`objetoConClaves` rechaza el cuerpo con una clave de más); aquí se arma el pedido a mano.
  const conAjena = (clave: string, valor: string) => {
    const p = pedidoCon(null);
    return { ...p, crudo: { ...p.crudo, [clave]: valor } };
  };
  const LARGA = "claveAjena" + "x".repeat(30);
  it("una clave ajena de más de 32 caracteres, con un valor de más de 32, no queda en `recibidas` ni en `recortadas`", () => {
    const { recibidas, recortadas } = recibidasDe(conAjena(LARGA, "y".repeat(40)));
    expect(LARGA.length).toBeGreaterThan(32);
    expect(Object.keys(recibidas)).not.toContain(LARGA);
    expect(recortadas).toEqual([]);
  });
  it("la fila se arma (no lanza) y no trae la clave ajena, ni en `recibidas` ni en `recortadas`", () => {
    const { recibidas, recortadas } = recibidasDe(conAjena(LARGA, "y".repeat(40)));
    const p = partesFicticias();
    const entradas = { ...p.entradas, recibidas, ...(recortadas.length === 0 ? {} : { recortadas }) };
    const fila = armarFila({ ...p, entradas });
    expect(JSON.stringify(fila.entradas)).not.toContain("claveAjena");
  });
  it("una ajena CORTA tampoco pasa; las siete del formulario y las de la punta y Yahoo sí", () => {
    expect(Object.keys(recibidasDe(conAjena("ajena", "1")).recibidas)).not.toContain("ajena");
    expect(Object.keys(recibidasDe(pedidoCon(MALA)).recibidas)).toEqual(expect.arrayContaining(["instrumentoId", "puntaCompra", "puntaVenta", "puntaHora"]));
  });
  it("una clave ajena con controles o sustitutos sueltos en el nombre también se descarta (no se limpia para dejarla pasar)", () => {
    const { recibidas } = recibidasDe(conAjena("cantidad​\uD800", "7"));
    expect(Object.keys(recibidas).filter((k) => k.startsWith("cantidad"))).toEqual(["cantidad"]);
  });
});
