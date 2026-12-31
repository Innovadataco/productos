/** En el servidor no hay ventana: la pantalla sale pintada y no pide nada. */
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { DATOS_ALERTA } from "@/app/vitrina/ejemplos.ficticio";
import { AhoraConectada } from "@/conexion/ahora/AhoraConectada";

test.each([
  ["con datos", { tipo: "datos", datos: DATOS_ALERTA } as const, DATOS_ALERTA.mensaje.texto],
  ["si no pudo leer", null, "No pude cargar la información."],
])("%s", (_, inicial, texto) => {
  const pedir = vi.spyOn(globalThis, "fetch");

  const html = renderToString(createElement(AhoraConectada, { inicial }));

  expect(html).toContain(texto);
  expect(html).toContain("Salir");
  expect(pedir).not.toHaveBeenCalled();
});
