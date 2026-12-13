// Apoyo de las pruebas de CSS de la hoja: las declaraciones de las reglas cuyo selector (de una lista separada por comas) es exactamente `selector`. No es una prueba.
export function declaraciones(fuente: string, selector: string): Record<string, string> {
  const sinComentarios = fuente.replace(/\/\*[\s\S]*?\*\//g, "");
  const salida: Record<string, string> = {};
  for (const m of sinComentarios.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!m[1]!.split(",").map((x) => x.trim()).includes(selector)) continue;
    for (const d of m[2]!.split(";")) {
      const i = d.indexOf(":");
      if (i > 0) salida[d.slice(0, i).trim()] = d.slice(i + 1).trim();
    }
  }
  return salida;
}

/** Todas las reglas de un CSS, una por bloque: su lista de selectores y sus declaraciones (sin comentarios). Una regla dentro de una @media se cuenta como una más. */
export function reglasDe(fuente: string): { readonly selectores: readonly string[]; readonly declaraciones: Readonly<Record<string, string>> }[] {
  const sinComentarios = fuente.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...sinComentarios.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => {
    const declaraciones: Record<string, string> = {};
    for (const d of m[2]!.split(";")) {
      const i = d.indexOf(":");
      if (i > 0) declaraciones[d.slice(0, i).trim()] = d.slice(i + 1).trim();
    }
    return { selectores: m[1]!.split(",").map((s) => s.trim()).filter((s) => s !== ""), declaraciones };
  });
}
