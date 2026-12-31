/** Puertos de prueba: cada pedido queda pendiente hasta que la prueba lo contesta. Todo dato es inventado. */
import { vi } from "vitest";
import type { Puertos } from "@/pantallas/entrada/puertos";

function diferido() {
  let resolver!: (valor: unknown) => void;
  let rechazar!: (error: unknown) => void;
  const promesa = new Promise<never>((si, no) => {
    resolver = si as (valor: unknown) => void;
    rechazar = no;
  });
  return { promesa, resolver, rechazar };
}

export interface Pedido extends ReturnType<typeof diferido> {
  readonly nombre: string;
  readonly args: readonly unknown[];
  readonly senal: AbortSignal;
}

/** El reloj es `setTimeout` y `Date.now`: se manejan con los relojes falsos de Vitest. */
export function crearPuertosDePrueba(codigo: string | null = "codigo-inventado") {
  const pedidos: Pedido[] = [];
  const pedir =
    (nombre: string) =>
    (...args: unknown[]) => {
      const uno = { nombre, args: args.slice(0, -1), senal: args.at(-1) as AbortSignal, ...diferido() };
      pedidos.push(uno);
      return uno.promesa;
    };
  const pagina = { visible: true, oyentes: new Set<() => void>() };
  let enlace = codigo;

  const puertos = {
    servicio: {
      mirarEnlace: pedir("mirarEnlace"),
      empezarRegistro: pedir("empezarRegistro"),
      terminarRegistro: pedir("terminarRegistro"),
      empezarEntrada: pedir("empezarEntrada"),
      terminarEntrada: pedir("terminarEntrada"),
      elegirCliente: pedir("elegirCliente"),
      salir: pedir("salir"),
    },
    llaves: { disponibles: vi.fn(() => true), registrar: vi.fn(pedir("registrar")), entrar: vi.fn(pedir("entrar")) },
    navegacion: {
      // Como el real: se lee una sola vez, porque se borra de la dirección.
      tomarCodigo: vi.fn(() => {
        const leido = enlace;
        enlace = null;
        return leido;
      }),
      irAInicio: vi.fn(),
    },
    reloj: {
      ahora: () => Date.now(),
      programar: (ms: number, hacer: () => void) => {
        const id = setTimeout(hacer, ms);
        return () => clearTimeout(id);
      },
    },
    visibilidad: {
      visible: () => pagina.visible,
      alCambiar: (avisar: () => void) => {
        pagina.oyentes.add(avisar);
        return () => void pagina.oyentes.delete(avisar);
      },
    },
  } satisfies Puertos;

  const verPagina = (visible: boolean) => {
    pagina.visible = visible;
    pagina.oyentes.forEach((avisar) => avisar());
  };
  const nombres = () => pedidos.map((p) => p.nombre);

  return { puertos, pedidos, nombres, verPagina, oyentes: pagina.oyentes };
}
