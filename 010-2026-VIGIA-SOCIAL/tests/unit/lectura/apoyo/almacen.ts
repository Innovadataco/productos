/** Almacén en memoria: cada página y su avance se guardan de una vez. Hace las veces de `leer-fuente`. */
import { iniciarOReanudar, opcionesDe, resumirPagina, trasPagina } from "@/lectura/recorrido";
import type { AjustesRecorrido, EstadoFuente } from "@/lectura/tipos";
import { menciones } from "@/x/leer";
import type { Lector } from "@/x/lectura";

export function crearAlmacen(inicial: EstadoFuente) {
  let estado = inicial;
  let guardadas: readonly string[] = [];

  async function leerMenciones(lector: Lector, ahora: Date, a: AjustesRecorrido): Promise<void> {
    estado = iniciarOReanudar(estado, ahora, a);
    const opciones = { ...opcionesDe(estado.recorrido!), topePaginas: 10 };
    for await (const pagina of menciones(lector, "7", opciones)) {
      const siguiente = trasPagina(estado, resumirPagina(pagina, "menciones", ahora, a), a);
      [estado, guardadas] = [siguiente, [...guardadas, ...pagina.publicaciones.map((p) => p.id)]];
      if (siguiente.recorrido === null) return;
    }
  }

  return { leerMenciones, estado: () => estado, guardadas: () => guardadas };
}
