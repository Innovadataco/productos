import { describe, expect, test } from "vitest";
import { huellaVenceEn, inicioDeVentana, venceEn } from "@/lectura/ventana";
import { AHORA, AJUSTES, DIA, HORA, hace } from "./apoyo/ajustes";

const mas = (fecha: Date, ms: number) => new Date(fecha.getTime() + ms);

describe("ventana y vencimientos", () => {
  test("la ventana empieza 7 días antes", () => {
    expect(inicioDeVentana(AHORA, AJUSTES)).toEqual(hace(7 * DIA));
  });

  test("el texto vence a las 72 horas de la primera lectura", () => {
    expect(venceEn(AHORA, AJUSTES)).toEqual(mas(AHORA, 72 * HORA));
  });

  test("la huella cubre la ventana más un día", () => {
    const creada = hace(HORA);
    expect(huellaVenceEn(creada, venceEn(AHORA, AJUSTES), AJUSTES)).toEqual(mas(creada, 8 * DIA));
  });

  test("y nunca termina antes de un día después del vencimiento", () => {
    const vence = venceEn(AHORA, AJUSTES);
    expect(huellaVenceEn(hace(6 * DIA), vence, AJUSTES)).toEqual(mas(vence, DIA));
  });
});
