// El e2e de /dividendos ancla sus búsquedas en roles, textos y data-testid, no en clases de CSS (un cambio de estilo no debe romperlo).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const CLASES = /\.(?:g-dial|dial|g-yahoo|yc|chip|s-ok|s-med|grafica|leyenda|eyebrow|tarjeta|num)\b/;
const fuente = readFileSync(new URL("../../e2e/zz-dividendos.spec.ts", import.meta.url), "utf8");
const selectores = [...fuente.matchAll(/(?:locator|filter)\(\s*(["'`])((?:(?!\1)[^\\])*)\1/g)].map((m) => m[2]!);

describe("zz-dividendos.spec.ts", () => {
  it("ningún selector usa clases de CSS", () => {
    expect(selectores.filter((x) => CLASES.test(x))).toEqual([]);
    expect(selectores.length).toBeGreaterThan(0);
  });

  it("usa getByTestId y getByRole", () => {
    expect(fuente).toMatch(/getByTestId\("dial"\)/);
    expect(fuente).toMatch(/getByTestId\("tarjeta-yahoo"\)/);
    expect(fuente).toMatch(/getByRole\("img"/);
  });

  it("el detector muerde lo plantado", () => {
    expect(CLASES.test(".g-dial .dial")).toBe(true);
    expect(CLASES.test("main details > summary")).toBe(false);
  });
});
