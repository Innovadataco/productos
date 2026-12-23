// La mitigación del bloqueo de candados con la llave robada del puente de esperados (INV-SPEC-23, seguridad M1) descansa en dos cosas del servidor: el
// `timeout -k 30 <N>` del `command=` de la llave y que docker/migrador/cargar.sh (inv-cargar, dentro del contenedor) ATRAPE las señales: con
// `docker compose run --rm -T` el contenedor se detiene y se borra solo si su PID 1 atrapa TERM, y el migrador no tiene `init: true` (verificado por el Líder en el VPS, 22-12).
// Si alguien quitara la trampa de TERM, el contenedor sobreviviría al timeout y el candado quedaría retenido. Esta prueba lo vigila sobre el TEXTO de cargar.sh
// (no se modifica ese archivo): las tres trampas existen, llaman a `terminar`, están puestas ANTES de lanzar el CLI, y `terminar` reenvía TERM al hijo y sale con el código de la señal.
// Cada regla tiene su MUTANTE en memoria (el texto real con la trampa quitada o alterada), que debe morir.
import { describe, expect, it } from "vitest";
import { leer008 } from "./falsos";

const ARCHIVO = "docker/migrador/cargar.sh";
const SENALES = ["INT", "TERM", "HUP"] as const;
const LANZA_EL_CLI = /^node_modules\/\.bin\/tsx\b/;
const SENAL_IGNORADA = /^trap\s+(?:--\s+)?(?:''|""|-)\s+(?:[A-Z0-9]+\s+)*(?:SIG)?(?:INT|TERM|HUP)\b/;

/** Las líneas de código (sin comentarios ni vacías), recortadas. */
const codigo = (texto: string): string[] =>
  texto
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "" && !l.startsWith("#"));

function revisar(texto: string): string[] {
  const reglas = new Set<string>();
  const lineas = codigo(texto);
  const lanza = lineas.findIndex((l) => LANZA_EL_CLI.test(l));
  for (const s of SENALES) {
    const donde = lineas.filter((l) => l === `trap 'terminar ${s}' ${s}`);
    if (donde.length !== 1) reglas.add(`sin-trampa-${s}`);
    else if (lanza === -1 || lineas.indexOf(donde[0]!) > lanza) reglas.add(`trampa-${s}-despues-de-lanzar-el-cli`);
  }
  if (lanza === -1) reglas.add("no-encuentra-el-lanzamiento-del-cli");
  // `terminar` reenvía TERM al hijo y sale con el código de cada señal (INT 130, HUP 129, TERM 143).
  if (!lineas.includes('kill -s TERM "$hijo" 2>/dev/null || true')) reglas.add("terminar-no-reenvia-term-al-hijo");
  if (!lineas.includes('case "$1" in INT) exit 130 ;; HUP) exit 129 ;; *) exit 143 ;; esac')) reglas.add("terminar-sin-codigos-de-salida");
  // Ninguna de las tres señales se ignora ni se restablece: `trap '' SIG`, `trap "" SIG` (con los espacios que sean), `trap - SIG` y `trap -- - SIG`. (`trap - EXIT` de `terminar` es otra cosa.)
  if (lineas.some((l) => SENAL_IGNORADA.test(l))) reglas.add("senal-ignorada");
  return [...reglas].sort();
}

const REAL = leer008(ARCHIVO);

/** Reemplaza `de` por `a` en el texto real; falla si `de` no aparece exactamente una vez (si el archivo cambia, el mutante no puede quedar sin efecto). */
function cambiar(texto: string, de: string, a: string): string {
  expect(texto.split(de).length - 1, `el texto a mutar debe aparecer una vez: ${de}`).toBe(1);
  return texto.replace(de, () => a);
}

describe("docker/migrador/cargar.sh · las trampas de señales de las que depende el timeout del command= de la llave de esperados", () => {
  it("control: el archivo real cumple todas las reglas (trampas de INT, TERM y HUP llaman a `terminar`, puestas antes de lanzar el CLI)", () => {
    expect(revisar(REAL)).toEqual([]);
  });

  it("las tres trampas están, una vez cada una, con la forma `trap 'terminar SEÑAL' SEÑAL`", () => {
    const lineas = codigo(REAL);
    for (const s of SENALES) expect(lineas.filter((l) => l === `trap 'terminar ${s}' ${s}`), s).toHaveLength(1);
  });

  it("`terminar` reenvía TERM al hijo (el CLI) y sale con 130 (INT), 129 (HUP) y 143 (TERM)", () => {
    const lineas = codigo(REAL);
    expect(lineas).toContain('kill -s TERM "$hijo" 2>/dev/null || true');
    expect(lineas).toContain('case "$1" in INT) exit 130 ;; HUP) exit 129 ;; *) exit 143 ;; esac');
  });

  const mutantes: Array<[string, (t: string) => string, string]> = [
    ["quitar la trampa de TERM", (t) => cambiar(t, "trap 'terminar TERM' TERM\n", ""), "sin-trampa-TERM"],
    ["quitar la trampa de INT", (t) => cambiar(t, "trap 'terminar INT' INT\n", ""), "sin-trampa-INT"],
    ["quitar la trampa de HUP", (t) => cambiar(t, "trap 'terminar HUP' HUP\n", ""), "sin-trampa-HUP"],
    ["la trampa de TERM llama a otra cosa que `terminar`", (t) => cambiar(t, "trap 'terminar TERM' TERM", "trap 'limpiar' TERM"), "sin-trampa-TERM"],
    ["la trampa de TERM ignora la señal", (t) => cambiar(t, "trap 'terminar TERM' TERM", "trap '' TERM"), "sin-trampa-TERM"],
    [
      "la trampa de TERM se pone DESPUÉS de lanzar el CLI",
      (t) => cambiar(cambiar(t, "trap 'terminar TERM' TERM\n", ""), "hijo=$!\n", "hijo=$!\ntrap 'terminar TERM' TERM\n"),
      "trampa-TERM-despues-de-lanzar-el-cli",
    ],
    ["`terminar` deja de reenviar TERM al hijo", (t) => cambiar(t, '    kill -s TERM "$hijo" 2>/dev/null || true\n', ""), "terminar-no-reenvia-term-al-hijo"],
    ["`terminar` sale siempre con 0", (t) => cambiar(t, 'case "$1" in INT) exit 130 ;; HUP) exit 129 ;; *) exit 143 ;; esac', "exit 0"), "terminar-sin-codigos-de-salida"],
  ];
  for (const [nombre, aplicar, regla] of mutantes) {
    it(`mutante: ${nombre} → MUERE (la regla «${regla}» lo detecta)`, () => {
      const mutado = aplicar(REAL);
      expect(mutado).not.toBe(REAL);
      expect(revisar(mutado)).toContain(regla);
    });
  }

  // La regla de señal ignorada debe morder en todas sus formas (con los espacios que sean y con `-`), y NO morder con `trap - EXIT` (que `terminar` usa).
  const ignoradas: Array<[string, string]> = [
    ["`trap - TERM` agregado después de la trampa real", "trap 'terminar TERM' TERM\ntrap - TERM\n"],
    ["`trap - INT` agregado después de la trampa real", "trap 'terminar INT' INT\ntrap - INT\n"],
    ["`trap - HUP` agregado después de la trampa real", "trap 'terminar HUP' HUP\ntrap - HUP\n"],
    ['`trap "" TERM` con comillas dobles', "trap 'terminar TERM' TERM\ntrap \"\" TERM\n"],
    ["`trap ''    TERM` con espacios de más", "trap 'terminar TERM' TERM\ntrap ''    TERM\n"],
    ["`trap -   SIGTERM` con el nombre largo y espacios", "trap 'terminar TERM' TERM\ntrap -   SIGTERM\n"],
    ["`trap -- - INT` con el doble guion", "trap 'terminar INT' INT\ntrap -- - INT\n"],
  ];
  for (const [nombre, linea] of ignoradas) {
    it(`mutante: ${nombre} → MUERE (la regla «senal-ignorada» lo detecta)`, () => {
      const real = linea.split("\n")[0] + "\n";
      expect(revisar(cambiar(REAL, real, linea))).toContain("senal-ignorada");
    });
  }

  it("la regla de señal ignorada NO muerde `trap - EXIT` (el de `terminar`) ni el texto real", () => {
    expect(codigo(REAL).some((l) => /^trap - EXIT$/.test(l))).toBe(true);
    expect(SENAL_IGNORADA.test("trap - EXIT")).toBe(false);
    expect(revisar(REAL)).not.toContain("senal-ignorada");
  });

  it("no se deja engañar por un comentario: «trap 'terminar TERM' TERM» dentro de un comentario no cuenta como la trampa", () => {
    const sinLinea = cambiar(REAL, "trap 'terminar TERM' TERM\n", "# trap 'terminar TERM' TERM\n");
    expect(revisar(sinLinea)).toContain("sin-trampa-TERM");
  });
});
