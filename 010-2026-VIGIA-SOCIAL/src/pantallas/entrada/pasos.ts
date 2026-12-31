/** Un paso: llama a su puerto y entrega lo que dice la tabla. Pedir opciones no es un paso: ver adelanto.ts. */
import type { Equipo, EstadoEntrada } from "./contrato";
import type { Paso, Puertos } from "./puertos";
import * as t from "./transiciones";

export type PasoDeRed = Exclude<Paso, { readonly nombre: "empezarRegistro" | "empezarEntrada" }>;

export interface Contexto {
  readonly puertos: Puertos;
  readonly equipo: Equipo;
  readonly codigo: string | null;
  readonly actual: EstadoEntrada;
  readonly senal: AbortSignal;
}

/** Sin `await` antes de llamar al puerto: la ventana debe abrirse dentro del toque. */
export async function dar(paso: PasoDeRed, c: Contexto): Promise<t.Tras> {
  const { servicio, llaves, navegacion } = c.puertos;
  switch (paso.nombre) {
    case "registrar":
    case "entrar":
      return t.alDelEquipo(c.actual, paso.nombre, await llaves[paso.nombre](paso.opciones, c.senal));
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
      // Si el navegador no llega a irse, la pantalla no se queda esperando.
      navegacion.irAInicio();
      return { estado: t.sinEspera(c.actual) };
  }
}
