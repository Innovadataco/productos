// Lint de accesibilidad (jsx-a11y) de los archivos del frente «a11y-operar-hoja»: 0 errores. Corre ESLint de verdad con la configuración del proyecto
// (eslint.config.mjs), no una copia. Los 20 `no-noninteractive-tabindex` del proyecto son de regiones con scroll que reciben foco A PROPÓSITO
// (axe: scrollable-region-focusable): las de estos archivos llevan role="region" con nombre accesible y un permiso con su razón.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const ARCHIVOS = [
  "ResultadoPractico", "DetalleSimulacion", "decision/Decision", "Estado", "Fechas", "Reglas", "hoja/HojaDeVida", "hoja/ProyeccionHoja", "hoja/RecomendacionesHoja",
].map((a) => `src/app/operar/${a}.tsx`);

describe("jsx-a11y en los archivos de /operar y la hoja", () => {
  it("ESLint no marca ningún error en ellos", async () => {
    const resultados = await new ESLint().lintFiles(ARCHIVOS);
    const errores = resultados.flatMap((r) => r.messages.filter((x) => x.severity === 2).map((x) => `${r.filePath.split("src/app/operar/")[1]}:${x.line} ${x.ruleId}`));
    expect(errores).toEqual([]);
  }, 60_000);

  it("toda región con tabIndex de estos archivos tiene role=region y un nombre (aria-label o aria-labelledby)", async () => {
    const { readFileSync } = await import("node:fs");
    for (const a of ARCHIVOS) {
      const fuente = readFileSync(a, "utf8");
      for (const tag of fuente.match(/<div[^>]*tabIndex=\{0\}[^>]*>/g) ?? []) {
        expect(tag, `${a}: ${tag}`).toMatch(/role="region"/);
        expect(tag, `${a}: ${tag}`).toMatch(/aria-label(ledby)?=/);
      }
    }
  }, 60_000);
});

describe("jsx-a11y: role=list en las listas sin viñeta (VoiceOver de Safari)", () => {
  // Safari con VoiceOver deja de anunciar como lista un ul/ol con `list-style: none`; por eso el código lleva role="list" A PROPÓSITO y la regla
  // `no-redundant-roles` se configura UNA vez en eslint.config.mjs para admitirlo (ul y ol), sin un permiso por línea.
  it("eslint.config.mjs admite role=list en ul y ol, con su razón", () => {
    const config = readFileSync("eslint.config.mjs", "utf8");
    expect(config).toMatch(/"jsx-a11y\/no-redundant-roles":\s*\["error",\s*\{\s*ul:\s*\["list"\],\s*ol:\s*\["list"\]\s*\}\]/);
    expect(config).toMatch(/VoiceOver/);
  });

  it("ESLint no marca no-redundant-roles en los archivos de /operar y la hoja", async () => {
    const resultados = await new ESLint().lintFiles(ARCHIVOS);
    const redundantes = resultados.flatMap((r) => r.messages.filter((x) => x.ruleId === "jsx-a11y/no-redundant-roles").map((x) => `${r.filePath.split("src/app/operar/")[1]}:${x.line}`));
    expect(redundantes).toEqual([]);
  }, 60_000);

  it("los 10 role=list de las listas sin viñeta están en su sitio", () => {
    const cuenta = (a: string) => (readFileSync(`src/app/operar/${a}.tsx`, "utf8").match(/ role="list"/g) ?? []).length;
    expect(Object.fromEntries(["Reglas", "Fechas", "DetalleSimulacion", "ResultadoPractico", "decision/Decision", "hoja/HojaDeVida", "hoja/ProyeccionHoja", "hoja/RecomendacionesHoja"].map((a) => [a, cuenta(a)])))
      .toEqual({ Reglas: 1, Fechas: 1, DetalleSimulacion: 1, ResultadoPractico: 2, "decision/Decision": 2, "hoja/HojaDeVida": 1, "hoja/ProyeccionHoja": 1, "hoja/RecomendacionesHoja": 1 });
  });
});

describe("jsx-a11y: sin autoFocus en el formulario del código", () => {
  it("FormularioCodigo.tsx no marca errores (el foco inicial va en un efecto)", async () => {
    const [r] = await new ESLint().lintFiles(["src/app/totp/FormularioCodigo.tsx"]);
    expect(r!.messages.filter((x) => x.severity === 2).map((x) => `${x.line} ${x.ruleId}`)).toEqual([]);
    expect(readFileSync("src/app/totp/FormularioCodigo.tsx", "utf8")).not.toMatch(/autoFocus/);
  }, 60_000);
});

// I · nombres de región en TODO src/: cada `role="region"` con tabIndex tiene aria-label o aria-labelledby, y los ids que cita existen.
const tsxDe = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? tsxDe(join(dir, e.name)) : e.name.endsWith(".tsx") ? [join(dir, e.name)] : []));

/** Los problemas de nombre de las regiones con tabIndex={0} de un archivo (vacío si todo está bien). */
export function problemasDeRegiones(archivo: string, fuente: string): string[] {
  const problemas: string[] = [];
  for (const [tag] of fuente.matchAll(/<[A-Za-z][^<>]*?tabIndex=\{0\}[^<>]*>/g)) {
    if (/role="slider"/.test(tag)) continue;
    if (!/role="region"/.test(tag)) { problemas.push(`${archivo}: tabIndex={0} sin role="region": ${tag.slice(0, 80)}`); continue; }
    if (/aria-label=(""|\{""\}|\{\s*\})/.test(tag)) problemas.push(`${archivo}: aria-label vacío: ${tag.slice(0, 80)}`);
    const literal = /aria-labelledby="([^"]+)"/.exec(tag)?.[1];
    const variable = /aria-labelledby=\{([A-Za-z_$][\w$]*)\}/.exec(tag)?.[1];
    const tieneEtiqueta = /aria-label=(\{[^}]+\}|"[^"]+")/.test(tag);
    if (literal === undefined && variable === undefined && !tieneEtiqueta) problemas.push(`${archivo}: región sin nombre: ${tag.slice(0, 80)}`);
    if (literal !== undefined && !new RegExp(`\\bid="${literal}"`).test(fuente)) problemas.push(`${archivo}: aria-labelledby="${literal}" sin un id="${literal}"`);
    if (variable !== undefined && !new RegExp(`\\bid=\\{${variable}\\}`).test(fuente)) {
      // Una propiedad `id` de un componente (<Tabla id="t-x">): cada id literal que se le pasa debe existir en un elemento nativo del archivo.
      const nativos = new Set([...fuente.matchAll(/<[a-z][\w]*[^<>]*?\bid="([^"]+)"/g)].map((x) => x[1]));
      const pasados = [...fuente.matchAll(/<[A-Z]\w*[^<>]*?\bid="([^"]+)"/g)].map((x) => x[1]!);
      const esPropiedad = new RegExp(`\\{[^}]*\\b${variable}\\b[^}]*\\}\\s*:`).test(fuente) || new RegExp(`\\(\\{[^}]*\\b${variable}\\b`).test(fuente);
      if (!esPropiedad || pasados.length === 0 || pasados.some((x) => !nativos.has(x))) problemas.push(`${archivo}: aria-labelledby={${variable}} sin un id={${variable}} ni ids pasados que existan`);
    }
  }
  return problemas;
}

describe("I · nombres de región en todo src/", () => {
  it("cada role=region con tabIndex de src/ tiene nombre (aria-label o aria-labelledby) y sus ids existen", () => {
    const archivos = tsxDe("src");
    expect(archivos.length).toBeGreaterThan(50);
    const todas = archivos.flatMap((a) => (readFileSync(a, "utf8").match(/role="region"/g) ?? []).map(() => a));
    // Piso de cordura (que el barrido vea el proyecto): 19 al integrar el BORRADO, que retira las regiones de
    // /analisis y /conciliacion y suma las del panel de conciliación y del riesgo del tablero.
    expect(todas.length, "se revisan las regiones de todo el proyecto").toBeGreaterThanOrEqual(19);
    expect(archivos.flatMap((a) => problemasDeRegiones(a, readFileSync(a, "utf8")))).toEqual([]);
  });

  it("control positivo: la revisión detecta una región sin nombre, un aria-labelledby sin id y un tabIndex sin role", () => {
    expect(problemasDeRegiones("a.tsx", '<div role="region" tabIndex={0}>')).toHaveLength(1);
    expect(problemasDeRegiones("a.tsx", '<div role="region" aria-labelledby="t-x" tabIndex={0}>')).toHaveLength(1);
    expect(problemasDeRegiones("a.tsx", '<div role="region" aria-labelledby={id} tabIndex={0}>')).toHaveLength(1);
    expect(problemasDeRegiones("a.tsx", '<div tabIndex={0} aria-label="x">')).toHaveLength(1);
    expect(problemasDeRegiones("a.tsx", '<h2 id="t-x">x</h2><div role="region" aria-labelledby="t-x" tabIndex={0}>')).toEqual([]);
    expect(problemasDeRegiones("a.tsx", 'const id = useId(); <h2 id={id}>x</h2><div role="region" aria-labelledby={id} tabIndex={0}>')).toEqual([]);
    expect(problemasDeRegiones("a.tsx", '<div role="region" aria-label={`Datos de ${t}`} tabIndex={0}>')).toEqual([]);
    // Una propiedad `id` pasada a un componente: bien si el id existe en un elemento nativo; mal si no.
    const tabla = 'function T({ id }: P) { return <div role="region" aria-labelledby={id} tabIndex={0}/>; }';
    expect(problemasDeRegiones("a.tsx", `${tabla} <h3 id="t-a">x</h3><T id="t-a"/>`)).toEqual([]);
    expect(problemasDeRegiones("a.tsx", `${tabla} <h3 id="t-a">x</h3><T id="t-b"/>`)).toHaveLength(1);
  });
});
