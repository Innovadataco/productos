/** R5: la pregunta escrita se recorta, se limita a 300 y vacía no se envía; el campo solo está si hay datos. */
import { describe, expect, test } from "vitest";
import { ESCENARIOS, type NombreEscenario } from "@/app/vitrina/ejemplos.ficticio";
import { LARGO_MAXIMO_PREGUNTA, limpiarTexto, normalizarPregunta } from "@/pantallas/ahora/pregunta";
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

describe("caracteres que no se ven", () => {
  test("los de control se cambian por un espacio", () => {
    expect(normalizarPregunta("uno\u0000dos\u0007tres\ncuatro\u007Fcinco\u0085seis")).toBe("uno dos tres cuatro cinco seis");
    expect(normalizarPregunta("\u0001\u0002")).toBeNull();
  });

  test.each([
    "\u061C",
    "\u200E",
    "\u200F",
    "\u202A",
    "\u202B",
    "\u202C",
    "\u202D",
    "\u202E",
    "\u2066",
    "\u2067",
    "\u2068",
    "\u2069",
  ])("se quita el bidireccional %j", (marca) => {
    expect(normalizarPregunta(`${marca}¿Qué ${marca}pasó?${marca}`)).toBe("¿Qué pasó?");
  });

  test("se limpia antes de recortar: no gastan sitio", () => {
    expect(normalizarPregunta(`${"\u202E".repeat(10)}${"a".repeat(300)}`)).toBe("a".repeat(300));
  });

  test.each(["\u200B", "\u200B\u200C\u200D\u2060", " \u200B \uFEFF\u00AD ", "\uFE0F\u3164"])(
    "sin nada visible (%j) no es una pregunta",
    (texto) => {
      expect(normalizarPregunta(texto)).toBeNull();
    },
  );

  test("si lo visible queda después del tope, tampoco", () => {
    expect(normalizarPregunta(`${"\uFE0F".repeat(300)}a`)).toBeNull();
  });

  test("no rompe los emojis unidos con U+200D", () => {
    const familia = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}";

    expect(normalizarPregunta(familia)).toBe(familia);
    expect(normalizarPregunta("\u2764\uFE0F")).toBe("\u2764\uFE0F");
  });
});

describe("limpiarTexto: la limpieza de caracteres, también para el texto del agente", () => {
  test("nada invisible pasa, salvo lo que arma letras y emojis", () => {
    const pasan: string[] = [];
    for (let codigo = 0; codigo <= 0x10ffff; codigo += 1) {
      if (codigo >= 0xd800 && codigo <= 0xdfff) continue;
      const caracter = String.fromCodePoint(codigo);
      // Lo que aún no está asignado puede cambiar con la versión de Unicode de cada motor.
      if (!/\p{Default_Ignorable_Code_Point}/u.test(caracter) || /\p{Cn}/u.test(caracter)) continue;
      if (limpiarTexto(`a${caracter}b`) !== "ab") pasan.push(codigo.toString(16));
    }

    expect(pasan).toEqual(["200c", "200d", "fe0f"]);
    expect(limpiarTexto("❤️")).toBe("❤️");
  });

  test.each(["\u200B", "\u2060", "\uFEFF", "\u{E0000}", "\u{E0041}", "\u{E007F}"])("quita %j", (marca) => {
    expect(limpiarTexto(`ho${marca}la`)).toBe("hola");
  });

  test.each(["\u2028", "\u2029"])("cambia el separador %j por un espacio", (separador) => {
    expect(limpiarTexto(`uno${separador}dos`)).toBe("uno dos");
  });

  test("las etiquetas de una bandera regional se quedan, y las que no son de bandera se van", () => {
    const inglaterra = "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}";
    const oculto = "\u{E0069}\u{E0067}\u{E006E}\u{E006F}\u{E0072}\u{E0065}".repeat(3);

    expect(limpiarTexto(`${inglaterra} y ${inglaterra}`)).toBe(`${inglaterra} y ${inglaterra}`);
    expect(limpiarTexto(`${inglaterra}${oculto}`)).toBe(inglaterra);
    expect(limpiarTexto(`\u{1F3F4}${oculto}`)).toBe("\u{1F3F4}");
  });

  test("repara los sustitutos sueltos", () => {
    expect(limpiarTexto("a\uD800b\uDC00c")).toBe("a\uFFFDb\uFFFDc");
  });

  test("no tiene tope ni recorta: eso es solo de la pregunta", () => {
    const largo = `  ${"a".repeat(1000)}\u200D `;

    expect(limpiarTexto(largo)).toBe(largo);
  });
});

describe("el tope de la pregunta y lo invisible", () => {
  test("el corte a 300 no deja un U+200D colgando", () => {
    expect(normalizarPregunta(`${"a".repeat(299)}\u200Db`)).toBe("a".repeat(299));
    expect(normalizarPregunta(`${"a".repeat(296)}\u{1F468}\u200D\u{1F469}`)).toBe(`${"a".repeat(296)}\u{1F468}`);
    expect(normalizarPregunta(`${"a".repeat(298)} \u200Db`)).toBe("a".repeat(298));
  });

  test("un formato que solo \\p{Cf} cubre (U+FFF9) no es una pregunta", () => {
    expect(normalizarPregunta("\uFFF9")).toBeNull();
  });
});

describe("campo de pregunta", () => {
  test("tiene etiqueta, tope de 300 y botón «Enviar» dentro de un formulario", () => {
    const html = pintar(ESCENARIOS.calma, true);
    const id = /<label[^>]*for="([^"]+)"[^>]*>Pregúntele lo que quiera<\/label>/.exec(html)?.[1];

    expect(id).toBeDefined();
    expect(html).toMatch(/<form[\s\S]*<input[\s\S]*<\/form>/);
    expect(html).toContain(`id="${id}"`);
    expect(html).toContain('maxLength="300"');
    expect(html).toContain('placeholder="Pregúntele lo que quiera"');
  });

  test("«Enviar» es un botón con nombre y una flecha que no se anuncia", () => {
    const html = pintar(ESCENARIOS.calma, true);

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
    expect(pintar(ESCENARIOS[nombre], true).includes("<input")).toBe(hay);
  });

  test("mientras piensa queda de solo lectura y no se deshabilita", () => {
    const html = pintar(ESCENARIOS.pensando, true);

    expect(html).toContain("readOnly");
    expect(html).toMatch(/<button type="submit"[^>]*aria-disabled="true"/);
    expect(html).not.toMatch(/<input[^>]*\sdisabled/);
  });

  test("desde el servidor «Enviar» sale inactivo, para que Enter no recargue la página", () => {
    expect(pintar(ESCENARIOS.calma, true)).toMatch(/<button type="submit"[^>]*\sdisabled=""/);
  });

  test("sin pensar se puede escribir", () => {
    expect(pintar(ESCENARIOS.calma, true)).not.toContain("readOnly");
  });
});
