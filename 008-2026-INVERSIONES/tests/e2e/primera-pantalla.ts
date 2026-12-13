// Ayuda de los e2e de /operar a 375 × 812: lleva el título del resultado al borde de arriba de la ventana, justo debajo de las barras fijas o pegadas
// (el reloj de la bolsa y el menú), y devuelve cuánto ocupan esas barras. Después, `box.y` de un elemento (relativo a la ventana, que es lo que da
// `boundingBox`) se compara con la altura de la ventana tal cual: no se le suma el desplazamiento. Datos inventados; no es una prueba.
import type { Locator, Page } from "@playwright/test";

export async function llevarAlTope(page: Page, resultado: Locator): Promise<number> {
  const reservado = await page.evaluate(() => Math.max(0, ...[...document.querySelectorAll("body *")]
    .filter((e) => ["fixed", "sticky"].includes(getComputedStyle(e).position) && e.getBoundingClientRect().top <= 1 && e.getBoundingClientRect().width > 100)
    .map((e) => e.getBoundingClientRect().bottom)));
  await resultado.getByRole("heading", { level: 3 }).evaluate((h, r0) => window.scrollTo(0, window.scrollY + h.getBoundingClientRect().top - r0), reservado);
  return reservado;
}
