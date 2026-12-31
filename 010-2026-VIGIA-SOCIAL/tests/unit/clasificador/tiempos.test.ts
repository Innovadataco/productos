/**
 * Ningún texto de terceros puede colgar la limpieza. Cada grupo corre en otro proceso con corte: un retroceso
 * catastrófico da rojo aquí en vez de dejar la suite detenida.
 */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

const RAIZ = fileURLToPath(new URL("../../..", import.meta.url));

/** Cada signo de cada clase que usan las expresiones de `limpiar.ts` y `nombres.ts`. */
const GRUPOS: Readonly<Record<string, readonly string[]>> = {
  "apóstrofos": ["'", "’", "‘", "ʼ", "´", "`", "′", "＇"],
  guiones: ["-", "\u2010", "\u2011", "–", "—", "―"],
  separadores: [" ", "\n", "\u00a0", ".", "_", "/", "+", "·", "•", "|", "*", ",", ";", ":"],
  comillas: ['"', "“", "”", "«", "»"],
  "paréntesis": ["(", ")", "[", "]", "［", "【", "〔", "⟦", "﹇", "｢", "<", "{"],
  "arrobas y almohadillas": ["@", "＠", "﹫", "#", "＃", "?", "%", "&"],
  invisibles: ["\u200b", "\u200d", "\ufe0f", "\u2066", "\u{e0041}", "\u180e", "\u00ad", "\u0301"],
  "letras, cifras y emojis": ["a", "A", "é", "ñ", "ǅ", "1", "💥", "👍🏽"],
};

const HIJO = `
  const { limpiarTexto } = await import("./src/clasificador/limpiar.ts");
  const nombres = Array.from({ length: 16 }, (_, i) => "Nombre" + String.fromCharCode(65 + i) + " Apellido");
  const persona = {
    alias: [...nombres, "Juan Pérez", "Sean O'Brien", "Juan ( ( Pérez", "Evar"],
    cuentas: [...Array.from({ length: 17 }, (_, i) => "cuenta_numero_" + i), "juan_perez77", "a_._._b", "_sol_"],
  };
  const llenar = (trozo) => trozo.repeat(Math.ceil(25000 / trozo.length)).slice(0, 25000);
  let peor = 0;
  for (const c of JSON.parse(process.env.SIGNOS)) {
    const solo = llenar(c), alterno = llenar("a" + c);
    const textos = [
      solo, "a" + solo, alterno, llenar("1" + c + "a"), llenar("_" + c + "a"), "juan" + solo + "x", "a" + solo + "x",
      "https://x.example/" + solo, "https://x.example/" + alterno, "x@" + alterno, alterno + "@x.example",
      "#" + solo, "#" + alterno, "a.example/" + alterno, "www." + solo,
    ];
    for (const [i, texto] of textos.entries()) {
      console.log("en " + JSON.stringify(c) + " forma " + i);
      const antes = performance.now();
      limpiarTexto(texto + " fin", persona);
      peor = Math.max(peor, performance.now() - antes);
    }
  }
  console.log("PEOR " + Math.round(peor));
`;

function correr(signos: readonly string[]): Promise<{ codigo: number | null; ultima: string }> {
  return new Promise((listo) => {
    const hijo = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", HIJO], {
      cwd: RAIZ,
      env: { NODE_ENV: "test", PATH: process.env.PATH, SIGNOS: JSON.stringify(signos) },
      timeout: 60_000,
      killSignal: "SIGKILL",
    });
    let salida = "";
    hijo.stdout.on("data", (t) => (salida += t));
    hijo.stderr.resume();
    hijo.on("close", (codigo) => listo({ codigo, ultima: salida.trim().split("\n").at(-1) ?? "" }));
  });
}

describe("textos adversos, signo por signo, con 20 alias y 20 cuentas", () => {
  test.concurrent.each(Object.entries(GRUPOS))("%s", { timeout: 90_000 }, async (_grupo, signos) => {
    const { codigo, ultima } = await correr(signos);
    expect({ codigo, ultima }).toEqual({ codigo: 0, ultima: expect.stringMatching(/^PEOR \d+$/) });
    expect(Number(ultima.slice(5))).toBeLessThan(3_000);
  });
});

/** Reintentar a mitad de un par sustituto hace que el motor vuelva al mismo sitio sin fin. */
const UNO = `
  const { limpiarTexto } = await import("./src/clasificador/limpiar.ts");
  const { persona, texto } = JSON.parse(process.env.CASO);
  console.log(JSON.stringify(limpiarTexto(texto, persona).texto));
`;

function limpiarAparte(persona: object, texto: string): Promise<{ codigo: number | null; salida: string }> {
  return new Promise((listo) => {
    const hijo = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", UNO], {
      cwd: RAIZ,
      env: { NODE_ENV: "test", PATH: process.env.PATH, CASO: JSON.stringify({ persona, texto }) },
      timeout: 15_000,
      killSignal: "SIGKILL",
    });
    let salida = "";
    hijo.stdout.on("data", (t) => (salida += t));
    hijo.stderr.resume();
    hijo.on("close", (codigo) => listo({ codigo, salida: salida.trim() }));
  });
}

const alias = (nombre: string) => ({ alias: [nombre], cuentas: [] });
const cuenta = (nombre: string) => ({ alias: [], cuentas: [nombre] });

describe("rechazar una coincidencia que empieza fuera del plano básico termina", () => {
  test.concurrent.each([
    [alias("🇨🇴 Juan"), "🇨🇴 Juanito", "🇨🇴 Juanito"],
    [alias("𠮷野"), "𠮷野a y 𠮷野", "𠮷野a y [persona]"],
    [cuenta("🇨🇴juancho"), "x🇨🇴juancho y 🇨🇴juancho", "x🇨🇴juancho y [persona]"],
    [cuenta("🔥_🔥_🔥"), ".🔥.🔥", ".🔥.🔥"],
    [cuenta("🔥_🔥_🔥"), "a🔥.🔥.🔥", "a🔥.🔥.🔥"],
  ])("%j en %j", { timeout: 20_000 }, async (persona, texto, esperado) => {
    expect(await limpiarAparte(persona, texto)).toEqual({ codigo: 0, salida: JSON.stringify(esperado) });
  });
});
