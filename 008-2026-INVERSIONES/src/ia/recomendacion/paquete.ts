/**
 * El PAQUETE de RECOMENDACION por secciones: `{tipo, version:"hechos-v3", hoy, secciones:{A:{ID:{v,p}},…}}` y su validación de
 * FORMA CERRADA. Sin texto libre del dueño: solo ids del catálogo; `v` es número finito, fecha o enum; `p` es una línea de
 * texto que debe ser EXACTAMENTE la que escribe el código (`presentar`). Con `CALIDAD_<sección>` = DATOS_INSUFICIENTES la
 * sección no trae cifras. El paquete, en JSON canónico, no pasa de `TAMANO_MAXIMO_PAQUETE` caracteres.
 */
import { VERSION_HECHOS_V3 } from "@/ia/contrato";
import { esDiaIso, esObjetoPlano, soloCampos } from "@/ia/formas";
import { jsonCanonico } from "@/ia/hash";
import { SECCIONES, SECCIONES_CON_CALIDAD, entradaDeId, presentacionDe, valorValido, type Dato, type Seccion } from "./ids";

export const VERSION_PAQUETE_RECO = VERSION_HECHOS_V3;
export const TAMANO_MAXIMO_PAQUETE = 9500;
export const LARGO_MAX_PRESENTACION = 60;

export interface PaqueteReco {
  readonly tipo: "RECOMENDACION";
  readonly version: typeof VERSION_PAQUETE_RECO;
  readonly hoy: string;
  readonly secciones: Readonly<Partial<Record<Seccion, Readonly<Record<string, Dato>>>>>;
}

export type CodigoErrorPaqueteReco =
  | "FORMA" | "TIPO" | "VERSION" | "HOY" | "SECCION_DESCONOCIDA" | "ID_FUERA_DE_CATALOGO" | "ID_EN_SECCION_EQUIVOCADA"
  | "DATO_FORMA" | "PRESENTACION_INVALIDA" | "VALOR_INVALIDO" | "PRESENTACION_NO_COINCIDE" | "CALIDAD_FALTA"
  | "CIFRAS_CON_DATOS_INSUFICIENTES" | "TAMANO";

/** Error de forma del paquete: lleva solo el código y el id, nunca el valor. */
export class ErrorPaqueteReco extends Error {
  constructor(readonly codigo: CodigoErrorPaqueteReco, readonly id?: string) {
    super(id === undefined ? codigo : `${codigo}: ${id}`);
    this.name = "ErrorPaqueteReco";
  }
}

const UNA_LINEA = /^[^\r\n\u2028\u2029]+$/u;

function validarDato(id: string, dato: unknown, seccion: Seccion): void {
  const e = entradaDeId(id);
  if (e === null) throw new ErrorPaqueteReco("ID_FUERA_DE_CATALOGO", id);
  if (e.seccion !== seccion) throw new ErrorPaqueteReco("ID_EN_SECCION_EQUIVOCADA", id);
  if (!esObjetoPlano(dato) || !soloCampos(dato, ["v", "p"]) || !("v" in dato) || !("p" in dato)) throw new ErrorPaqueteReco("DATO_FORMA", id);
  const { v, p } = dato;
  if (typeof p !== "string" || p.length === 0 || p.length > LARGO_MAX_PRESENTACION || !UNA_LINEA.test(p)) throw new ErrorPaqueteReco("PRESENTACION_INVALIDA", id);
  if (!valorValido(e, v)) throw new ErrorPaqueteReco("VALOR_INVALIDO", id);
  if (presentacionDe(e, v) !== p) throw new ErrorPaqueteReco("PRESENTACION_NO_COINCIDE", id);
}

function validarSeccion(clave: Seccion, ids: unknown): void {
  if (!esObjetoPlano(ids)) throw new ErrorPaqueteReco("FORMA");
  for (const [id, dato] of Object.entries(ids)) validarDato(id, dato, clave);
  if (!SECCIONES_CON_CALIDAD.includes(clave)) return;
  const calidad = ids[`CALIDAD_${clave}`] as Dato | undefined;
  if (calidad === undefined) throw new ErrorPaqueteReco("CALIDAD_FALTA", clave);
  if (calidad.v === "DATOS_INSUFICIENTES" && Object.keys(ids).length > 1) throw new ErrorPaqueteReco("CIFRAS_CON_DATOS_INSUFICIENTES", clave);
}

/** Valida la forma cerrada del paquete y lo devuelve tal cual. Lanza `ErrorPaqueteReco` con un código. */
export function validarPaqueteReco(paquete: unknown): PaqueteReco {
  if (!esObjetoPlano(paquete) || !soloCampos(paquete, ["tipo", "version", "hoy", "secciones"]) || !esObjetoPlano(paquete.secciones)) throw new ErrorPaqueteReco("FORMA");
  if (paquete.tipo !== "RECOMENDACION") throw new ErrorPaqueteReco("TIPO");
  if (paquete.version !== VERSION_PAQUETE_RECO) throw new ErrorPaqueteReco("VERSION");
  if (typeof paquete.hoy !== "string" || !esDiaIso(paquete.hoy)) throw new ErrorPaqueteReco("HOY");
  const secciones = paquete.secciones;
  for (const clave of Object.keys(secciones)) if (!(SECCIONES as readonly string[]).includes(clave)) throw new ErrorPaqueteReco("SECCION_DESCONOCIDA", clave);
  const a = secciones.A;
  if (!esObjetoPlano(a) || !("OP_LADO" in a) || !("OP_ESPECIE" in a)) throw new ErrorPaqueteReco("FORMA", "A");
  for (const clave of SECCIONES) if (clave in secciones) validarSeccion(clave, secciones[clave]);
  if (jsonCanonico(paquete).length > TAMANO_MAXIMO_PAQUETE) throw new ErrorPaqueteReco("TAMANO");
  return paquete as unknown as PaqueteReco;
}
