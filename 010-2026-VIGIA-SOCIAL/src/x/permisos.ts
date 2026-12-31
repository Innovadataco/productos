/** Lista cerrada: solo lectura. El agente no puede publicar (regla dura 1 de AGENTS.md). */
export const PERMISOS = Object.freeze(["tweet.read", "users.read", "offline.access"] as const);
export type Permiso = (typeof PERMISOS)[number];

export type RevisionPermisos =
  | { readonly valido: true; readonly permisos: readonly Permiso[] }
  | { readonly valido: false; readonly motivo: "ausente" | "falta" | "sobra" };

export function revisarPermisos(scope: unknown): RevisionPermisos {
  const dados = typeof scope === "string" ? scope.split(/\s+/).filter(Boolean) : [];
  if (dados.length === 0) return { valido: false, motivo: "ausente" };
  // «sobra» se mira primero: un permiso de más pesa más que uno que falte.
  const permitidos: readonly string[] = PERMISOS;
  if (dados.some((p) => !permitidos.includes(p))) return { valido: false, motivo: "sobra" };
  if (PERMISOS.some((p) => !dados.includes(p))) return { valido: false, motivo: "falta" };
  return { valido: true, permisos: PERMISOS };
}
