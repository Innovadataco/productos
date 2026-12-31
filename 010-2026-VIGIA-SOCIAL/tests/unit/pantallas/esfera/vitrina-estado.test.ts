import { describe, expect, test } from "vitest";
import { estadoDeVitrina } from "@/app/vitrina/esfera/estado-de-vitrina";

describe("estado que pide la vitrina de la esfera", () => {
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
