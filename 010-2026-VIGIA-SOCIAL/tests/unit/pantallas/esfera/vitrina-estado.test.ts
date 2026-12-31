import { describe, expect, test } from "vitest";
import { estadoDeVitrina, quietaDeVitrina } from "@/app/vitrina/esfera/estado-de-vitrina";
import { ESTADOS_ESFERA } from "@/pantallas/esfera/tipos";

describe("estado que pide la vitrina de la esfera", () => {
  test("la lista de estados de la esfera es cerrada", () => {
    expect(ESTADOS_ESFERA).toEqual(["calma", "alerta", "pensando"]);
  });

  test("solo «quieta=1», una vez, deja la esfera quieta", () => {
    expect(quietaDeVitrina("1")).toBe(true);
    for (const valor of [undefined, "", "0", "true", "si", ["1"], ["1", "1"]]) expect(quietaDeVitrina(valor)).toBe(false);
  });

  test.each(["calma", "alerta", "pensando"] as const)("acepta %s", (estado) => {
    expect(estadoDeVitrina(estado)).toBe(estado);
  });

  test.each([undefined, "", "Alerta", " alerta", "panico", "constructor", "<script>"])("%j cae en calma", (valor) => {
    expect(estadoDeVitrina(valor)).toBe("calma");
  });

  test.each([[["alerta", "alerta"]], [["pensando", "calma"]], [["alerta"]], [[]]])(
    "un parámetro repetido (%j) cae en calma",
    (valor) => {
      expect(estadoDeVitrina(valor)).toBe("calma");
    },
  );
});
