/** R1: el estado «listo» se ve completo y el nivel se lee en texto, no solo por el color. */
import { describe, expect, test } from "vitest";
import { DATOS_ALERTA, DATOS_CALMA } from "@/app/vitrina/ejemplos.ficticio";
import { pintar } from "./apoyo";

const literal = (texto: string) => texto.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

describe("pantalla «Ahora» lista", () => {
  test("en calma trae el título, el mensaje, su nivel en texto y las opciones como botones", () => {
    const html = pintar({ tipo: "listo", datos: DATOS_CALMA });

    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
    expect(html).toContain(DATOS_CALMA.mensaje.texto);
    expect(html).toContain("En calma");
    for (const opcion of DATOS_CALMA.mensaje.opciones) {
      expect(html).toMatch(new RegExp(`<button type="button"[^>]*>${literal(opcion.texto)}</button>`));
    }
  });

  test("en alerta lo dice con palabras", () => {
    const html = pintar({ tipo: "listo", datos: DATOS_ALERTA });

    expect(html).toContain("En alerta");
    expect(html).not.toContain("En calma");
  });

  test("el mensaje es una región viva que puede recibir el foco", () => {
    const html = pintar({ tipo: "listo", datos: DATOS_CALMA });

    expect(html).toMatch(/<div[^>]*tabindex="-1"[^>]*aria-live="polite"|<div[^>]*aria-live="polite"[^>]*tabindex="-1"/);
  });

  test("muestra el nivel del mensaje actual, no el de la última hora", () => {
    const datos = { ...DATOS_CALMA, horas: DATOS_ALERTA.horas };

    const html = pintar({ tipo: "listo", datos });

    expect(html).toContain("En calma");
    expect(html).not.toContain("En alerta");
  });

  test("sin opciones no deja un grupo de botones vacío", () => {
    const datos = { ...DATOS_CALMA, mensaje: { ...DATOS_CALMA.mensaje, opciones: [] } };

    const html = pintar({ tipo: "listo", datos });

    expect(html).not.toContain("<ul");
  });
});
