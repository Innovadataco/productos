// Ayuda de los e2e de /operar (S5b): el texto de un bloque SIN la zona `[data-decision]` (lo que calcula el sistema y su veredicto, que solo
// ve el dueño y es la ÚNICA zona con la excepción de lenguaje de la frase de Jelk «no venda antes de <fecha>»). Los candados de lenguaje del
// resto de la pantalla miran este texto; la zona tiene el suyo (tests/e2e/operar-decision.spec.ts). No es una prueba.
import type { Locator } from "@playwright/test";

export const textoSinDecision = (l: Locator): Promise<string> =>
  l.evaluate((el) => {
    const copia = el.cloneNode(true) as HTMLElement;
    copia.querySelectorAll("[data-decision]").forEach((n) => n.remove());
    return copia.textContent ?? "";
  });
