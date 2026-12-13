// «Mi plan» (R6) · el menú: «Mi plan» es una sección solo del dueño (la familia no la ve), la entrada de /plan lleva a /mi-plan,
// y /edicion/plan sale del menú de configuración y de la pantalla del plan, pero la página sigue por su URL. Inventado.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TEXTOS_CONFIGURACION } from "@/app/edicion/textos";
import { SECCIONES, seccionesVisibles } from "@/app/tablero/secciones";

const fuente = (r: string) => readFileSync(new URL(`../../../${r}`, import.meta.url), "utf8");

describe("menú de «Mi plan»", () => {
  it("«Mi plan» es una sección solo del dueño, antes de «Configuración»", () => {
    const s = SECCIONES.find((x) => x.clave === "mi-plan");
    expect(s).toMatchObject({ texto: "Mi plan", href: "/mi-plan", soloDueno: true });
    expect(SECCIONES.map((x) => x.clave).slice(-3)).toEqual(["dividendos", "mi-plan", "configuracion"]);
    expect(seccionesVisibles(true).map((x) => x.clave)).not.toContain("mi-plan");
    expect(seccionesVisibles(false).map((x) => x.clave)).toContain("mi-plan");
  });
  it("el índice de configuración ofrece «Mi plan» y ya no el editor técnico", () => {
    const hrefs = TEXTOS_CONFIGURACION.ENTRADAS.map((e) => e.href as string);
    expect(hrefs).toContain("/mi-plan");
    expect(hrefs).not.toContain("/edicion/plan");
  });
  it("la pantalla del plan lleva a /mi-plan y no a /edicion/plan, que sigue existiendo por su URL", () => {
    const plan = fuente("src/app/plan/Plan.tsx");
    expect(plan).toContain('href="/mi-plan"');
    expect(plan).not.toContain("/edicion/plan");
    expect(fuente("src/app/edicion/plan/page.tsx")).toContain("await exigirDueno();");
  });
});
