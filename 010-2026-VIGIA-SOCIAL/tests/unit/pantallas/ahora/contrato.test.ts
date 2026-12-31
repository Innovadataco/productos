/** El contrato es cerrado y de solo lectura. Lo comprueba `npm run typecheck`: aquí falla tsc, no vitest. */
import { expect, test } from "vitest";
import { DATOS_CALMA } from "@/app/vitrina/ejemplos.ficticio";
import type { DatosAhora, HorasDelDia, MensajeAgente } from "@/pantallas/contrato/ahora";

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
