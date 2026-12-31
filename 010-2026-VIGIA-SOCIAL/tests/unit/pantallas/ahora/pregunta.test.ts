/** R5: la pregunta escrita se recorta, se limita a 300 y vacía no se envía; el campo solo está si hay datos. */
import { describe, expect, test } from "vitest";
import { ESCENARIOS, type NombreEscenario } from "@/app/vitrina/ejemplos.ficticio";
import { LARGO_MAXIMO_PREGUNTA, normalizarPregunta } from "@/pantallas/ahora/pregunta";
import { pintar } from "./apoyo";

describe("normalizarPregunta", () => {
  test.each(["", "   ", "\n\t ", "\u00a0\u2003"])("vacía o solo espacios (%j) no es una pregunta", (texto) => {
    expect(normalizarPregunta(texto)).toBeNull();
  });

  test("recorta los espacios de los extremos", () => {
    expect(normalizarPregunta("  ¿Qué pasó? \n")).toBe("¿Qué pasó?");
  });

  test("300 caracteres pasan y 301 se cortan a 300", () => {
    expect(LARGO_MAXIMO_PREGUNTA).toBe(300);
    expect(normalizarPregunta("a".repeat(300))).toBe("a".repeat(300));
    expect(normalizarPregunta("a".repeat(301))).toBe("a".repeat(300));
    expect(normalizarPregunta("a".repeat(20_000))).toHaveLength(300);
  });

  test("recorta antes de contar y no deja un espacio al cortar", () => {
    expect(normalizarPregunta(`   ${"a".repeat(300)}`)).toBe("a".repeat(300));
    expect(normalizarPregunta(`${"a".repeat(299)} b`)).toBe("a".repeat(299));
  });

  test("no parte un emoji al cortar", () => {
    expect(normalizarPregunta(`${"a".repeat(299)}😀`)).toBe("a".repeat(299));
    expect(normalizarPregunta(`${"a".repeat(298)}😀`)).toBe(`${"a".repeat(298)}😀`);
  });

  test("deja intactos tildes, comillas y signos", () => {
    const texto = "¿Cómo está «el niño»? '; DROP <b> & 😀";

    expect(normalizarPregunta(texto)).toBe(texto);
  });
});

describe("campo de pregunta", () => {
  test("tiene etiqueta, tope de 300 y botón «Enviar» dentro de un formulario", () => {
    const html = pintar(ESCENARIOS.calma);
    const id = /<label[^>]*for="([^"]+)"[^>]*>Pregúntele lo que quiera<\/label>/.exec(html)?.[1];

    expect(id).toBeDefined();
    expect(html).toMatch(/<form[\s\S]*<input[\s\S]*<\/form>/);
    expect(html).toContain(`id="${id}"`);
    expect(html).toContain('maxLength="300"');
    expect(html).toContain('placeholder="Pregúntele lo que quiera"');
  });

  test("«Enviar» es un botón con nombre y una flecha que no se anuncia", () => {
    const html = pintar(ESCENARIOS.calma);

    expect(html).toMatch(/<button type="submit"[^>]*aria-label="Enviar"[^>]*><svg[^>]*aria-hidden="true"/);
  });

  test.each<[NombreEscenario, boolean]>([
    ["calma", true],
    ["alerta", true],
    ["pensando", true],
    ["error-pregunta", true],
    ["cargando", false],
    ["sin-datos", false],
    ["error-carga", false],
    ["actualizando", true],
    ["error-actualizar", true],
  ])("en %s, hay campo: %s", (nombre, hay) => {
    expect(pintar(ESCENARIOS[nombre]).includes("<input")).toBe(hay);
  });

  test("mientras piensa queda de solo lectura y no se deshabilita", () => {
    const html = pintar(ESCENARIOS.pensando);

    expect(html).toContain("readOnly");
    expect(html).toMatch(/<button type="submit"[^>]*aria-disabled="true"/);
    expect(html).not.toMatch(/<input[^>]*\sdisabled/);
  });

  test("desde el servidor «Enviar» sale inactivo, para que Enter no recargue la página", () => {
    expect(pintar(ESCENARIOS.calma)).toMatch(/<button type="submit"[^>]*\sdisabled=""/);
  });

  test("sin pensar se puede escribir", () => {
    expect(pintar(ESCENARIOS.calma)).not.toContain("readOnly");
  });
});
