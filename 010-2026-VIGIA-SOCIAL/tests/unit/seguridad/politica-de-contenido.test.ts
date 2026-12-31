/** La política de contenido, palabra por palabra en sus dos modos. */
import { describe, expect, test } from "vitest";
import { politicaDeContenido } from "@/seguridad/politica-de-contenido";

const NONCE = "bm9uY2UtaW52ZW50YWRv";
const compilada = [
  "default-src 'none'",
  `script-src 'self' 'nonce-${NONCE}' 'strict-dynamic'`,
  `style-src 'self' 'nonce-${NONCE}'`,
  "font-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

describe("política de contenido", () => {
  test("la compilada, exacta y sin ningún unsafe", () => {
    expect(politicaDeContenido(NONCE, false)).toBe(compilada);
    expect(compilada).not.toContain("unsafe-");
  });

  test("en desarrollo solo cambia lo que Next exige: eval en los guiones y estilos en línea", () => {
    const desarrollo = compilada
      .replace("'strict-dynamic'", "'strict-dynamic' 'unsafe-eval'")
      .replace(`style-src 'self' 'nonce-${NONCE}'`, "style-src 'self' 'unsafe-inline'");

    expect(politicaDeContenido(NONCE, true)).toBe(desarrollo);
  });
});
