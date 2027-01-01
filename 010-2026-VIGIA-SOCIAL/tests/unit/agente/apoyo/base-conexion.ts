/** Una «base» de un cliente con su llave y a lo sumo unas filas de X: lo que toca una ronda de la conexión. */
import type { Transaccion } from "@/db/con-cliente";
import { vivasSegun, type FilaSimulada } from "../../conexion-x/apoyo/consultas-simuladas";

const enCamello = (columna: string) => columna.replace(/_([a-z])/g, (_, letra: string) => letra.toUpperCase());

/** Aplica un `UPDATE x_autorizacion SET … WHERE id = $n AND estado = $m` a las filas. */
function actualizar(filas: FilaSimulada[], sql: string, valores: readonly unknown[]): number {
  const [, asignaciones, id] = /SET (.*) WHERE id = \$(\d+)/s.exec(sql)!;
  const fila = filas.find((f) => f.id === valores[Number(id) - 1])!;
  for (const parte of asignaciones!.split(", ")) {
    const [, columna, marca] = /^(\w+) = (?:string_to_array\()?(NULL|\$\d+)/.exec(parte)!;
    const valor = marca === "NULL" ? null : valores[Number(marca!.slice(1)) - 1];
    fila[enCamello(columna!)] = columna!.endsWith("_en") && valor !== null ? new Date(valor as string) : valor;
  }
  return 1;
}

export interface OpcionesBaseConexion {
  readonly clienteId: string;
  readonly filas?: readonly FilaSimulada[];
  /** Nula: el cliente no tiene una llave vigente. */
  readonly llave: { readonly version: number; readonly sobre: unknown; readonly kidMaestra: string } | null;
}

export function crearBaseConexion({ clienteId, filas = [], llave }: OpcionesBaseConexion) {
  const guardadas = filas.map((f) => ({ ...f }));
  const escrito: string[] = [];
  let vigente = llave;
  let falla: Error | undefined;
  const tx = {
    $queryRaw: async (partes: TemplateStringsArray, ...valores: unknown[]) => {
      const sql = partes.join("?");
      if (sql.includes("current_setting('app.cliente_id'")) return [{ es: valores[0] === clienteId }];
      if (sql.includes("FROM llave_cliente")) return vigente ? [vigente] : [];
      return [];
    },
    $queryRawUnsafe: async (sql: string, ...valores: unknown[]) => vivasSegun(guardadas, sql, valores),
    $executeRaw: async (partes: TemplateStringsArray) => {
      // El borrado de intentos vencidos es del paso «apartar».
      if (falla && partes.join("?").includes("DELETE FROM x_intento")) throw falla;
      return 1;
    },
    $executeRawUnsafe: async (sql: string, ...valores: unknown[]) => {
      escrito.push(sql);
      return actualizar(guardadas, sql, valores);
    },
    parametro: { findFirst: async () => null },
  } as unknown as Transaccion;
  const enCliente = () => <T>(fn: (t: Transaccion) => Promise<T>) => fn(tx);
  return {
    enCliente,
    escrito,
    fila: (n = 0) => guardadas[n]!,
    ponerLlave: (otra: OpcionesBaseConexion["llave"]) => void (vigente = otra),
    fallarApartar: (error: Error) => void (falla = error),
  };
}
