// INV-SPEC-18 · F1 (ROJO) · la documentación dice la regla DIV-USD nueva: un decreto en USD se convierte a COP SOLO para los movimientos esperados, con la TRM
// oficial de la fecha de pago; el resto sigue sin convertir. AGENTS.md y docs/despliegue/produccion.md la dicen en afirmativo, y moneda.ts y vigentes.ts ya no
// dicen «SIN CONVERTIR: no hay TRM … en ningún lado» a secas (eso es falso desde la SPEC 18).
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const raiz = path.join(__dirname, "..", "..", "..");
const leer = (ruta: string): string => readFileSync(path.join(raiz, ruta), "utf8");
/** Una sola línea, sin saltos ni comentarios, para que el reflujo de un párrafo no esconda la frase. */
const corrido = (t: string): string => t.replace(/\/\*+|\*\/|^\s*\*\s?|^\s*\/\/\s?/gm, " ").replace(/\s+/g, " ").toLowerCase();

const REGLA = /un decreto en usd se convierte a cop solo para los movimientos esperados, con la trm oficial de la fecha de pago; el resto sigue sin convertir/;
const VIEJA = /sin convertir: no hay trm[^.]*en ningún lado/;
const AFIRMA_ESPERADOS = /(?:movimientos|dividendos) esperados/;

describe("la regla DIV-USD nueva, en la documentación", () => {
  it("AGENTS.md la dice en afirmativo", () => {
    expect(corrido(leer("AGENTS.md"))).toMatch(REGLA);
  });

  it("docs/despliegue/produccion.md la dice en afirmativo", () => {
    expect(corrido(leer("docs/despliegue/produccion.md"))).toMatch(REGLA);
  });
});

describe("el código ya no niega la conversión a secas", () => {
  const archivos = ["src/datos-oficiales/decretos/moneda.ts", "src/datos-oficiales/decretos/vigentes.ts"];

  it.each(archivos)("%s no dice «SIN CONVERTIR: no hay TRM … en ningún lado» sin la excepción de los esperados", (ruta) => {
    const t = corrido(leer(ruta));
    if (VIEJA.test(t)) expect(t, `${ruta} dice «sin convertir … en ningún lado» pero no nombra los movimientos esperados`).toMatch(AFIRMA_ESPERADOS);
  });

  it.each(archivos)("%s dice que el USD se convierte solo para los movimientos esperados, con la TRM de la fecha de pago", (ruta) => {
    expect(corrido(leer(ruta))).toMatch(/usd[\s\S]{0,160}(?:solo|únicamente) para los movimientos esperados[\s\S]{0,120}trm[\s\S]{0,80}fecha de pago/);
  });

  it("control positivo: la frase vieja se detecta, y la nueva (con la excepción) no la contradice", () => {
    expect(VIEJA.test(corrido("// - Un decreto en USD se guarda, SIN CONVERTIR: no hay TRM ni tasa inventada en ningún lado."))).toBe(true);
    expect(REGLA.test(corrido("Un decreto en USD se convierte a COP solo para los movimientos esperados, con la TRM oficial de la fecha de pago; el resto sigue sin convertir."))).toBe(true);
    expect(REGLA.test(corrido("Un decreto en USD se convierte a COP en todas las cuentas."))).toBe(false);
  });
});
