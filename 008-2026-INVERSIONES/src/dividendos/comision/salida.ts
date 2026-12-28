/**
 * Lo que imprime scripts/registrar-comision-dividendos.ts (INV-SPEC-28, F3). Puro: arma el código de salida y las líneas;
 * `emitir` (src/datos-oficiales/registro/reporte.ts) las escribe. Solo el modo, conteos, códigos, números de línea e ids
 * internos: nunca valores, fechas, especies, el correo ni el mensaje de un error (el de Prisma lleva el host de la base).
 *   0 ensayo, sin cambios o aplicado · 1 error de la base o del cifrado (salidaError) · 2 uso o archivo ilegible ·
 *   3 rechazado o archivo demasiado grande (no escribió nada).
 * En producción (NODE_ENV=production, la vía B) todo fallo termina con PARE_VIA_B y el ensayo dice repetir por el sobre.
 * Solo informa el estado de la carga.
 */
import { bien, fallo, lineasHallazgos, type OpcionesSalida, type SalidaCli } from "../../datos-oficiales/registro/reporte";
import type { Hallazgo } from "../../datos-oficiales/registro/hallazgos";
import { MAX_BYTES_COMISION } from "./csv";
import type { ConteosDeshacer, ResultadoDeshacer } from "./deshacer";
import type { ConteosComision } from "./planificar";
import type { ModoComision, ResultadoRegistrar } from "./registrar";

const QUE_REVISAR: Readonly<Record<string, string>> = {
  USUARIO_NO_AUTORIZADO: "el correo no es el de un dueño activo",
  FECHA_FUTURA: "la fecha es posterior a hoy",
  NEMOTECNICO_FORMATO: "la especie lleva solo letras y números (de 2 a 20)",
  ESPECIE_DESCONOCIDA: "esa especie no está registrada: este comando no crea especies",
  FUENTE_DESCONOCIDA: "la fuente es APP_TRII, exacta",
  VALOR_NO_POSITIVO: "el neto va sin signo y mayor que 0",
  NUMERO_FORMATO: "el neto va con punto decimal, sin miles, signo de pesos ni exponente",
  NUMERO_PRECISION: "el neto admite hasta 4 decimales",
  FILA_REPETIDA: "dos filas con la misma fecha y especie (un dividendo, un neto)",
  AMBIGUO: "hay más de un dividendo con esa fecha y especie: no se sabe a cuál va el neto; avise al CEO de 008",
  NETO_MAYOR_QUE_ARCHIVO: "el neto no puede pasar del valor del dividendo cargado del archivo de Trii: revise la cifra",
  REAL_DIVERGENTE:
    "ese dividendo ya tiene un valor real cargado (o un ajuste manual) distinto: para corregirlo, primero `--deshacer --carga <id>` de la carga que lo escribió y después este CSV",
  CONFLICTO_CONCURRENTE: "otra carga chocó con esta",
  CARGA_NO_ENCONTRADA: "esa carga no existe o no es de este comando",
  CARGA_NO_REVERTIBLE: "esa carga no está en CARGADO ni en REVERTIDO",
};

function explicaciones(hallazgos: readonly Hallazgo[]): string[] {
  const codigos = [...new Set(hallazgos.map((h) => h.codigo))].filter((c) => QUE_REVISAR[c] !== undefined);
  return codigos.map((c) => `   ${c}: ${QUE_REVISAR[c]}.`);
}

const modoTexto = (modo: ModoComision): string => (modo === "ENSAYO" ? "ENSAYO (no escribe nada)" : "APLICAR (escribe en la base)");
const rechazo = (r: { readonly modo: ModoComision; readonly total: number; readonly hallazgos: readonly Hallazgo[] }, encabezado: string, o: OpcionesSalida): SalidaCli =>
  fallo(o, 3, [`❌ Rechazado, no se escribió nada · ${r.total} hallazgo(s):`, ...lineasHallazgos(r.hallazgos, r.total), ...explicaciones(r.hallazgos)], [encabezado]);

const listoDice = (o: OpcionesSalida): string =>
  o.produccion
    ? "Resultado: listo; no se escribió nada. Para registrarlo, repita por la vía B con --aplicar en la cabecera del sobre"
    : "Resultado: listo para --aplicar; no se escribió nada";

const conciliarDespues = (o: OpcionesSalida): string =>
  o.produccion
    ? "Siguiente paso (vía B, §11 del runbook): `cargar-prod.sh conciliar-certificacion` de cada corte posterior a los pagos ajustados."
    : "Siguiente paso: `npx tsx scripts/conciliar-certificacion.ts --fecha-corte <corte>` de cada corte posterior a los pagos ajustados.";

const lineaConteos = (c: ConteosComision, modo: ModoComision): string =>
  `Filas con dividendo: ${c.filas} · ${modo === "ENSAYO" ? "por registrar" : "registradas"}: nuevos ${c.nuevos}, corrigen un estimado ${c.corrigeEstimado} · sin cambios: ${c.sinCambios} (iguales al estimado: ${c.igualAlEstimado})`;

const lineaOmitidos = (c: ConteosComision): string => `Sin dividendo (se omiten, nunca se crea uno): ${c.sinDividendo} · ajustes huérfanos de la categoría: ${c.huerfanos}`;

function cierreRegistrar(r: Extract<ResultadoRegistrar, { readonly conteos: ConteosComision }>, o: OpcionesSalida): string[] {
  if (r.estado === "SIN_CAMBIOS") return ["Resultado: ya estaba todo registrado; no se escribió nada"];
  if (r.estado === "LISTO") return [listoDice(o)];
  const deshacer = o.produccion
    ? `Para deshacerla: \`cargar-prod.sh deshacer-comision-dividendos\` con --carga ${r.cargaId} (compensa, no borra).`
    : `Para deshacerla: --deshacer --carga ${r.cargaId} (compensa, no borra).`;
  return [`Resultado: aplicado · carga ${r.cargaId}`, conciliarDespues(o), deshacer];
}

export function salidaRegistrar(r: ResultadoRegistrar, o: OpcionesSalida): SalidaCli {
  const encabezado = `Comisión de dividendos de Trii · ${modoTexto(r.modo)}`;
  if (r.estado === "RECHAZADO") return rechazo(r, encabezado, o);
  return bien([encabezado, lineaConteos(r.conteos, r.modo), lineaOmitidos(r.conteos), ...cierreRegistrar(r, o)]);
}

const lineaDeshacer = (id: string, c: ConteosDeshacer): string => `Carga ${id} · ajustes de la carga: ${c.ajustes} · por compensar: ${c.porCompensar} · ya compensados: ${c.yaCompensados}`;

export function salidaDeshacer(r: ResultadoDeshacer, o: OpcionesSalida): SalidaCli {
  const encabezado = `Deshacer la carga de la comisión de dividendos · ${modoTexto(r.modo)}`;
  if (r.estado === "RECHAZADO") return rechazo(r, encabezado, o);
  const cierre =
    r.estado === "SIN_CAMBIOS"
      ? ["Resultado: ya estaba deshecho; no se escribió nada"]
      : r.estado === "LISTO"
        ? [listoDice(o)]
        : [`Resultado: deshecho · carga ${r.cargaId} en REVERTIDO; cada dividendo vuelve a su estimado (o a 0)`, conciliarDespues(o)];
  return bien([encabezado, lineaDeshacer(r.cargaId, r.conteos), ...cierre]);
}

/** El archivo no se pudo leer: 3 si pasa del tope (no se tocó la base), 2 si no es un archivo regular legible. */
export function salidaArchivoComision(codigo: "ARCHIVO_ILEGIBLE" | "ARCHIVO_NO_REGULAR" | "ARCHIVO_DEMASIADO_GRANDE", o: OpcionesSalida): SalidaCli {
  if (codigo === "ARCHIVO_DEMASIADO_GRANDE") return fallo(o, 3, [`❌ ARCHIVO_DEMASIADO_GRANDE · el CSV pasa de ${MAX_BYTES_COMISION} bytes; no se tocó la base.`]);
  return fallo(o, 2, [`❌ ${codigo} · no se pudo leer el CSV indicado (debe ser un archivo regular); no se tocó la base.`]);
}
