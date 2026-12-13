// Lo que inv_app recibe sobre umbral_senal_version (D-039 F2, decisión #6): NADA específico. Solo el SELECT general (GRANT SELECT ON ALL TABLES); el INSERT por columna
// de F1 se quitó y vuelve en F6 (/edicion/senales). Por eso la lista está vacía. UMBRAL_SENAL_VERSION_INSERT es el conjunto de columnas que inserta
// el DUEÑO de la tabla (las pruebas de integración insertan con la conexión del dueño), sin "creadaEn" (la pone la base: clock_timestamp()).
// inv_lectura, inv_ia, inv_precios e inv_alertas NO reciben nada de esta tabla. No es una prueba (no termina en .test.ts).
import type { Permiso } from "./permisos-precios";

export const UMBRAL_SENAL_VERSION_COLUMNAS = [
  "id", "version", "dividendoDiasAviso", "comisionPctAviso", "historiaDistanciaPctAviso", "puntasDiferenciaPctAviso", "puntasBandaPct", "puntasBandaToleranciaPct", "motivo", "autorId", "creadaEn",
] as const;

/** Lo que pone la base: nunca en un INSERT de inv_app. */
export const UMBRAL_SENAL_VERSION_DE_LA_BASE = ["creadaEn"] as const;

export const UMBRAL_SENAL_VERSION_INSERT = UMBRAL_SENAL_VERSION_COLUMNAS.filter((c) => !(UMBRAL_SENAL_VERSION_DE_LA_BASE as readonly string[]).includes(c));

export const PERMISOS_APP_UMBRALES_SENALES: readonly Permiso[] = [];

/** Los roles que NO tocan la tabla. */
export const ROLES_SIN_UMBRALES_SENALES = ["inv_ia", "inv_precios", "inv_alertas", "inv_lectura"] as const;
