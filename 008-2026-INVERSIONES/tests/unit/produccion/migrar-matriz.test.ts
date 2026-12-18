// docker/migrar.sh · paso 4: la matriz-candado de privilegios (scripts/verificar-privilegios.sql) corre DESPUÉS de privilegios.sql y antes del «listo», como el guardián
// del esquema (mismo comando, misma falla cerrada), y entra en la imagen del migrador. Solo ve TEXTO (la corrida real contra PostgreSQL es de
// tests/integracion/matriz-privilegios.test.ts y de la entrega).
import { describe, expect, it } from "vitest";
import { leer008 } from "./falsos";

const migrar = leer008("docker/migrar.sh");
const sinComentarios = (t: string): string => t.replace(/^\s*#.*$/gm, "");
const comandos = sinComentarios(migrar);

const PASOS = [
  "node_modules/.bin/prisma migrate deploy",
  "--file scripts/verificar-esquema.sql",
  "--file docker/migrador/privilegios.sql",
  "--file scripts/verificar-privilegios.sql",
  'echo "[migrador] listo"',
];
/** Por qué el texto de migrar.sh no cumple el orden o la falla cerrada del paso 4 (vacío si cumple). */
function violaciones(texto: string): string[] {
  const motivos: string[] = [];
  const codigo = sinComentarios(texto);
  const pos = PASOS.map((t) => codigo.indexOf(t));
  if (pos.some((p) => p < 0)) motivos.push("falta un paso");
  else if ([...pos].sort((a, b) => a - b).join() !== pos.join()) motivos.push("pasos desordenados");
  const matriz = codigo.split("\n").filter((l) => l.startsWith("node_modules") && l.includes("verificar-privilegios.sql"));
  if (matriz.length !== 1 || matriz[0] !== "node_modules/.bin/prisma db execute --schema prisma/schema.prisma --file scripts/verificar-privilegios.sql") motivos.push("la matriz no corre con el comando del guardián");
  if (!/^set -eu$/m.test(codigo)) motivos.push("sin set -eu");
  if (/\bset \+e\b|\|\|\s*true|\bexit 0\b/.test(codigo)) motivos.push("se come el código de salida");
  if (codigo.split("\n").some((l) => l.includes("prisma") && /\||>|&|;|\bif\b/.test(l))) motivos.push("una línea de prisma tiene pipe, redirección, & , ; o if");
  return motivos;
}

describe("migrar.sh · paso 4: la matriz de privilegios", () => {
  it("el orden es migrate deploy < guardián del esquema < privilegios.sql < matriz < «listo», con el mismo comando del guardián y falla cerrada", () => {
    expect(violaciones(migrar)).toEqual([]);
    const guardian = comandos.split("\n").filter((l) => l.startsWith("node_modules") && l.includes("scripts/verificar-esquema.sql"));
    expect(guardian).toEqual(["node_modules/.bin/prisma db execute --schema prisma/schema.prisma --file scripts/verificar-esquema.sql"]);
  });

  it("control positivo: sin el paso 4, con la matriz antes de privilegios.sql o después del «listo», o con la falla tragada, las pruebas anteriores se ponen en rojo", () => {
    const linea = "node_modules/.bin/prisma db execute --schema prisma/schema.prisma --file scripts/verificar-privilegios.sql\n";
    expect(migrar).toContain(linea);
    const casos: Array<[string, string, RegExp]> = [
      ["sin el paso 4", migrar.replace(linea, ""), /falta un paso/],
      ["antes de privilegios.sql", migrar.replace(linea, "").replace("node_modules/.bin/prisma db execute --schema prisma/schema.prisma --file docker/migrador/privilegios.sql", `${linea}node_modules/.bin/prisma db execute --schema prisma/schema.prisma --file docker/migrador/privilegios.sql`), /desordenados/],
      ["después del listo", `${migrar.replace(linea, "").trimEnd()}\n${linea}`, /desordenados/],
      ["con || true", migrar.replace(linea, `${linea.trimEnd()} || true\n`), /come el código|pipe, redirección/],
      ["con pipe", migrar.replace(linea, `${linea.trimEnd()} | cat\n`), /la matriz no corre con el comando|pipe, redirección/],
      ["sin set -eu", migrar.replace("set -eu", "set -u"), /sin set -eu/],
      ["otro archivo", migrar.replace("--file scripts/verificar-privilegios.sql", "--file scripts/verificar-esquema.sql"), /falta un paso|la matriz no corre/],
    ];
    for (const [nombre, texto, esperado] of casos) {
      expect(texto, nombre).not.toBe(migrar);
      expect(violaciones(texto).join(" | "), nombre).toMatch(esperado);
    }
  });

  it("los avisos numeran cuatro pasos y el cuarto nombra la matriz; el «listo» sigue último", () => {
    const avisos = comandos.split("\n").filter((l) => l.startsWith('echo "[migrador] '));
    expect(avisos).toEqual([
      'echo "[migrador] 1/4 prisma migrate deploy"',
      'echo "[migrador] 2/4 guardián del esquema (scripts/verificar-esquema.sql)"',
      'echo "[migrador] 3/4 privilegios de inv_app (docker/migrador/privilegios.sql)"',
      'echo "[migrador] 4/4 matriz de privilegios (scripts/verificar-privilegios.sql)"',
      'echo "[migrador] listo"',
    ]);
    expect(comandos.trim().split("\n").at(-1)).toBe('echo "[migrador] listo"');
  });

  it("el encabezado de migrar.sh cuenta cuatro pasos y dice que la matriz aborta si los privilegios no son los de la matriz", () => {
    const encabezado = migrar.slice(0, migrar.indexOf("set -eu"));
    expect(encabezado).toMatch(/^#   4\. matriz de privilegios/m);
    expect(encabezado).toMatch(/verificar-privilegios\.sql/);
  });

  it("la imagen del migrador lleva scripts/verificar-privilegios.sql: el Dockerfile copia scripts/ entero y .dockerignore no lo deja fuera", () => {
    const dockerfile = leer008("Dockerfile");
    const desde = dockerfile.indexOf("AS migrador");
    expect(desde).toBeGreaterThan(-1);
    const etapa = dockerfile.slice(desde).split(/^FROM /m)[0]!;
    expect(etapa).toMatch(/^COPY scripts \.\/scripts$/m);
    const ignorados = leer008(".dockerignore")
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l !== "" && !l.startsWith("#"));
    // Sin lista blanca (ningún «!»): se copia todo lo que no esté nombrado. Y nada de lo nombrado alcanza al archivo.
    expect(ignorados.filter((l) => l.startsWith("!"))).toEqual([]);
    // El patrón de .dockerignore a una expresión regular (sin la ayuda de ninguna biblioteca): `**/` y `**` cruzan carpetas, `*` y `?` no.
    const alcanza = (patron: string): boolean => {
      const traduccion = patron
        .replace(/^\/+/, "")
        .split(/(\*\*\/|\*\*|\*|\?)/)
        .map((t) => (t === "**/" ? "(?:.*/)?" : t === "**" ? ".*" : t === "*" ? "[^/]*" : t === "?" ? "[^/]" : t.replace(/[.+^${}()|[\]\\]/g, "\\$&")))
        .join("");
      return new RegExp(`^${traduccion}(?:/.*)?$`).test("scripts/verificar-privilegios.sql");
    };
    expect(ignorados.filter(alcanza)).toEqual([]);
    // Control: el mismo cálculo sí ve un patrón que lo dejaría fuera.
    expect(alcanza("scripts")).toBe(true);
    expect(alcanza("*.sql")).toBe(false);
    expect(alcanza("scripts/*.sql")).toBe(true);
    expect(alcanza("**/verificar-*.sql")).toBe(true);
  });
});
