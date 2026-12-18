// Lo que inv_app recibe sobre umbral_senal_version (D-039 F6): el SELECT general (GRANT SELECT ON ALL TABLES) y UN INSERT por columna con las de
// UMBRAL_SENAL_VERSION_INSERT, sin "creadaEn" (la pone la base: clock_timestamp()). Es el único camino de escritura de la tabla (src/app/edicion/senales/crear.ts).
// Nada de UPDATE, DELETE ni TRUNCATE. inv_lectura, inv_ia, inv_precios e inv_alertas NO reciben nada de esta tabla. No es una prueba (no termina en .test.ts).
import type { Permiso } from "./permisos-precios";

export const UMBRAL_SENAL_VERSION_COLUMNAS = [
  "id", "version", "dividendoDiasAviso", "comisionPctAviso", "historiaDistanciaPctAviso", "puntasDiferenciaPctAviso", "puntasBandaPct", "puntasBandaToleranciaPct", "motivo", "autorId", "creadaEn",
] as const;

/** Lo que pone la base: nunca en un INSERT de inv_app. */
export const UMBRAL_SENAL_VERSION_DE_LA_BASE = ["creadaEn"] as const;

export const UMBRAL_SENAL_VERSION_INSERT = UMBRAL_SENAL_VERSION_COLUMNAS.filter((c) => !(UMBRAL_SENAL_VERSION_DE_LA_BASE as readonly string[]).includes(c));

export const PERMISOS_APP_UMBRALES_SENALES: readonly Permiso[] = [{ tabla: "umbral_senal_version", privilegio: "INSERT", columnas: UMBRAL_SENAL_VERSION_INSERT }];

/** Los roles que NO tocan la tabla. */
export const ROLES_SIN_UMBRALES_SENALES = ["inv_ia", "inv_precios", "inv_alertas", "inv_lectura"] as const;
