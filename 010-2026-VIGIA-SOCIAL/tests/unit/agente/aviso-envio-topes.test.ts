import { expect, test } from "vitest";
import { leerTopes } from "@/agente/aviso-envio/topes";

const VARIABLES = [
  "VIGIA_AVISO_TOPE_ALERTA", "VIGIA_AVISO_TOPE_CORTE", "VIGIA_AVISO_TOTAL_ALERTA", "VIGIA_AVISO_TOTAL_CORTE",
  "VIGIA_AVISO_RESERVA_ALERTA",
];

test("sin variables, los del plan", () => {
  expect(leerTopes({})).toEqual({ alerta: 60, corte: 10, totalAlerta: 300, totalCorte: 100, reserva: 5 });
});

test("cada variable cambia el suyo, y admite 1 y 10000", () => {
  const entorno = Object.fromEntries(VARIABLES.map((v, i) => [v, String([1, 2, 10_000, 4, 3][i])]));
  expect(leerTopes(entorno)).toEqual({ alerta: 1, corte: 2, totalAlerta: 10_000, totalCorte: 4, reserva: 3 });
});

test.each(VARIABLES.flatMap((v) => ["0", "10001", "-1", "1.5", "1e3", "mucho", " 7"].map((valor) => [v, valor])))(
  "%s = «%s» no vale: dice cuál, sin el valor", (variable, valor) => {
    const leer = () => leerTopes({ [variable!]: valor });
    expect(leer).toThrow(variable);
    expect(leer).toThrow("entre 1 y 10000.");
    if (valor === "mucho") expect(leer).not.toThrow("mucho");
  });
