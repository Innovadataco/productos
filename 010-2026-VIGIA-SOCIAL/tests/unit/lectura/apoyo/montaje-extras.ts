/** El cliente inventado con el turno ya tomado, para probar una pieza del ciclo por separado. */
import { crearSesion, type DepsFuente } from "@/lectura/leer-fuente";
import type { Almacen } from "@/lectura/almacen";
import { montarCliente, type Opciones } from "./montaje-cliente";

export const TURNO = "turno-inventado";

export async function montarPieza(o: Opciones = {}) {
  const m = montarCliente(o);
  await m.memoria.almacen.tomarTurno(TURNO);
  const deps = async (almacen: Almacen = m.memoria.almacen): Promise<DepsFuente> => {
    const d = m.deps(almacen);
    const sesion = crearSesion(d.permiso, (await d.permiso.obtener())!);
    return { ...d, turnoId: TURNO, sesion, ahora: d.ciclo.ahora, registro: d.ciclo.registro };
  };
  const contador = () => {
    const unico = m.ciclo.deps.contador.para("normal");
    return () => unico;
  };
  return { ...m, piezaDeps: deps, contador };
}
