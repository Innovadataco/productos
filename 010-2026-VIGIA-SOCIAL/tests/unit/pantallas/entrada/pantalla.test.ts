/** E3: el marcado de las primeras pantallas. */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import type { EstadoEntrada } from "@/pantallas/entrada/contrato";
import { PantallaEntrada } from "@/pantallas/entrada/PantallaEntrada";

const acciones = {
  onRegistrar: vi.fn(),
  onEntrar: vi.fn(),
  onContinuar: vi.fn(),
  onReintentar: vi.fn(),
  onIr: vi.fn(),
};

const html = (estado: EstadoEntrada) =>
  renderToStaticMarkup(createElement(PantallaEntrada, { estado, equipo: "celular", ...acciones }));

const textos = (marcado: string, etiqueta: string) =>
  [...marcado.matchAll(new RegExp(`<${etiqueta}[^>]*>([^<]*)</${etiqueta}>`, "g"))].map((m) => m[1]);

describe.each([
  [
    "primera",
    "Hola. Soy Vigía. Cuido lo que dicen de usted.",
    "Para entrar solo necesita su cara o su huella. Sin claves.",
    ["Registrar este celular", "¿Qué guarda Vigía?"],
  ],
  [
    "que_guarda",
    "Su cara y su huella no salen de su celular.",
    "Vigía guarda una llave que solo sirve con este celular y con usted. No recibe ninguna foto ni huella.",
    ["Registrar este celular", "Volver"],
  ],
] as const)("pantalla %s", (tipo, titulo, texto, botones) => {
  const completo = html({ tipo, esperando: false });
  /** Sin el botón de pausa, que no es de esta pantalla (boton-pausa.test.ts). */
  const marcado = completo.replace(/<button[^>]*data-pausa[\s\S]*?<\/button>/, "");

  test("tiene un solo título, que puede recibir el foco y lleva su texto como descripción", () => {
    expect(textos(marcado, "h1")).toEqual([titulo]);
    const descripcion = /<h1[^>]*aria-describedby="([^"]+)"/.exec(marcado)?.[1];
    expect(marcado).toMatch(/<h1[^>]*tabindex="-1"/);
    expect(marcado).toContain(`<p id="${descripcion}"`);
    expect(textos(marcado, "p")).toEqual([texto]);
  });

  test("sus botones son literales y el lienzo está oculto al lector de pantalla", () => {
    expect(completo).toContain('aria-label="Pausar animación"');
    expect(textos(marcado, "button")).toEqual(botones);
    expect(marcado.match(/type="button"/g)).toHaveLength(botones.length);
    expect(marcado).toMatch(/<canvas aria-hidden="true"/);
  });
});

describe("sin texto de apoyo", () => {
  test("no deja un párrafo vacío ni una descripción colgando", () => {
    const marcado = html({ tipo: "entrar", esperando: false });

    expect(marcado).not.toMatch(/<p[\s>]/);
    expect(marcado).not.toContain("aria-describedby");
  });
});

describe("política de contenido", () => {
  test("fuera del lienzo de la esfera no hay ningún atributo style", () => {
    const sinLienzo = html({ tipo: "entrar", esperando: true }).replace(/<canvas[^>]*><\/canvas>/, "");

    expect(sinLienzo).not.toContain("style=");
  });
});
