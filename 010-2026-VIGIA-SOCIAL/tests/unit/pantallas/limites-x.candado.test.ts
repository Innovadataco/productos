/**
 * Candado de src/pantallas/ (todas sus subcarpetas). Se revisa el código sin comentarios, y cada regla tiene un caso
 * inventado que la viola:
 * - la red, el almacenamiento del navegador, el HTML interpretado, iframes y objetos, otras ventanas, cambiar la
 *   dirección (historial o `location`) y asignar `.src`;
 * - importaciones: solo `react` y rutas relativas que no salgan de src/pantallas; en CSS, nada de fuera;
 * - límites de X: ofrecer investigar a una persona; llamar spam, automatizada, bot, coordinada, sospechosa o falsa a una
 *   cuenta; y puntajes;
 * - solo en la tarjeta (PR 8): la fecha de apertura de una cuenta y los `src`, `href` o `action` hacia fuera. La
 *   conclusión sobre la antigüedad, en ningún sitio (PLAN-2 §3).
 * Las reglas de texto son una red, no una garantía: no entienden frases escritas de otra manera.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, posix, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, test } from "vitest";
import {
  CASOS_DEL_CONTRATO,
  DATOS_ALERTA,
  ESCENARIOS,
  NOMBRES_CASO,
  NOMBRES_ESCENARIO,
} from "@/app/vitrina/ejemplos.ficticio";
import type { EstadoAhora, MensajeAgente } from "@/pantallas/contrato/ahora";
import { pintar } from "./ahora/apoyo";

const RAIZ = fileURLToPath(new URL("../../..", import.meta.url));
const CARPETA = "src/pantallas";
/** La tarjeta de la publicación (PR 8): donde se mostrará la fecha de apertura, como dato, y el enlace «Ver en X». */
const CARPETA_TARJETA = `${CARPETA}/tarjeta/`;

interface Fuente {
  readonly ruta: string;
  readonly texto: string;
}

type Regla = readonly [RegExp, string];

const DE_LA_VENTANA = String.raw`(?:window|document|self|top|parent|globalThis)\??\.`;
/** `location` suelta o de la ventana. `datos.location` es un dato y no cuenta. */
const LOCATION = String.raw`(?<![\w$.])(?:${DE_LA_VENTANA})?location`;
const CAMBIA_LA_DIRECCION = new RegExp(
  [
    String.raw`\bhistory\??\.(?:pushState|replaceState)\b`,
    String.raw`\bhistory\??\.(?:back|forward|go)\s*\(`,
    String.raw`${LOCATION}\??\.(?:href|host|hostname|port|protocol|pathname|search|hash)\s*\+?=(?!=)`,
    String.raw`${LOCATION}\??\.(?:assign|replace)\s*\(`,
    String.raw`(?<![\w$.])${DE_LA_VENTANA}location\s*\+?=(?!=)`,
    // Suelta, solo al empezar una sentencia: así no caen `const location =`, un parámetro ni un atributo.
    String.raw`(?:^|[;)]|=>)\s*location =(?!=)`,
    String.raw`\{\s*location =(?!=)[^,{}]*;`,
  ].join("|"),
  "m",
);

const REGLAS: readonly Regla[] = [
  [/\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b|\bEventSource\b|\bsendBeacon\b/, "consulta la red"],
  [
    /\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b|\bdocument\.cookie\b|\bcaches\s*\.|\bcookieStore\b/,
    "guarda en el navegador",
  ],
  [
    /\bdangerouslySetInnerHTML\b|\binnerHTML\b|\bouterHTML\b|\binsertAdjacentHTML\b|\bdocument\.write(?:ln)?\s*\(|\bsetHTMLUnsafe\b/,
    "interpreta HTML",
  ],
  [/<iframe\b|["']iframe["']/i, "usa un iframe"],
  [/<object\b|createElement\(\s*["']object["']/i, "usa un objeto incrustado"],
  [/\bwindow\.open\s*\(/, "abre otra ventana"],
  [CAMBIA_LA_DIRECCION, "cambia la dirección"],
  [/\.src\s*=(?!=)/, "carga una dirección asignada"],
  [/@import\b|url\(\s*["']?(?:https?:)?\/\//i, "carga algo de fuera"],
  [
    /investig(?:ar|ue)\s+(?:(?:(?:a\s+)?(?:la|esta|una|este|un|el|las|estas|unas|estos|unos|los)|al)\s+)?(?:cuenta|persona|usuario|perfil)|investig(?:ar|ue)\s+qui[eé]n(?:es)?\s+(?:es|son)/i,
    "ofrece investigar a una persona",
  ],
  [/\bspam\b/i, "habla de spam"],
  [/autom[aá]tic[oa]s?\b|automatizad/i, "dice que una cuenta es automatizada"],
  // Con `\b`, «botón» se leería como «bot»: para JavaScript la «ó» no es letra.
  [/(?<![\p{L}\p{N}_])(?:ro)?bots?(?![\p{L}\p{N}_])/iu, "llama a alguien un bot"],
  [/coordinad|coordinaci[oó]n/i, "habla de coordinación"],
  [/puntaje|puntuaci[oó]n|\bscore\b|\b\d{1,3}\s*\/\s*100\b/i, "pone un puntaje"],
  [/sospechos/i, "llama sospechosa a una cuenta"],
  [/(?:cuentas?|perfil(?:es)?)\s+(?:(?:es|son)\s+)?fals[ao]s?/i, "llama falsa a una cuenta"],
  [
    /cuentas?\s+(?:muy\s+)?(?:nuevas?|recientes?)\b|reci[eé]n\s+(?:cread|abiert)|(?:abri[oó]|abiert[ao]|cread[ao])[^"'`<.]{0,30}hace\s+poco/i,
    "saca una conclusión sobre la antigüedad",
  ],
];

/** Lo que solo se admitirá en la tarjeta: la fecha como dato y enlaces como «Ver en X». */
const SOLO_EN_LA_TARJETA: readonly Regla[] = [
  [
    /abri[oó]\s+(?:la|su)\s+cuenta|cuenta\s+(?:abierta|creada)|fecha\s+de\s+(?:apertura|creaci[oó]n)|abrioCuenta|fecha(?:De)?(?:Apertura|Creacion)|created_?at|se\s+uni[oó]\s+en\b|\ben\s+X\s+desde\b|antig[uü]edad\s+de\s+la\s+cuenta/i,
    "muestra la fecha de apertura",
  ],
  [/\b(?:src|href|action)\s*=\s*\{?\s*\\?["'`](?:https?:)?\/\//i, "apunta a una dirección de fuera"],
];

function sinComentarios({ ruta, texto }: Fuente): string {
  if (!/\.tsx?$/.test(ruta)) return texto.replace(/\/\*[\s\S]*?\*\//g, "");
  const tipo = ruta.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const arbol = ts.createSourceFile(ruta, texto, ts.ScriptTarget.ESNext, true, tipo);
  return ts.createPrinter({ removeComments: true }).printFile(arbol);
}

function permitida(ruta: string, modulo: string): boolean {
  if (modulo === "react") return true;
  return modulo.startsWith(".") && posix.join(posix.dirname(ruta), modulo).startsWith(`${CARPETA}/`);
}

function importaciones({ ruta, texto }: Fuente, codigo: string): string[] {
  if (!/\.tsx?$/.test(ruta)) return [];
  const prohibidas = ts
    .preProcessFile(texto, true, true)
    .importedFiles.filter(({ fileName }) => !permitida(ruta, fileName))
    .map(({ fileName }) => `importación no permitida (${fileName})`);
  const sinNombre = /\b(?:import|require)\s*\(\s*(?=[^\s"'])/.test(codigo);
  return sinNombre ? [...prohibidas, "importación que no se puede revisar"] : prohibidas;
}

function problemas(fuentes: readonly Fuente[]): string[] {
  if (fuentes.length === 0) return ["no hay archivos que revisar"];
  return fuentes.flatMap((fuente) => {
    const codigo = sinComentarios(fuente);
    const reglas = fuente.ruta.startsWith(CARPETA_TARJETA) ? REGLAS : [...REGLAS, ...SOLO_EN_LA_TARJETA];
    const motivos = reglas.filter(([regla]) => regla.test(codigo)).map(([, motivo]) => motivo);
    return [...motivos, ...importaciones(fuente, codigo)].map((motivo) => `${fuente.ruta}: ${motivo}`);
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
    ["x.ts", 'import { conCliente } from "@/db/con-cliente";', /importación no permitida/],
    ["x.ts", 'import { x } from "../../nube/x";', /importación no permitida/],
    ["x.ts", 'import Anthropic from "@anthropic-ai/sdk";', /importación no permitida/],
    ["x.ts", 'import { ESCENARIOS } from "@/app/vitrina/ejemplos.ficticio";', /importación no permitida/],
    ["x.ts", 'import type { Cliente } from "@prisma/client";', /importación no permitida/],
    ["x.ts", 'import { readFileSync } from "node:fs";', /importación no permitida/],
    ["x.ts", 'export { salud } from "../../salud/salud";', /importación no permitida/],
    ["x.ts", 'const m = await import("swr");', /importación no permitida/],
    ["x.ts", 'const m = require("axios");', /importación no permitida/],
    ["x.ts", "const m = await import(nombre);", /importación que no se puede revisar/],
    ["x.css", '@import "https://ejemplo.example/x.css";', /carga algo de fuera/],
    ["x.css", '.x { background: url("https://ejemplo.example/x.png"); }', /carga algo de fuera/],
    ["x.ts", 'localStorage.setItem("pregunta", texto);', /navegador/],
    ["x.ts", "sessionStorage.clear();", /navegador/],
    ["x.ts", 'indexedDB.open("v");', /navegador/],
    ["x.ts", "document.cookie = valor;", /navegador/],
    ["x.tsx", "export const X = () => <p dangerouslySetInnerHTML={{ __html: t }} />;", /interpreta HTML/],
    ["x.ts", "nodo.innerHTML = texto;", /interpreta HTML/],
    ["x.ts", "nodo.insertAdjacentHTML('beforeend', texto);", /interpreta HTML/],
    ["x.tsx", 'export const X = () => <iframe title="x" />;', /iframe/],
    ["x.ts", 'export const BOTON = "Investigar esta cuenta";', /investigar a una persona/],
    ["x.tsx", "export const X = () => <p>Investigar esta cuenta</p>;", /investigar a una persona/],
    ["x.ts", 'export const BOTON = "Investigue la cuenta";', /investigar a una persona/],
    ["x.ts", 'export const BOTON = "Investigar una persona";', /investigar a una persona/],
    ["x.ts", 'export const BOTON = "Investigue a este usuario";', /investigar a una persona/],
    ["x.ts", 'export const BOTON = "Investigar estas cuentas";', /investigar a una persona/],
    ["x.ts", 'export const BOTON = "Investigue a los usuarios";', /investigar a una persona/],
    ["x.ts", 'export const T = "Puntuación de riesgo";', /puntaje/],
    ["x.ts", 'export const T = "Parece un robot.";', /un bot/],
    ["x.ts", 'export const T = "Son robots.";', /un bot/],
    ["x.ts", 'export const T = "¿Un BOT?";', /un bot/],
    ["x.ts", 'export const T = "La cuenta es falsa.";', /falsa/],
    ["x.ts", 'export const T = "Esas cuentas son falsas.";', /falsa/],
    ["x.ts", 'export const BOTON = "Investigar cuenta";', /investigar a una persona/],
    ["x.ts", 'export const BOTON = "Investigue al usuario";', /investigar a una persona/],
    ["x.ts", 'export const BOTON = "Investigar quién es";', /investigar a una persona/],
    ["x.ts", 'export interface C { readonly created_at: string }', /fecha de apertura/],
    ["x.ts", 'export interface C { readonly createdAt: string }', /fecha de apertura/],
    ["x.ts", 'export interface C { readonly fechaCreacion: string }', /fecha de apertura/],
    ["x.ts", 'export const T = "Se unió en marzo de 2024";', /fecha de apertura/],
    ["x.ts", 'export const T = "En X desde 2024";', /fecha de apertura/],
    ["x.ts", 'export const T = "Antigüedad de la cuenta";', /fecha de apertura/],
    ["x.ts", 'caches.open("v");', /guarda en el navegador/],
    ["x.ts", 'cookieStore.set("a", "b");', /guarda en el navegador/],
    ["x.ts", 'window.open(url);', /abre otra ventana/],
    ["x.ts", 'history.pushState({}, "", "/otra");', /cambia la dirección/],
    ["x.ts", 'window.history.replaceState(null, "", url);', /cambia la dirección/],
    ["x.ts", 'window.location = url;', /cambia la dirección/],
    ["x.ts", 'location.href = url;', /cambia la dirección/],
    ["x.ts", 'document.location.hash = "#otra";', /cambia la dirección/],
    ["x.ts", 'location.assign(url);', /cambia la dirección/],
    ["x.ts", 'window.location.replace(url);', /cambia la dirección/],
    ["x.ts", 'location = url;', /cambia la dirección/],
    ["x.ts", 'if (listo) location = url;', /cambia la dirección/],
    ["x.ts", 'export const ir = (url: string) => { location = url; };', /cambia la dirección/],
    ["x.ts", 'location.href += "#otra";', /cambia la dirección/],
    ["x.ts", 'location.host = x;', /cambia la dirección/],
    ["x.ts", 'location.hostname = x;', /cambia la dirección/],
    ["x.ts", 'location.port = x;', /cambia la dirección/],
    ["x.ts", 'location.protocol = x;', /cambia la dirección/],
    ["x.ts", 'window.location.pathname = x;', /cambia la dirección/],
    ["x.ts", 'location.search = x;', /cambia la dirección/],
    ["x.ts", 'location?.assign(url);', /cambia la dirección/],
    ["x.ts", 'window?.location.assign(url);', /cambia la dirección/],
    ["x.ts", 'history?.pushState(null, "", url);', /cambia la dirección/],
    ["x.ts", 'window.history?.replaceState(null, "", url);', /cambia la dirección/],
    ["x.ts", 'history.back();', /cambia la dirección/],
    ["x.ts", 'history.forward();', /cambia la dirección/],
    ["x.ts", 'window.history.go(-1);', /cambia la dirección/],
    ["x.ts", 'document.write(texto);', /interpreta HTML/],
    ["x.ts", 'nodo.setHTMLUnsafe(texto);', /interpreta HTML/],
    ["x.ts", 'imagen.src = url;', /carga una dirección asignada/],
    ["x.ts", 'const o = document.createElement("object");', /objeto incrustado/],
    ["x.tsx", 'export const X = () => <object data="x" />;', /objeto incrustado/],
    ["x.tsx", 'export const X = () => <img src="https://ejemplo.example/a.png" />;', /dirección de fuera/],
    ["x.tsx", 'export const X = () => <a href={"http://ejemplo.example"}>Ver</a>;', /dirección de fuera/],
    ["x.tsx", 'export const X = () => <form action="//ejemplo.example/enviar" />;', /dirección de fuera/],
    ["x.ts", 'const html = "<a href=\\"https://ejemplo.example\\">";', /dirección de fuera/],
    ["x.ts", 'export const T = "Parece Spam.";', /spam/],
    ["x.ts", 'export const T = "Es una cuenta automática.";', /automatizada/],
    ["x.ts", 'export const T = "Actividad automatizada.";', /automatizada/],
    ["x.ts", 'export const T = "Parece un bot.";', /un bot/],
    ["x.ts", 'export const T = "Son bots.";', /un bot/],
    ["x.ts", 'export const T = "Parece coordinado.";', /coordinación/],
    ["x.ts", 'export const T = "Hay coordinación.";', /coordinación/],
    ["x.ts", 'export const T = "Críticas coordinadas.";', /coordinación/],
    ["x.ts", 'export const T = "Puntaje de riesgo";', /puntaje/],
    ["x.ts", "export const score = 3;", /puntaje/],
    ["x.tsx", "export const X = () => <p>Riesgo: 85/100</p>;", /puntaje/],
    ["x.ts", 'export const T = "Actividad sospechosa";', /sospechosa/],
    ["x.ts", 'export const T = "Parece una cuenta falsa";', /falsa/],
    ["x.ts", 'export const T = "Son perfiles falsos";', /falsa/],
    ["x.css", '.x::after { content: "spam"; }', /spam/],
    ["x.ts", 'export const T = "Abrió la cuenta en 2024";', /fecha de apertura/],
    ["x.ts", 'export const T = "Fecha de apertura";', /fecha de apertura/],
    ["x.ts", "export interface C { readonly abrioCuenta: string }", /fecha de apertura/],
    ["x.ts", 'export const T = "Es una cuenta nueva";', /conclusión sobre la antigüedad/],
    ["x.ts", 'export const T = "Cuenta recién creada";', /conclusión sobre la antigüedad/],
    ["x.ts", 'export const T = "Se abrió hace poco";', /conclusión sobre la antigüedad/],
  ])("ve la violación en %s: %s", (nombre, texto, motivo) => {
    expect(problemas([{ ruta: `${CARPETA}/esfera/${nombre}`, texto }])).toEqual([expect.stringMatching(motivo)]);
  });

  test.each([
    ["x.ts", 'export const T = "Se actualiza automáticamente.";'],
    ["x.ts", 'export const T = "Toque el botón. Hay dos botones.";'],
    ["x.ts", "// Aquí nunca se usa localStorage.\nexport const UNO = 1;"],
    ["x.tsx", "/** Sin innerHTML ni fetch(): texto plano. */\nexport const X = () => <p>{/* nada de iframe */}Hola</p>;"],
    ["x.ts", "// Aquí nada se juzga como automático ni coordinado, ni hay puntaje.\nexport const UNO = 1;"],
    ["x.css", "/* sin spam ni @import */\n.x { width: 100%; }"],
    ["x.ts", 'import { useRef } from "react";\nimport estilos from "./x.module.css";\nimport type { Y } from "../contrato/ahora";'],
    ["x.ts", 'export const esObjeto = (v: unknown) => typeof v === "object";'],
    ["x.ts", "export const igual = (a: { src: string }, b: string) => a.src === b;"],
    ["x.tsx", 'export const X = () => <a href="#ayuda">Ayuda</a>;'],
    ["x.ts", "export const aqui = () => location.href === inicio || location.hash !== \"\";"],
    ["x.ts", "const location = datos.lugar;"],
    ["x.ts", "let location = \"\";"],
    ["x.tsx", 'export const X = () => <Mapa location="centro"/>;'],
    ["x.tsx", 'export const X = () => <Mapa\n  location="centro"\n/>;'],
    ["x.ts", "datos.location = otro;"],
    ["x.ts", "datos.location.href = otro;"],
    ["x.ts", "export const en = (location = \"\") => location;"],
    ["x.ts", "export const en = (a: string, location = a) => location;"],
    ["x.ts", "export const en = ({ location = \"\" }: Lugar) => location;"],
    ["x.ts", "const volver = historia.go(1) ?? pila.history;"],
  ])("deja pasar %s: %s", (nombre, texto) => {
    expect(problemas([{ ruta: `${CARPETA}/ahora/${nombre}`, texto }])).toEqual([]);
  });

  test("en la tarjeta (PR 8) se admite el enlace «Ver en X»", () => {
    const ruta = `${CARPETA}/tarjeta/Tarjeta.tsx`;

    expect(problemas([{ ruta, texto: 'export const X = () => <a href="https://x.example/p/1">Ver en X</a>;' }])).toEqual([]);
  });

  test("en la tarjeta (PR 8) la fecha sola se admite y la conclusión no", () => {
    const ruta = `${CARPETA}/tarjeta/Tarjeta.tsx`;

    expect(problemas([{ ruta, texto: 'export const T = "Abrió la cuenta en marzo de 2024";' }])).toEqual([]);
    expect(problemas([{ ruta, texto: 'export const T = "Abrió la cuenta hace poco";' }])).toEqual([
      expect.stringMatching(/conclusión sobre la antigüedad/),
    ]);
  });
});

describe("límites en lo que se ve", () => {
  test.each(NOMBRES_ESCENARIO)("el escenario %s no cruza ningún límite", (nombre) => {
    const html = pintar(ESCENARIOS[nombre]);

    expect(problemas([{ ruta: `${CARPETA}/ahora/${nombre}.html.ts`, texto: `const html = ${JSON.stringify(html)};` }])).toEqual([]);
  });

  test.each(NOMBRES_ESCENARIO)("el escenario %s no pregunta por personas", (nombre) => {
    expect(pintar(ESCENARIOS[nombre])).not.toMatch(/¿Qui[eé]n/);
  });

  // Lo que la pantalla aún no pinta (la respuesta) se revisa en el propio estado.
  test.each(NOMBRES_CASO)("el caso %s no cruza ningún límite ni pregunta por personas", (nombre) => {
    const caso = CASOS_DEL_CONTRATO[nombre];
    const texto = `const caso = ${JSON.stringify(caso)}; const html = ${JSON.stringify(pintar(caso))};`;

    expect(problemas([{ ruta: `${CARPETA}/ahora/${nombre}.ts`, texto }])).toEqual([]);
    expect(texto).not.toMatch(/¿Qui[eé]n/);
  });

  const ATAQUE = "<img src=x onerror=alert(1)>";
  const datos = {
    ...DATOS_ALERTA,
    mensaje: { ...DATOS_ALERTA.mensaje, texto: ATAQUE, opciones: [{ id: "o", texto: ATAQUE }] as const },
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
