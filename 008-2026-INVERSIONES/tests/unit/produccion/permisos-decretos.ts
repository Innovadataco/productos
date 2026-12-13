// Lista única de lo que inv_app recibe para registrar decretos desde /edicion/decretos (D1): la usan
// tests/unit/produccion/privilegios.test.ts y privilegios-decretos.test.ts (contra el texto de docker/migrador/privilegios.sql)
// y roles-base.test.ts (contra una PostgreSQL 16 real, solo CI). No es una prueba (no termina en .test.ts).
//
// El camino único (src/datos-oficiales/decretos/guardar.ts) escribe en cuatro tablas, todo POR COLUMNA y sin instantes:
//  - carga_archivo: INSERT de lo que crearCarga manda (sin "cargadoEn", que pone la base, ni lo de la reversión ni "errores");
//  - fila_fuente y fila_de_carga: INSERT de todas sus columnas (no tienen instantes);
//  - dividendo_decretado: INSERT sin "registradoEn" (lo fija inv_solo_retiro) ni "reemplazadoEn" (nace vigente), y UPDATE
//    solo de "reemplazadoEn" (retirar la versión anterior; inv_solo_retiro compara el resto y fecha el retiro).
import type { Permiso } from "./permisos-precios";

export const CARGA_ARCHIVO_INSERT = ["id", "tipoFuente", "nombreArchivo", "sha256", "estado", "filasTotal", "filasNuevas", "filasRepetidas", "cargadoPorId"] as const;
export const FILA_FUENTE_INSERT = ["id", "tipoFuente", "claveNatural", "ocurrencia", "primeraCargaId", "primeraFilaNo", "crudo"] as const;
export const FILA_DE_CARGA_INSERT = ["cargaId", "filaNo", "filaFuenteId"] as const;
export const DIVIDENDO_DECRETADO_INSERT = [
  "id", "filaFuenteId", "instrumentoId", "tipo", "valorPorAccion", "fechaAnuncio", "cuota", "fechaEx", "fechaPago", "moneda", "referenciaOficial", "nota",
  "version", "anulada", "registradoPorId",
] as const;

export const PERMISOS_APP_DECRETOS: readonly Permiso[] = [
  { tabla: "carga_archivo", privilegio: "INSERT", columnas: CARGA_ARCHIVO_INSERT },
  { tabla: "fila_fuente", privilegio: "INSERT", columnas: FILA_FUENTE_INSERT },
  { tabla: "fila_de_carga", privilegio: "INSERT", columnas: FILA_DE_CARGA_INSERT },
  { tabla: "dividendo_decretado", privilegio: "INSERT", columnas: DIVIDENDO_DECRETADO_INSERT },
  { tabla: "dividendo_decretado", privilegio: "UPDATE", columnas: ["reemplazadoEn"] },
];

/** Lo que inv_app NO puede nombrar en esas tablas: los instantes que pone la base y lo de la reversión de una carga. */
export const PROHIBIDAS_APP_DECRETOS: Readonly<Record<string, readonly string[]>> = {
  carga_archivo: ["cargadoEn", "revertidaEn", "revertidaPorId", "errores", "fechaCorte"],
  dividendo_decretado: ["registradoEn"],
};
