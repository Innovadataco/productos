/**
 * El estado del día de la captura de dividendos, para que corra UNA vez por día de Colombia y sin pasarse de los topes con Yahoo (cuya IP se
 * comparte con PI):
 * - TOPE_ESPECIES_CORRIDA: a lo sumo 20 especies (20 peticiones) por corrida.
 * - TOPE_PETICIONES_DIA: a lo sumo 60 peticiones por día de Colombia (tres corridas llenas).
 * Lo lleva un archivo de la huella (`dividendos-dia`, en la carpeta de estado del servicio: un tmpfs que se vacía al reiniciar, y entonces la
 * cuenta del día vuelve a empezar). Guarda el día, las peticiones hechas y si la corrida del día ya se hizo. Mismo patrón que el contador del
 * intradía (`intradia-dia`). Sin carpeta de estado (en el Mac, sin el servicio) no hay estado: ni guarda de una vez por día ni tope diario.
 */
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { ESTADO_DIR_POR_DEFECTO, escribirAtomico, leerClaveValor } from "../../servicio-precios/estado";

export const ARCHIVO_ESTADO_DIA = "dividendos-dia";
export const TOPE_ESPECIES_CORRIDA = 20;
export const TOPE_PETICIONES_DIA = 60;

export interface EstadoDia {
  /** Peticiones ya hechas en ese día de Colombia; 0 si es otro día o no hay dato. */
  readonly peticiones: number;
  /** ¿La corrida de ese día ya se hizo? */
  readonly hecho: boolean;
}

export interface EstadoDividendos {
  leer(dia: string): Promise<EstadoDia>;
  guardar(dia: string, estado: EstadoDia): Promise<void>;
}

const DIA_RE = /^\d{4}-\d{2}-\d{2}$/;
/** Lo que lee un archivo ilegible: más peticiones que cualquier tope y sin corrida hecha (falla cerrada: es más prudente no pedir que pedir sin cuenta). */
const ILEGIBLE: EstadoDia = { peticiones: Number.POSITIVE_INFINITY, hecho: false };
const SIN_DATO: EstadoDia = { peticiones: 0, hecho: false };

/** El estado en un archivo de `dir`; null si la carpeta no existe. */
export async function estadoEnArchivo(dir: string = ESTADO_DIR_POR_DEFECTO): Promise<EstadoDividendos | null> {
  const info = await stat(dir).catch(() => null);
  if (!info?.isDirectory()) return null;
  return {
    async leer(dia) {
      const texto = await readFile(path.join(dir, ARCHIVO_ESTADO_DIA), "utf8").catch((e: NodeJS.ErrnoException) => {
        if (e.code === "ENOENT") return null; // todavía no hay estado: sin dato
        throw e;
      });
      if (texto === null) return SIN_DATO;
      const campos = leerClaveValor(texto);
      const total = Number(campos.peticiones);
      const legible = DIA_RE.test(campos.dia ?? "") && /^\d+$/.test(campos.peticiones ?? "") && Number.isSafeInteger(total) && (campos.hecho === "0" || campos.hecho === "1");
      if (!legible) return ILEGIBLE;
      return campos.dia === dia ? { peticiones: total, hecho: campos.hecho === "1" } : SIN_DATO;
    },
    guardar: (dia, estado) => escribirAtomico(dir, ARCHIVO_ESTADO_DIA, { dia, peticiones: estado.peticiones, hecho: estado.hecho ? 1 : 0 }),
  };
}
