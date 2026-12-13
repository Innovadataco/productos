// Lista única de lo que inv_app recibe para guardar las simulaciones del dueño (D-038, R1) y de lo que inv_lectura (el rol de
// lectura del Líder) recibe: la usan tests/unit/produccion/privilegios.test.ts (contra el texto de docker/migrador/privilegios.sql),
// tests/integracion/apoyo/rol-simulaciones.ts y tests/integracion/operar/simulacion-guardada-tabla.test.ts (contra PostgreSQL).
// No es una prueba (no termina en .test.ts).
//
// inv_app: INSERT POR COLUMNA con todas las columnas de la tabla MENOS "numero" y "creadaEn" (los pone la base: la secuencia y
// clock_timestamp()); SELECT y USAGE de la secuencia por los GRANT generales (ON ALL TABLES y ON ALL SEQUENCES). Nada de UPDATE, DELETE, TRUNCATE ni REFERENCES.
// inv_lectura: SELECT de la tabla ENTERA y nada más (ni otras tablas ni la secuencia); del esquema, solo USAGE.
import type { Permiso } from "./permisos-precios";

export const SIMULACION_GUARDADA_COLUMNAS = [
  "id", "numero", "creadaEn", "usuarioId", "instrumentoId", "nemotecnico", "lado", "cantidad", "precioLimite", "comisionista", "saldo",
  "fuentePrecio", "precioUsado", "semilla", "trayectorias", "huella", "formato", "entradas", "precio", "versiones", "resultado",
] as const;

/** Lo que pone la base: nunca en un INSERT de inv_app. */
export const SIMULACION_GUARDADA_DE_LA_BASE = ["numero", "creadaEn"] as const;

export const SIMULACION_GUARDADA_INSERT = SIMULACION_GUARDADA_COLUMNAS.filter((c) => !(SIMULACION_GUARDADA_DE_LA_BASE as readonly string[]).includes(c));

export const PERMISOS_APP_SIMULACIONES: readonly Permiso[] = [
  { tabla: "simulacion_guardada", privilegio: "INSERT", columnas: SIMULACION_GUARDADA_INSERT },
];

/** Los roles de servicio que NO leen la tabla (un jsonb no admite permisos por columna: queda entera fuera). */
export const ROLES_SIN_SIMULACIONES = ["inv_ia", "inv_precios", "inv_alertas"] as const;
