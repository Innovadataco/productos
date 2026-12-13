// Ayuda de los e2e de la hoja de vida: qué es una «cifra» y cuántas hay a la vista. Datos inventados; no es una prueba.
//
// UNA CIFRA es un DATO DESTACADO: un texto con al menos un dígito, visible sin abrir ningún plegable y en una letra GRANDE (de UMBRAL_CIFRA_PX o más): lo que el
// ojo lee primero (el precio, el resultado total, el costo promedio y la mediana de la proyección). Un número en letra chica (la fecha, un rótulo del eje,
// la variación del día) es un dato, no una cifra. La orden de Jelk («máximo 5 cifras a la vista») se mide así, sobre el RESULTADO PINTADO (el tamaño real de
// cada texto), no contando un atributo que la propia pantalla se pone (`data-cifra`), que sería circular: agregar un número grande sin ese atributo no pasaría.
import type { Locator } from "@playwright/test";

/** Desde este tamaño de letra (px), un número es una cifra. */
export const UMBRAL_CIFRA_PX = 18;

/** Los textos con dígitos, visibles fuera de los plegables y en letra grande, dentro de `raiz`. */
export async function cifrasDestacadas(raiz: Locator): Promise<string[]> {
  return raiz.evaluate((nodo, umbral) => {
    const salida: string[] = [];
    for (const e of Array.from(nodo.querySelectorAll("*"))) {
      if (e.closest("details")) continue;
      const propio = Array.from(e.childNodes).filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent ?? "").join("").trim();
      if (!/\d/.test(propio)) continue;
      const estilo = getComputedStyle(e);
      if (estilo.display === "none" || estilo.visibility === "hidden") continue;
      if (Number.parseFloat(estilo.fontSize) >= umbral) salida.push(propio);
    }
    return salida;
  }, UMBRAL_CIFRA_PX);
}
