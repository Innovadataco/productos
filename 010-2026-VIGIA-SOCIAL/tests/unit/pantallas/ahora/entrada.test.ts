/** La frase entra con suavidad una vez por mensaje: su clave solo cambia cuando cambia el mensaje. */
import { Children, isValidElement, type ReactElement } from "react";
import { describe, expect, test } from "vitest";
import { DATOS_ALERTA, DATOS_CALMA, ESCENARIOS, NOMBRES_ESCENARIO } from "@/app/vitrina/ejemplos.ficticio";
import { LoQueDice } from "@/pantallas/ahora/LoQueDice";
import { calcularVista } from "@/pantallas/ahora/vista";
import type { EstadoAhora } from "@/pantallas/contrato/ahora";

/** La clave con la que React decide si la frase es la misma de antes o una nueva que debe entrar. */
function claveDeLaFrase(estado: EstadoAhora): string | null {
  const vista = calcularVista(estado);
  const region = LoQueDice({ vista }) as ReactElement<{ children: React.ReactNode }>;
  const frase = Children.toArray(region.props.children)
    .filter((hijo): hijo is ReactElement<{ children: unknown }> => isValidElement(hijo))
    .find((hijo) => hijo.props.children === vista.frase);
  return frase?.key ?? null;
}

const listo: EstadoAhora = { tipo: "listo", datos: DATOS_ALERTA };

describe("entrada de la frase", () => {
  test.each(["pensando", "error-pregunta"] as const)("pasar de «listo» a «%s» no la repite", (nombre) => {
    expect(claveDeLaFrase(listo)).toContain(DATOS_ALERTA.mensaje.id);
    expect(claveDeLaFrase(ESCENARIOS[nombre])).toBe(claveDeLaFrase(listo));
  });

  test("un mensaje nuevo entra, aunque diga lo mismo", () => {
    const otro = { ...DATOS_ALERTA, mensaje: { ...DATOS_ALERTA.mensaje, id: "m-otro" } };

    expect(claveDeLaFrase({ tipo: "listo", datos: otro })).not.toBe(claveDeLaFrase(listo));
    expect(claveDeLaFrase({ tipo: "listo", datos: DATOS_CALMA })).not.toBe(claveDeLaFrase(listo));
  });

  test("cada texto propio también entra, y ninguno se confunde con un mensaje", () => {
    const sinMensaje = NOMBRES_ESCENARIO.filter((n) => ["cargando", "sin-datos", "error-carga"].includes(n));
    const claves = sinMensaje.map((n) => claveDeLaFrase(ESCENARIOS[n]));
    const comoElEstado = { ...DATOS_CALMA, mensaje: { ...DATOS_CALMA.mensaje, id: "cargando" } };

    expect(new Set([...claves, claveDeLaFrase({ tipo: "listo", datos: comoElEstado })]).size).toBe(4);
    expect(claves).not.toContain(null);
  });
});
