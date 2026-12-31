import { createHash } from "node:crypto";

/** Huella corta de un contenido: igual contenido, igual huella. No protege nada; solo identifica. */
export const huella = (contenido: unknown, largo: number): string =>
  createHash("sha256").update(JSON.stringify(contenido)).digest("hex").slice(0, largo);
