// D-038 R5 + D-039 fase 1 (letra G) · candado de las reglas del plan y del saldo frente al cálculo del dueño. ANTES (D-038): ningún veredicto, estado de regla ni aviso de «Su plan»
// podía depender del saldo, y cada CondicionRegla se clasificaba aquí. AHORA (D-039 fase 1): las reglas del plan ya NO entran al cálculo del dueño, y el saldo tampoco
// (el formulario no lo trae). Se prueba las dos cosas, en el fuente y no en una corrida: (1) `calcularTodo` y la zona de la decisión no importan el plan, el veredicto ni los motivos, ni nombran la caja o el saldo; (2) la entrada de `calcularTodo` no tiene `reglas`; (3) los módulos legado hasta F8 (veredicto, plan, plazo) siguen sin nombrar el saldo y
// cada CondicionRegla sigue clasificada (por si F8 los reconecta o se borran). Controles positivos: un import plantado y un tipo ficticio nuevo ponen el candado en ROJO.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CondicionRegla } from "@prisma/client";
import { describe, expect, it } from "vitest";

const RAIZ = fileURLToPath(new URL("../../../../", import.meta.url));

/** Cada condición y por qué no depende del saldo. Tipado contra el enum generado: un valor nuevo no compila hasta clasificarlo. */
const INDEPENDIENTE_DEL_SALDO: Readonly<Record<CondicionRegla, string>> = {
  NINGUNA: "postura sin condición: no mira ningún monto",
  CIERRE_BAJO: "se compara el cierre de la especie con su nivel",
  CIERRE_SOBRE: "se compara el cierre de la especie con su nivel",
  MONTO_ORDEN_BAJO: "se compara el valor de la orden con su monto mínimo, no la caja",
  LIBRE: "texto sin nivel calculable",
};

/** Los valores de `enum CondicionRegla { … }` en el esquema. */
function valoresDelEnum(esquema: string): string[] {
  const bloque = /^enum\s+CondicionRegla\s*\{([^}]*)\}/m.exec(esquema)?.[1] ?? "";
  return bloque
    .split("\n")
    .map((l) => l.replace(/\/\/.*$/, "").trim())
    .filter((l) => /^[A-Z][A-Z0-9_]*$/.test(l));
}

/** Los valores que no están clasificados como independientes del saldo. */
const sinClasificar = (valores: readonly string[], clasificados: Readonly<Record<string, string>>): string[] =>
  valores.filter((v) => !Object.hasOwn(clasificados, v) || (clasificados[v] ?? "").trim() === "");

describe("candado de CondicionRegla frente al saldo (VB del Líder)", () => {
  const esquema = readFileSync(join(RAIZ, "prisma", "schema.prisma"), "utf8");

  it("el esquema trae las cinco condiciones de hoy (control positivo de la lectura)", () => {
    expect(valoresDelEnum(esquema)).toEqual(["NINGUNA", "CIERRE_BAJO", "CIERRE_SOBRE", "MONTO_ORDEN_BAJO", "LIBRE"]);
  });

  it("todo valor del enum del esquema y del cliente generado está clasificado como independiente del saldo", () => {
    expect(sinClasificar(valoresDelEnum(esquema), INDEPENDIENTE_DEL_SALDO)).toEqual([]);
    expect(sinClasificar(Object.values(CondicionRegla), INDEPENDIENTE_DEL_SALDO)).toEqual([]);
  });

  it("la clasificación no tiene entradas viejas: cada una existe en el enum", () => {
    expect(Object.keys(INDEPENDIENTE_DEL_SALDO).sort()).toEqual([...valoresDelEnum(esquema)].sort());
  });

  it("CONTROL POSITIVO: un tipo ficticio nuevo sin clasificar pone el candado en ROJO", () => {
    const conFicticio = esquema.replace("  LIBRE //", "  PESO_ESPECIE_BAJO_FICTICIO // nueva\n  LIBRE //");
    expect(valoresDelEnum(conFicticio)).toContain("PESO_ESPECIE_BAJO_FICTICIO");
    expect(sinClasificar(valoresDelEnum(conFicticio), INDEPENDIENTE_DEL_SALDO)).toEqual(["PESO_ESPECIE_BAJO_FICTICIO"]);
    // y clasificarlo sin razón tampoco sirve
    expect(sinClasificar(["X"], { X: "  " })).toEqual(["X"]);
  });

  const sinComentarios = (fuente: string): string => fuente.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  const leer = (...ruta: string[]): string => sinComentarios(readFileSync(join(RAIZ, "src", ...ruta), "utf8"));
  // `plazo.ts` sigue VIVO por `escenariosDe` (los escenarios a 3 meses); lo que murió de ahí es el plazo mínimo, que se prueba aparte (`plazoMinimo`).
  const IMPORTA_EL_PLAN = /from\s+"[^"]*\/(plan|veredicto|motivos|textos-veredicto)"|from\s+"\.\/(plan|veredicto|motivos)"/;
  const NOMBRA_LA_CAJA = /\b(caja|saldo)\w*/i;

  it("el veredicto, el plan y el plazo (legado hasta F8) no nombran la caja ni el saldo (la base del argumento)", () => {
    for (const archivo of ["veredicto.ts", "plan.ts", "plazo.ts"]) expect(leer("operar", "decision", archivo), archivo).not.toMatch(NOMBRA_LA_CAJA);
  });

  it("calcularTodo no importa el plan, el veredicto ni los motivos, no llama al plazo mínimo y no nombra la caja ni el saldo", () => {
    const fuente = leer("operar", "decision", "calcular.ts");
    expect(fuente).not.toMatch(IMPORTA_EL_PLAN);
    expect(fuente).not.toMatch(/plazoMinimo|calcularPlazoMinimo|evaluarPlan|decidirVeredicto/);
    expect(fuente).not.toMatch(NOMBRA_LA_CAJA);
  });

  it("la entrada de calcularTodo no tiene `reglas` y el resultado no tiene `veredicto`, `plan` ni `plazoMinimo`", () => {
    const fuente = leer("operar", "decision", "calcular.ts");
    const entrada = /export interface EntradaCalcular\s*\{([\s\S]*?)\n\}/.exec(fuente)?.[1] ?? "";
    expect(entrada.length).toBeGreaterThan(50);
    expect(entrada).not.toMatch(/\breglas\b/);
    const resultado = /export interface ResultadoCalculo\s*\{([\s\S]*?)\n\}/.exec(fuente)?.[1] ?? "";
    expect(resultado.length).toBeGreaterThan(50);
    expect(resultado).not.toMatch(/\b(veredicto|plan|plazoMinimo|reglas)\b/);
  });

  it("la zona de la decisión (vista, componente y formato) no importa el plan ni el veredicto, no nombra CondicionRegla y no nombra la caja ni el saldo", () => {
    for (const archivo of ["vista.ts", "Decision.tsx", "formato.ts", "textos.ts", "OpinionIa.tsx"]) {
      const fuente = leer("app", "operar", "decision", archivo);
      expect(fuente, archivo).not.toMatch(IMPORTA_EL_PLAN);
      expect(fuente, archivo).not.toMatch(/CondicionRegla|MONTO_ORDEN_BAJO|CIERRE_SOBRE|CIERRE_BAJO/);
      expect(fuente, archivo).not.toMatch(NOMBRA_LA_CAJA);
    }
  });

  it("CONTROL POSITIVO: un import plantado del plan o del veredicto, y un `saldo`, ponen el detector en rojo", () => {
    for (const mal of [`import { evaluarPlan } from "./plan";`, `import { veredicto } from "@/operar/decision/veredicto";`, `import { plan } from "../operar/decision/plan";`]) expect(mal).toMatch(IMPORTA_EL_PLAN);
    expect("const x = entrada.saldoComisionista;").toMatch(NOMBRA_LA_CAJA);
    expect(`import { pesos } from "./formato";`).not.toMatch(IMPORTA_EL_PLAN);
  });
});
