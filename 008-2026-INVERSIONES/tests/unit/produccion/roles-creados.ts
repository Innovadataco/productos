// Apoyo de las pruebas de roles: los roles que crean crear-roles-prod.sql y crear-roles-prod.sh. No es una prueba (no termina en .test.ts).

/** Los roles que crean los dos archivos (sin sus comentarios, que van en líneas enteras). */
export const rolesCreados = (sql: string, sh: string): string[] =>
  [sql.replace(/^\s*--.*$/gm, ""), sh.replace(/^\s*#.*$/gm, "")].flatMap((t) => [...t.matchAll(/\bCREATE\s+ROLE\s+([a-z_]+)/g)].map((m) => m[1]!));
