/** El contrato es cerrado y de solo lectura. Lo comprueba `npm run typecheck`: aquí falla tsc, no vitest. */
import { expect, test } from "vitest";
import { DATOS_CALMA } from "@/app/vitrina/ejemplos.ficticio";
import type { DatosAhora, HorasDelDia, MensajeAgente, OpcionAgente } from "@/pantallas/contrato/ahora";

/** Verdadero solo si los dos tipos son el mismo: ni una clave de más ni una de menos. */
type Igual<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

test("no admite un nivel inventado, una escritura ni un día sin horas", () => {
  const copia: DatosAhora = structuredClone(DATOS_CALMA);
  // @ts-expect-error -- el nivel es «calma» o «alerta».
  const inventado: MensajeAgente = { ...copia.mensaje, nivel: "panico" };
  // @ts-expect-error -- las propiedades son de solo lectura.
  copia.mensaje.texto = "otro";
  // @ts-expect-error -- sin horas, el estado es «sin_datos».
  const vacias: HorasDelDia = [];

  expect([inventado, vacias]).toHaveLength(2);
});

test("el mensaje y la opción tienen exactamente sus claves: ni una más", () => {
  const mensaje: Igual<keyof MensajeAgente, "id" | "texto" | "nivel" | "opciones"> = true;
  const opcion: Igual<keyof OpcionAgente, "id" | "texto"> = true;

  expect([mensaje, opcion]).toEqual([true, true]);
});

test("el mensaje trae de cero a tres opciones", () => {
  const una: OpcionAgente = { id: "a", texto: "b" };
  const tres: MensajeAgente["opciones"] = [una, una, una];
  // @ts-expect-error -- cuatro no caben.
  const cuatro: MensajeAgente["opciones"] = [una, una, una, una];

  expect([tres.length, cuatro.length]).toEqual([3, 4]);
});
