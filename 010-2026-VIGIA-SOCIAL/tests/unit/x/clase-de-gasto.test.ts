/** Cada lectura de X declara contra qué tope reserva. */
import { describe, expect, test } from "vitest";
import type { ClaseDeGasto } from "@/x/contador";
import { conversacion, leerPerfilDe, menciones, publicacionesPropias, quienEntro } from "@/x/leer";
import type { Lector } from "@/x/lectura";
import { montarLector } from "./apoyo/leer-montaje";

const casos: [string, ClaseDeGasto, (l: Lector) => unknown][] = [
  ["publicacionesPropias", "propio", (l) => publicacionesPropias(l, "200").next()],
  ["menciones", "menciones", (l) => menciones(l, "200").next()],
  ["quienEntro", "propio", (l) => quienEntro(l)],
  ["leerPerfilDe", "menciones", (l) => leerPerfilDe(l, "300", "menciones")],
  ["conversacion", "propio", (l) => conversacion(l, "7", "reciente", "propio").next()],
];

describe("clase de gasto de cada lectura", () => {
  test.each(casos)("%s reserva como «%s»", async (_nombre, clase, leer) => {
    const m = montarLector([], { cuentaPropia: { id: "200" } });
    await Promise.resolve(leer(m.lector)).catch(() => {});
    // Sin respuesta que dar, se reintenta y cada intento reserva: todos tienen que llevar la misma clase.
    expect([...new Set(m.apuntes.map((a) => a.clase))]).toEqual([clase]);
  });
});
