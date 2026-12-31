/** Un paso: llama a su puerto y entrega lo que dice la tabla. */
import type { Adelanto } from "./adelanto";
import type { Equipo, EstadoEntrada } from "./contrato";
import type { Paso, Puertos } from "./puertos";
import * as t from "./transiciones";

export interface Contexto {
  readonly puertos: Puertos;
  readonly equipo: Equipo;
  readonly codigo: string | null;
  readonly actual: EstadoEntrada;
  readonly adelanto: Adelanto;
  readonly senal: AbortSignal;
}

async function empezar(paso: "empezarRegistro" | "empezarEntrada", c: Contexto): Promise<t.Tras> {
  if (paso === "empezarRegistro" && c.codigo === null) return { estado: { tipo: "enlace_sin_codigo" } };
  if (!c.puertos.llaves.disponibles()) return { estado: { tipo: "equipo_no_sirve" } };
  const r = await c.adelanto.esperar(paso === "empezarRegistro" ? "registro" : "entrada");
  return t.alEmpezar(c.actual, paso, r);
}

/** Sin `await` antes de llamar al puerto: la ventana debe abrirse dentro del toque. */
export async function dar(paso: Paso, c: Contexto): Promise<t.Tras> {
  const { servicio, llaves, navegacion } = c.puertos;
  switch (paso.nombre) {
    case "registrar":
    case "entrar":
      return t.alDelEquipo(c.actual, paso.nombre, await llaves[paso.nombre](paso.opciones, c.senal));
    case "empezarRegistro":
    case "empezarEntrada":
      return empezar(paso.nombre, c);
    case "mirarEnlace":
      if (c.codigo === null) return { estado: { tipo: "enlace_sin_codigo" } };
      return t.alMirarEnlace(await servicio.mirarEnlace(c.codigo, c.senal));
    case "terminarRegistro":
      return t.alTerminarRegistro(await servicio.terminarRegistro(paso.respuesta, c.equipo, c.senal));
    case "terminarEntrada":
      return t.alTerminarEntrada(await servicio.terminarEntrada(paso.respuesta, c.senal));
    case "cliente":
      return t.alElegirCliente(await servicio.elegirCliente(c.senal));
    case "salir":
      return t.alSalir(await servicio.salir(c.senal));
    case "inicio":
      navegacion.irAInicio();
      return { estado: { ...c.actual } };
  }
}
