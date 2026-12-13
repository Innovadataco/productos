// E2' · segunda ronda · #10 · UNA lista de las versiones del veredicto que traen señales (versiones-con-senales.ts). ROJO primero: con la lista cambiada, la lectura la sigue (no un literal «veredicto-v5»).
import { describe, expect, it, vi } from "vitest";

vi.mock("@/operar/guardadas/versiones-con-senales", async (importarOriginal) => ({
  ...(await importarOriginal<object>()),
  VEREDICTOS_CON_SENALES: ["veredicto-v9"],
  traeSenales: (v: unknown) => v === "veredicto-v9",
  // E3' T5a: la lectura exige la versión de señales del mapa (la v9 de la fixture lleva «senales-v1», sin `umbrales`).
  senalesDeVeredicto: (v: unknown) => (v === "veredicto-v9" ? "senales-v1" : undefined),
  traeUmbrales: () => false,
}));

import { leerFilaGuardada } from "@/operar/guardadas/senales-guardadas";
import { filaConSenales } from "./apoyo/fila-v5.ficticio";

describe("#10 · la lectura y la validación usan la lista de versiones con señales", () => {
  it("con «veredicto-v9» en la lista, una fila v9 con señales se lee con sus 6 señales", () => {
    const r = leerFilaGuardada(filaConSenales("veredicto-v9"));
    expect(r.senales.tipo).toBe("CON_SENALES");
    if (r.senales.tipo === "CON_SENALES") expect(r.senales.lista).toHaveLength(6);
  });
  it("con la lista cambiada, la v5 ya no se reconoce como con señales: trae claves de más y se rechaza", () => {
    expect(() => leerFilaGuardada(filaConSenales("veredicto-v5"))).toThrow(/./);
  });
});
