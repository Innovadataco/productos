/**
 * registrar-comision-dividendos (INV-SPEC-28, F3): el CSV con el neto real que Trii paga de cada dividendo. Ensayo por
 * defecto (valida y planifica contra la base, sin escribir); con `aplicar`, escribe por el camino único (guardar.ts) en
 * una sola transacción. Todo o nada: con un solo hallazgo no se escribe nada (tampoco una carga RECHAZADA).
 * - El llavero va primero, en los dos modos: sin claves de cifrado no se toca la base.
 * - Solo el dueño activo (buscarDueno). Este comando no crea dividendos ni especies.
 * El resultado lleva solo el modo, conteos, códigos, números de línea y ids internos: nunca valores, fechas, especies ni
 * el correo (los imprime salida.ts).
 */
import type { PrismaClient } from "@prisma/client";
import { obtenerLlavero, type Llavero } from "../../cifrado/llavero";
import { enTodoElArchivo, recortar, type Hallazgo } from "../../datos-oficiales/registro/hallazgos";
import { buscarDueno } from "../../plan/importar/base";
import { fechaEnBogota } from "../../precios/horario";
import { leerCsvComision } from "./csv";
import { guardarComision, planificarContraBase } from "./guardar";
import { hayCambios, type ConteosComision } from "./planificar";

export interface EntradaRegistrar {
  readonly contenido: Uint8Array;
  readonly email: string;
  readonly aplicar: boolean;
}

export interface OpcionesRegistrar {
  /** Reloj (pruebas); por defecto, ahora. Una fila posterior a hoy en Bogotá se rechaza. */
  readonly ahora?: Date;
  readonly llavero?: Llavero;
}

export type ModoComision = "ENSAYO" | "APLICAR";

export type ResultadoRegistrar =
  | { readonly modo: ModoComision; readonly estado: "RECHAZADO"; readonly total: number; readonly hallazgos: readonly Hallazgo[] }
  | {
      readonly modo: ModoComision;
      /** LISTO: el ensayo tiene algo por escribir · SIN_CAMBIOS: ya estaba todo · APLICADO: se escribió. */
      readonly estado: "LISTO" | "SIN_CAMBIOS" | "APLICADO";
      readonly conteos: ConteosComision;
      readonly cargaId: string | null;
    };

export async function registrarComision(db: PrismaClient, e: EntradaRegistrar, o: OpcionesRegistrar = {}): Promise<ResultadoRegistrar> {
  const llavero = o.llavero ?? obtenerLlavero();
  const modo: ModoComision = e.aplicar ? "APLICAR" : "ENSAYO";
  const rechazo = (hallazgos: readonly Hallazgo[]): ResultadoRegistrar => ({ modo, estado: "RECHAZADO", ...recortar(hallazgos) });
  const csv = leerCsvComision(e.contenido, fechaEnBogota(o.ahora ?? new Date()));
  if (!csv.ok) return rechazo(csv.hallazgos);
  const usuarioId = await buscarDueno(db, e.email);
  if (!usuarioId) return rechazo([enTodoElArchivo("USUARIO_NO_AUTORIZADO")]);
  if (!e.aplicar) {
    const { hallazgos, conteos } = await planificarContraBase(db, csv.filas);
    if (hallazgos.length > 0) return rechazo(hallazgos);
    return { modo, estado: hayCambios(conteos) ? "LISTO" : "SIN_CAMBIOS", conteos, cargaId: null };
  }
  const r = await guardarComision(db, { usuarioId, sha256: csv.sha256, filas: csv.filas, llavero });
  if (r.estado === "RECHAZADO") return rechazo(r.hallazgos);
  return { modo, estado: r.estado, conteos: r.conteos, cargaId: r.estado === "APLICADO" ? r.cargaId : null };
}
