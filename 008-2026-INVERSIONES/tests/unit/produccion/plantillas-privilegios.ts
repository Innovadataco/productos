// Análisis de las plantillas de docker/migrador/privilegios.sql (forma B, VB del Líder 09-12): lo que no encaja devuelve su motivo.
//   - un solo DO; dentro, primero las sentencias de inv_app SUELTAS (fuera de todo IF) y después, una o más veces,
//     `IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '<rol opcional>') THEN <GRANT/REVOKE solo de ese rol> END IF;`
//   - cada GRANT y REVOKE abre y cierra en una línea y termina en `TO|FROM <rol>;`.
// Es un candado de TEXTO de las pruebas unitarias; el filtro de la imagen (lista-blanca-privilegios.mjs) es otro y no depende de este.
export const ROLES_OPCIONALES = ["inv_precios", "inv_ia", "inv_alertas", "inv_lectura"] as const;

const PLANTILLA = /^IF EXISTS \(SELECT 1 FROM pg_roles WHERE rolname = '([A-Za-z0-9_]+)'\) THEN$/;
const NEUTRAS = new Set(["DO $$", "BEGIN", "END", "$$;"]);

export function violacionesDePlantillas(sql: string): string[] {
  const motivos: string[] = [];
  let bloque: string | null = null;
  let hubo = false;
  const lineas = sql.replace(/--.*$/gm, "").split("\n").map((l) => l.trim()).filter((l) => l !== "");
  for (const linea of lineas) {
    const abre = PLANTILLA.exec(linea);
    if (abre) {
      const rol = abre[1]!;
      if (bloque !== null) motivos.push(`plantilla anidada: «${rol}» dentro de la de ${bloque}`);
      if (!(ROLES_OPCIONALES as readonly string[]).includes(rol)) motivos.push(`plantilla de un rol que no es de los cuatro: ${rol}`);
      bloque = rol;
      hubo = true;
    } else if (linea === "END IF;") {
      if (bloque === null) motivos.push("END IF; sin plantilla abierta");
      bloque = null;
    } else if (/^(GRANT|REVOKE)\b/.test(linea)) {
      const destino = /\b(?:TO|FROM)\s+([A-Za-z0-9_]+);$/.exec(linea)?.[1];
      if (destino === undefined) motivos.push(`sentencia sin destinatario en su última línea: ${linea.slice(0, 60)}`);
      else if (bloque !== null && destino !== bloque) motivos.push(`${destino} dentro de la plantilla de ${bloque}: ${linea.slice(0, 60)}`);
      else if (bloque === null && destino !== "inv_app") motivos.push(`sentencia suelta para ${destino} (solo inv_app va suelta): ${linea.slice(0, 60)}`);
      else if (bloque === null && hubo) motivos.push(`inv_app después de la primera plantilla: ${linea.slice(0, 60)}`);
    } else if (!NEUTRAS.has(linea)) {
      motivos.push(`forma que B no admite: ${linea.slice(0, 60)}`);
    }
  }
  if (bloque !== null) motivos.push(`plantilla de ${bloque} sin cerrar`);
  return motivos;
}
