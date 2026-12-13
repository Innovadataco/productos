// Ayuda de los e2e: los textos visibles de una región cuyo contraste contra su fondo opaco queda bajo AA (4,5 : 1; 3 : 1 si el texto es grande: 24 px o más,
// o 18,66 px o más en negrita). Mira cada elemento con texto propio y a la vista (sin `display: none` ni `visibility: hidden`, y fuera de un `<details>`
// cerrado salvo su `summary`). Devuelve cuántos revisó y una descripción de cada uno que no cumple. Datos inventados; no es una prueba.
import type { Locator } from "@playwright/test";

export const AA_TEXTO = 4.5;
export const AA_TEXTO_GRANDE = 3;

export const bajoAA = (r: Locator) =>
  r.evaluate((raiz, [normal, grande]) => {
    // `getComputedStyle` da «rgb(…)», «rgba(…)» o, para un `color-mix` (los rótulos de la gráfica), «color(srgb 1 1 1 / 0.85)» con los canales de 0 a 1.
    const rgba = (c: string) => {
      const n = (c.match(/[\d.]+(?:e-?\d+)?/g) ?? []).map(Number);
      return c.startsWith("color(") ? [...n.slice(0, 3).map((v) => v * 255), ...n.slice(3)] : n;
    };
    const lum = ([rr, g, b]: number[]) => {
      const f = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * f(rr!) + 0.7152 * f(g!) + 0.0722 * f(b!);
    };
    const visible = (el: Element) => {
      const caja = el.getBoundingClientRect();
      if (caja.width === 0 || caja.height === 0) return false;
      for (let n: Element | null = el; n; n = n.parentElement) {
        const e = getComputedStyle(n);
        if (e.display === "none" || e.visibility === "hidden") return false;
        if (n instanceof HTMLDetailsElement && !n.open && n.querySelector(":scope > summary")?.contains(el) !== true) return false;
      }
      return true;
    };
    const fallos: string[] = [];
    let revisados = 0;
    for (const el of [raiz, ...raiz.querySelectorAll("*")]) {
      const propio = [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").trim() !== "").map((n) => (n.textContent ?? "").trim()).join(" ");
      if (propio === "" || !visible(el)) continue;
      revisados += 1;
      const e = getComputedStyle(el);
      let fondo: Element | null = el;
      while (fondo && (rgba(getComputedStyle(fondo).backgroundColor)[3] ?? 1) === 0) fondo = fondo.parentElement;
      const bg = fondo ? getComputedStyle(fondo).backgroundColor : getComputedStyle(document.body).backgroundColor;
      const [l1, l2] = [lum(rgba(e.color)), lum(rgba(bg))].sort((x, y) => y - x);
      const razon = (l1! + 0.05) / (l2! + 0.05);
      const px = parseFloat(e.fontSize);
      const esGrande = px >= 24 || (px >= 18.66 && Number(e.fontWeight) >= 700);
      if (razon < (esGrande ? grande : normal)) fallos.push(`${el.tagName.toLowerCase()}.${String(el.className)} «${propio.slice(0, 40)}» ${razon.toFixed(2)}:1 (${px}px)`);
    }
    return { revisados, fallos };
  }, [AA_TEXTO, AA_TEXTO_GRANDE] as const);
