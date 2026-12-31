/**
 * Candado de src/pantallas/: la pantalla no consulta nada, no guarda nada en el navegador, no interpreta HTML y no
 * cruza los límites de X (sin «Investigar esta cuenta», sin juicios de spam o coordinación, sin puntajes, sin fecha
 * de apertura y sin iframe). Recorre toda la carpeta, y cada regla se prueba con un archivo inventado que la viola.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, test } from "vitest";
import { DATOS_ALERTA, ESCENARIOS, NOMBRES_ESCENARIO } from "@/app/vitrina/ejemplos.ficticio";
import type { EstadoAhora, MensajeAgente } from "@/pantallas/contrato/ahora";
import { pintar } from "./ahora/apoyo";

const RAIZ = fileURLToPath(new URL("../../..", import.meta.url));
const CARPETA = "src/pantallas";

interface Fuente {
  readonly ruta: string;
  readonly texto: string;
}

/** Se buscan en el archivo entero, comentarios incluidos. */
const EN_EL_CODIGO: readonly (readonly [RegExp, string])[] = [
  [/\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b|\bEventSource\b|\bsendBeacon\b/, "consulta la red"],
  [/(?:from\s*|import\s*\(?\s*)["'](?:@\/|(?:\.\.\/)+)(?:db|nube)(?:\/|["'])/, "importa datos o nube"],
  [/["']@anthropic-ai\//, "importa el modelo"],
  [/(?:from\s*|import\s*\(?\s*)["'][^"']*app\/vitrina/, "importa la vitrina"],
  [/\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b|\bdocument\.cookie\b/, "guarda en el navegador"],
  [/\bdangerouslySetInnerHTML\b|\binnerHTML\b|\bouterHTML\b|\binsertAdjacentHTML\b/, "interpreta HTML"],
  [/<iframe\b|["']iframe["']/i, "usa un iframe"],
];

/** Se buscan en lo que puede llegar a la pantalla: el código sin comentarios. */
const EN_LOS_TEXTOS: readonly (readonly [RegExp, string])[] = [
  [/investigar\s+esta\s+cuenta/i, "ofrece investigar una cuenta"],
  [/\bspam\b|autom[aá]tic|coordinad/i, "juzga cuentas o publicaciones"],
];

function sinComentarios({ ruta, texto }: Fuente): string {
  if (!/\.tsx?$/.test(ruta)) return texto.replace(/\/\*[\s\S]*?\*\//g, "");
  const opciones = { removeComments: true, jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.ESNext };
  return ts.transpileModule(texto, { compilerOptions: opciones, fileName: ruta }).outputText;
}

function problemas(fuentes: readonly Fuente[]): string[] {
  if (fuentes.length === 0) return ["no hay archivos que revisar"];
  return fuentes.flatMap((fuente) => {
    const visible = sinComentarios(fuente);
    const hallados = [
      ...EN_EL_CODIGO.filter(([regla]) => regla.test(fuente.texto)),
      ...EN_LOS_TEXTOS.filter(([regla]) => regla.test(visible)),
    ];
    return hallados.map(([, motivo]) => `${fuente.ruta}: ${motivo}`);
  });
}

function fuentesDePantallas(): Fuente[] {
  return readdirSync(join(RAIZ, CARPETA), { recursive: true, withFileTypes: true })
    .filter((entrada) => entrada.isFile())
    .map((entrada) => join(entrada.parentPath, entrada.name))
    .map((ruta) => ({ ruta: relative(RAIZ, ruta), texto: readFileSync(ruta, "utf8") }));
}

describe("candado de las pantallas", () => {
  test("todo src/pantallas/ cumple, subcarpetas incluidas", () => {
    const fuentes = fuentesDePantallas();

    expect(fuentes.map((f) => f.ruta)).toEqual(
      expect.arrayContaining(["src/pantallas/contrato/ahora.ts", "src/pantallas/ahora/PantallaAhora.tsx"]),
    );
    expect(problemas(fuentes)).toEqual([]);
  });

  test("falla si no encuentra ningún archivo", () => {
    expect(problemas([])).toEqual(["no hay archivos que revisar"]);
  });

  test.each([
    ["x.ts", 'const r = await fetch("/api/menciones");', /consulta la red/],
    ["x.ts", "const x = new XMLHttpRequest();", /consulta la red/],
    ["x.ts", "const s = new WebSocket(url);", /consulta la red/],
    ["x.ts", "const e = new EventSource(url);", /consulta la red/],
    ["x.ts", "navigator.sendBeacon(url, dato);", /consulta la red/],
    ["x.ts", 'import { conCliente } from "@/db/con-cliente";', /datos o nube/],
    ["x.ts", 'import { x } from "../../nube/x";', /datos o nube/],
    ["x.ts", 'import Anthropic from "@anthropic-ai/sdk";', /el modelo/],
    ["x.ts", 'import { ESCENARIOS } from "@/app/vitrina/ejemplos.ficticio";', /la vitrina/],
    ["x.ts", 'localStorage.setItem("pregunta", texto);', /navegador/],
    ["x.ts", "sessionStorage.clear();", /navegador/],
    ["x.ts", 'indexedDB.open("v");', /navegador/],
    ["x.ts", "document.cookie = valor;", /navegador/],
    ["x.tsx", "export const X = () => <p dangerouslySetInnerHTML={{ __html: t }} />;", /interpreta HTML/],
    ["x.ts", "nodo.innerHTML = texto;", /interpreta HTML/],
    ["x.ts", "nodo.insertAdjacentHTML('beforeend', texto);", /interpreta HTML/],
    ["x.tsx", 'export const X = () => <iframe title="x" />;', /iframe/],
    ["x.ts", 'export const BOTON = "Investigar esta cuenta";', /investigar una cuenta/],
    ["x.tsx", "export const X = () => <p>Investigar esta cuenta</p>;", /investigar una cuenta/],
    ["x.ts", 'export const T = "Parece Spam.";', /juzga/],
    ["x.ts", 'export const T = "Es una cuenta automática.";', /juzga/],
    ["x.ts", 'export const T = "Parece coordinado.";', /juzga/],
    ["x.css", '.x::after { content: "spam"; }', /juzga/],
  ])("ve la violación en %s: %s", (nombre, texto, motivo) => {
    expect(problemas([{ ruta: `${CARPETA}/esfera/${nombre}`, texto }])).toEqual([expect.stringMatching(motivo)]);
  });

  test("un comentario que explica la regla no es un texto de pantalla", () => {
    const texto = "// Aquí nada se ajusta de forma automática ni coordinada.\nexport const UNO = 1;";

    expect(problemas([{ ruta: `${CARPETA}/x.ts`, texto }])).toEqual([]);
  });
});

describe("límites en lo que se ve", () => {
  test.each(NOMBRES_ESCENARIO)("el escenario %s no cruza ningún límite", (nombre) => {
    const html = pintar(ESCENARIOS[nombre]);

    expect(html).not.toMatch(/investigar\s+esta\s+cuenta|spam|autom[aá]tic|coordinad|<iframe/i);
  });

  test.each(NOMBRES_ESCENARIO)("el escenario %s no pregunta por personas", (nombre) => {
    expect(pintar(ESCENARIOS[nombre])).not.toMatch(/¿Qui[eé]n/);
  });

  const ATAQUE = "<img src=x onerror=alert(1)>";
  const datos = {
    ...DATOS_ALERTA,
    mensaje: { ...DATOS_ALERTA.mensaje, texto: ATAQUE, opciones: [{ id: "o", texto: ATAQUE }] },
  };
  const conPregunta: EstadoAhora = { tipo: "pensando", pregunta: { origen: "escrita", texto: ATAQUE }, datos };

  test("el texto de terceros sale como texto, nunca como HTML", () => {
    const html = pintar(conPregunta);

    expect(html).not.toContain("<img");
    // Frase, opción y pregunta.
    expect(html.match(/&lt;img src=x onerror=alert\(1\)&gt;/g)).toHaveLength(3);
  });

  test("el contrato no admite puntajes ni fecha de apertura", () => {
    const base: MensajeAgente = DATOS_ALERTA.mensaje;
    // @ts-expect-error -- sin puntajes: la alerta es una lista cerrada.
    const conAlarma: MensajeAgente = { ...base, alarma: 85 };
    // @ts-expect-error -- sin puntajes.
    const conPuntaje: MensajeAgente = { ...base, puntaje: 3 };
    // @ts-expect-error -- sin fecha de apertura de cuentas.
    const conApertura: MensajeAgente = { ...base, abrioCuenta: "2024-01-01" };

    expect([conAlarma, conPuntaje, conApertura]).toHaveLength(3);
  });
});
