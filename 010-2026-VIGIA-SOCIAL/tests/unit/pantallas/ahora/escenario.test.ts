/** La vitrina solo admite los escenarios de la lista; cualquier otra cosa cae en calma. */
import { describe, expect, test } from "vitest";
import { NOMBRES_CASO, NOMBRES_ESCENARIO } from "@/app/vitrina/ejemplos.ficticio";
import { elegirEscenario } from "@/app/vitrina/escenario";

describe("elegirEscenario", () => {
  test.each(NOMBRES_ESCENARIO)("admite «%s»", (nombre) => {
    expect(elegirEscenario(nombre)).toBe(nombre);
  });

  test.each([undefined, "", "Alerta", "otro", "toString", "__proto__", "constructor", "<img src=x>"])(
    "un valor desconocido (%j) cae en calma",
    (valor) => {
      expect(elegirEscenario(valor)).toBe("calma");
    },
  );

  test.each([[["alerta", "alerta"]], [["alerta", "cargando"]], [[]]])("un valor repetido (%j) cae en calma", (valor) => {
    expect(elegirEscenario(valor)).toBe("calma");
  });
});

test.each(NOMBRES_CASO)("admite también el caso del contrato «%s»", (nombre) => {
  expect(elegirEscenario(nombre)).toBe(nombre);
});
