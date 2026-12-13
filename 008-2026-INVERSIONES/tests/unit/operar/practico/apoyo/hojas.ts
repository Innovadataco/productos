// Ayuda de las pruebas del resultado práctico: recorre una vista y entrega sus hojas de texto (y falla si hay algo que no sea texto).
export function hojas(v: unknown, ruta = "vista"): { readonly ruta: string; readonly texto: string }[] {
  if (typeof v === "string") return [{ ruta, texto: v }];
  // Las marcas (booleanos, como `alerta`) no son texto, pero tampoco datos: pasan.
  if (v === null || typeof v === "boolean") return [];
  if (Array.isArray(v)) return v.flatMap((x, i) => hojas(x, `${ruta}[${i}]`));
  if (typeof v === "object") return Object.entries(v as Record<string, unknown>).flatMap(([k, x]) => hojas(x, `${ruta}.${k}`));
  throw new TypeError(`${ruta}: la vista práctica lleva solo texto y marcas (llegó ${typeof v}).`);
}
export const textos = (v: unknown): string[] => hojas(v).map((h) => h.texto);
