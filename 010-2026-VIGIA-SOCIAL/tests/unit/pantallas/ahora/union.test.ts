/** La pantalla le entrega a la esfera el estado que calcula la vista. */
import { createElement } from "react";
import { describe, expect, test, vi } from "vitest";
import { ESCENARIOS, type NombreEscenario } from "@/app/vitrina/ejemplos.ficticio";
import type { EstadoEsfera } from "@/pantallas/esfera/tipos";
import { pintar } from "./apoyo";

// El lienzo real no dice en el HTML en qué estado está: se cambia por uno que sí.
vi.mock("@/pantallas/esfera/Esfera", () => ({
  Esfera: ({ estado }: { readonly estado: string }) => createElement("canvas", { "data-esfera": estado }),
}));

describe("esfera en la pantalla", () => {
  test.each<[NombreEscenario, EstadoEsfera]>([
    ["calma", "calma"],
    ["alerta", "alerta"],
    ["pensando", "pensando"],
    ["cargando", "pensando"],
    ["sin-datos", "calma"],
    ["error-carga", "calma"],
    ["error-pregunta", "alerta"],
    ["actualizando", "alerta"],
    ["error-actualizar", "alerta"],
  ])("en %s recibe «%s», y hay una sola", (nombre, estado) => {
    const html = pintar(ESCENARIOS[nombre]);

    expect(html.match(/data-esfera="[^"]*"/g)).toEqual([`data-esfera="${estado}"`]);
  });
});
