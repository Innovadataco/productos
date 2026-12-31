/** R2: cargando, sin datos, pensando y los dos errores dicen lo suyo; solo se ofrece lo que sirve. */
import { describe, expect, test } from "vitest";
import { ESCENARIOS, type NombreEscenario, NOMBRES_ESCENARIO } from "@/app/vitrina/ejemplos.ficticio";
import { calcularVista, type EstadoEsfera } from "@/pantallas/ahora/vista";
import { pintar } from "./apoyo";

interface Caso {
  readonly texto: string;
  readonly ocupado: boolean;
  readonly reintento: boolean;
  readonly conDatos: boolean;
  readonly esfera: EstadoEsfera;
}

const CASOS: Readonly<Record<NombreEscenario, Caso>> = {
  calma: { texto: "La tarde va tranquila", ocupado: false, reintento: false, conDatos: true, esfera: "calma" },
  alerta: { texto: "Subieron las críticas", ocupado: false, reintento: false, conDatos: true, esfera: "alerta" },
  pensando: { texto: "Estoy revisando su pregunta.", ocupado: true, reintento: false, conDatos: true, esfera: "pensando" },
  cargando: {
    texto: "Estoy leyendo lo que dicen de usted.",
    ocupado: true,
    reintento: false,
    conDatos: false,
    esfera: "pensando",
  },
  "sin-datos": {
    texto: "Todavía no tengo menciones para mostrarle.",
    ocupado: false,
    reintento: false,
    conDatos: false,
    esfera: "calma",
  },
  "error-carga": { texto: "No pude cargar la información.", ocupado: false, reintento: true, conDatos: false, esfera: "calma" },
  "error-pregunta": {
    texto: "No pude responder su pregunta.",
    ocupado: false,
    reintento: true,
    conDatos: true,
    esfera: "alerta",
  },
};

const SIN_CIERRE = /^<(?:input|br|img|hr|meta|link)\b|\/>$/;

/** Las etiquetas abiertas desde la raíz hasta la región viva, ella incluida. */
function hastaLaRegionViva(html: string): readonly string[] {
  const abiertas: string[] = [];
  for (const [etiqueta] of html.matchAll(/<[^>]+>/g)) {
    if (etiqueta.startsWith("</")) abiertas.pop();
    else if (etiqueta.includes("aria-live=")) return [...abiertas, etiqueta];
    else if (!SIN_CIERRE.test(etiqueta)) abiertas.push(etiqueta);
  }
  return [];
}

describe.each(NOMBRES_ESCENARIO)("estado %s", (nombre) => {
  const caso = CASOS[nombre];
  const estado = ESCENARIOS[nombre];

  test("dice su texto", () => {
    expect(pintar(estado)).toContain(caso.texto);
  });

  test("ni la región viva ni sus ancestros llevan aria-busy, que callaría el anuncio", () => {
    const cadena = hastaLaRegionViva(pintar(estado));

    expect(cadena.at(-1)).toContain("aria-live=");
    expect(cadena.filter((etiqueta) => etiqueta.includes("aria-busy"))).toEqual([]);
  });

  test("ofrece «Intentar otra vez» solo si algo falló", () => {
    expect(/<button type="button"[^>]*>Intentar otra vez<\/button>/.test(pintar(estado))).toBe(caso.reintento);
  });

  test("muestra opciones y nivel solo si hay datos", () => {
    const html = pintar(estado);

    expect(html.includes("<ul")).toBe(caso.conDatos);
    expect(/En calma|En alerta/.test(html)).toBe(caso.conDatos);
  });

  test("calcula el estado de la esfera, si está ocupada y si hay datos", () => {
    expect(calcularVista(estado)).toMatchObject({
      esfera: caso.esfera,
      ocupado: caso.ocupado,
      conDatos: caso.conDatos,
      reintentar: caso.reintento,
    });
  });
});

describe("con una pregunta en curso o fallida", () => {
  test.each(["pensando", "error-pregunta"] as const)("%s conserva el mensaje actual y repite la pregunta", (nombre) => {
    const html = pintar(ESCENARIOS[nombre]);

    expect(html).toContain("Subieron las críticas");
    expect(html).toContain("«¿Qué le respondo a @cuenta_ejemplo?»");
  });

  test("mientras piensa, las opciones se anuncian como no disponibles sin salir del teclado", () => {
    const html = pintar(ESCENARIOS.pensando);

    expect(html.match(/aria-disabled="true"/g)?.length).toBeGreaterThanOrEqual(3);
    expect(html).not.toMatch(/\sdisabled/);
  });

  test("sin pensar, ninguna opción queda marcada como no disponible", () => {
    expect(pintar(ESCENARIOS.alerta)).not.toContain("aria-disabled");
  });
});

test("cargando no muestra citas ni cuentas", () => {
  expect(pintar(ESCENARIOS.cargando)).not.toMatch(/[«»@]/);
});
