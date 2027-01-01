/** Lo del CSS que se puede comprobar sin navegador: medidas, contraste, entrada y «reducir movimiento». */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { ESCENARIOS } from "@/app/vitrina/ejemplos.ficticio";
import estilos from "@/pantallas/ahora/ahora.module.css";
import { PantallaEntrada } from "@/pantallas/entrada/PantallaEntrada";
import { pintar } from "./apoyo";

const nada = () => undefined;

const RUTA = fileURLToPath(new URL("../../../../src/pantallas/ahora/ahora.module.css", import.meta.url));
const CSS = readFileSync(RUTA, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** Las declaraciones de la regla cuyo selector es exactamente ese. */
function regla(selector: string): string {
  const reglas = [...CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
  return reglas.find(([, nombre]) => nombre?.trim() === selector)?.[2] ?? "";
}

const valor = (selector: string, propiedad: string) =>
  new RegExp(`(?:^|;)\\s*${propiedad}:\\s*([^;]+)`).exec(regla(selector))?.[1]?.trim();

type Color = readonly [number, number, number, number];

function color(hex: string): Color {
  const [r = 0, g = 0, b = 0, a = 255] = (hex.slice(1).match(/../g) ?? []).map((par) => Number.parseInt(par, 16));
  return [r, g, b, a / 255];
}

function luminancia(canales: readonly number[]): number {
  const [r = 0, g = 0, b = 0] = canales.map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contraste(texto: string, fondo: string): number {
  const [delante, detras] = [color(texto), color(fondo)];
  const mezcla = [0, 1, 2].map((i) => delante[i]! * delante[3] + detras[i]! * (1 - delante[3]));
  const [claro, oscuro] = [luminancia(mezcla), luminancia(detras.slice(0, 3))].sort((a, b) => b - a);
  return (claro! + 0.05) / (oscuro! + 0.05);
}

describe("campo en píldora", () => {
  test("mide 52 px, ocupa todo el ancho y el botón redondo de 44 px va adentro a la derecha", () => {
    expect(valor(".campo", "min-height")).toBe("3.25rem");
    expect(valor(".campo", "width")).toBe("100%");
    expect(valor(".campo", "border-radius")).toBe("999px");
    expect(valor(".enviar", "position")).toBe("absolute");
    expect(valor(".enviar", "right")).toBe("0.25rem");
    expect(valor(".enviar", "width")).toBe("2.75rem");
    expect(valor(".enviar", "height")).toBe("2.75rem");
    expect(valor(".enviar", "border-radius")).toBe("50%");
    expect(valor(".enviar", "background")).toBe("#fff");
  });

  test("el texto de ayuda llega a 4,5:1 sobre el fondo del campo", () => {
    const texto = valor(".campo::placeholder", "color");
    const fondo = valor(".campo", "background");

    expect(texto).toMatch(/^#[0-9a-f]{8}$/i);
    expect(valor(".campo::placeholder", "opacity")).toBe("1");
    expect(contraste(texto!, fondo!)).toBeGreaterThanOrEqual(4.5);
  });

  test("si el texto de ayuda no cabe, pasa arriba como rótulo que sí parte en líneas", () => {
    expect(valor(".formulario", "container-type")).toBe("inline-size");
    expect(CSS).toMatch(/@container \(max-width: 18em\)\s*\{\s*\.etiquetaCampo\s*\{[^}]*position: static/);
    expect(CSS).toMatch(/@container[\s\S]*\.campo::placeholder\s*\{\s*color: transparent/);
  });
});

describe("entrada suave", () => {
  test("la frase entera entra en medio segundo desde 12 px más abajo", () => {
    expect(valor(".frase", "animation")).toBe("entrada 0.5s cubic-bezier(0.2, 0.8, 0.2, 1) both");
    expect(CSS).toMatch(/@keyframes entrada\s*\{\s*from\s*\{\s*opacity: 0;\s*transform: translateY\(12px\);/);
  });

  test("con «reducir movimiento» nada se anima", () => {
    expect(CSS).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.pantalla \*\s*\{\s*animation: none !important;/);
  });
});

describe("señales que no dependen solo del color", () => {
  test("la alerta cambia el borde y la letra de su etiqueta", () => {
    const etiqueta = '.pantalla[data-nivel="alerta"] .nivel';

    expect(valor(etiqueta, "border")).toBe("3px double #ff8296");
    expect(valor(etiqueta, "text-transform")).toBe("uppercase");
  });

  test("de solo lectura, el campo se ve distinto", () => {
    expect(valor(".campo:read-only", "border-style")).toBe("dashed");
    expect(valor(".campo:read-only", "cursor")).toBe("progress");
  });
});

describe("colores forzados", () => {
  const forzados = /@media \(forced-colors: active\)\s*\{([\s\S]*?\})\s*\}/.exec(CSS)?.[1] ?? "";

  test("el lienzo se oculta y la parte inactiva no parece la actual", () => {
    expect(forzados).toMatch(/\.pantalla canvas\s*\{\s*display: none;/);
    expect(forzados).toMatch(/\.parte\s*\{\s*border-top-color: Canvas;/);
  });

  test("«Enviar» tiene un borde que se ve cuando los colores se fuerzan", () => {
    expect(valor(".enviar", "border")).toBe("1px solid transparent");
  });
});

test("la frase se achica solo con la marca de compacto", () => {
  expect(valor(".dice[data-compacto] .frase", "font-size")).toBe("1.25rem");
});

describe("cabecera y área que se desplaza", () => {
  test("solo se desplaza lo de abajo: la cabecera queda fija", () => {
    expect(valor(".pantalla", "flex-direction")).toBe("column");
    expect(valor(".pantalla", "overflow-y")).toBeUndefined();
    expect(valor(".desplazable", "overflow-y")).toBe("auto");
    expect(valor(".desplazable", "min-height")).toBe("0");
    expect(valor(".cabecera", "flex")).toBe("none");
  });

  test("el título ocupa el renglón del botón, en píxeles y sin reservarle un hueco", () => {
    expect(valor(".cabecera", "display")).toBe("flex");
    expect(valor(".cabecera", "justify-content")).toBe("space-between");
    expect(valor(".titulo", "min-height")).toBe("44px");
    expect(valor(".titulo", "margin")).toBe("max(8px, env(safe-area-inset-top)) 0 8px max(20px, env(safe-area-inset-left))");
    expect(valor(".titulo", "max-width")).toBeUndefined();
  });
});

describe("texto de terceros y fondos opacos", () => {
  test.each([".frase", ".pregunta", ".opcion"])("%s aísla la dirección de su texto", (selector) => {
    expect(valor(selector, "unicode-bidi")).toBe("isolate");
  });

  test("lo que se desplaza tiene fondo opaco, y la esfera se difumina hasta ese color", () => {
    expect(valor(".desplazable", "background")).toBe("#09090d");
    expect(valor(".hueco::after", "background")).toBe("linear-gradient(#09090d00, #09090d)");
  });

});

const fuente = (ruta: string) => readFileSync(fileURLToPath(new URL(`../../../../src/pantallas/${ruta}`, import.meta.url)), "utf8");
const BOTON_COMPARTIDO = /\.boton\s*\{([^}]*)\}/.exec(fuente("esfera/boton-pausa.module.css"))![1]!;
/** Con clase, elemento y atributo gana a `.boton`, sea cual sea el orden en que carguen los CSS. */
const PAUSA_EN_AHORA = ".cabecera button[data-pausa]";

describe("el fondo del botón de pausa es solo de «Ahora»", () => {
  test("en «Ahora» es opaco: el ícono no queda sobre los puntos", () => {
    expect(valor(PAUSA_EN_AHORA, "background")).toBe("#09090d");
  });

  test("el botón compartido, que es lo que ve la entrada, sigue transparente", () => {
    expect(BOTON_COMPARTIDO).toMatch(/\sbackground: transparent;/);
  });

  test("la entrada no recibe ese estilo: ni carga el CSS de «Ahora» ni lleva su cabecera", () => {
    const entrada = renderToStaticMarkup(
      createElement(PantallaEntrada, {
        estado: { tipo: "entrar", esperando: false },
        equipo: "celular",
        onRegistrar: nada,
        onEntrar: nada,
        onContinuar: nada,
        onReintentar: nada,
        onSalir: () => undefined, onIr: nada,
      }),
    );

    expect(entrada).toContain("data-pausa");
    expect(entrada).not.toContain(estilos.cabecera);
    expect(pintar(ESCENARIOS.calma)).toContain(`class="${estilos.cabecera}"`);
  });
});

describe("contraste del ícono de pausa (lo mínimo para un control es 3:1)", () => {
  const icono = /\scolor: (#[0-9a-f]{8});/.exec(BOTON_COMPARTIDO)![1]!;
  /** El punto más claro de la esfera en alerta. */
  const PUNTO_CLARO = "#ffd696";

  test("sobre su fondo en «Ahora» pasa con holgura, haya o no puntos detrás", () => {
    expect(contraste(icono, valor(PAUSA_EN_AHORA, "background")!)).toBeCloseTo(8.66, 1);
  });

  test("sin fondo propio, sobre un punto claro de la alerta no llegaría", () => {
    expect(contraste(icono, PUNTO_CLARO)).toBeLessThan(3);
  });
});

test("con «reducir movimiento» tampoco hay transiciones", () => {
  const reducido = /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.pantalla \*\s*\{([^}]*)\}/.exec(CSS)?.[1];

  expect(reducido).toMatch(/transition: none !important;/);
});
