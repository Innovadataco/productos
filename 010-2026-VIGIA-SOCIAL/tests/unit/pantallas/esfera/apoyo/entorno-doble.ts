import type { EntornoEsfera, Zona } from "@/pantallas/esfera/tipos";

/** Entorno manejado por la prueba: ella avanza el tiempo y avisa los cambios. */
export function entornoDoble() {
  const condiciones = { ancho: 400, alto: 800, densidad: 2, seVe: true, reducir: false, zona: undefined as Zona | undefined };
  const pendientes = new Map<number, (ms: number) => void>();
  const oyentes = new Set<() => void>();
  let pedidos = 0;
  let medidos = 0;
  let reloj = 0;
  const entorno: EntornoEsfera = {
    pedirCuadro: (fn) => {
      pedidos += 1;
      pendientes.set(pedidos, fn);
      return pedidos;
    },
    cancelarCuadro: (id) => void pendientes.delete(id),
    medir: () => {
      medidos += 1;
      return { ancho: condiciones.ancho, alto: condiciones.alto, densidad: condiciones.densidad, zona: condiciones.zona };
    },
    seVe: () => condiciones.seVe,
    reducirMovimiento: () => condiciones.reducir,
    alCambiar: (fn) => {
      oyentes.add(fn);
      return () => void oyentes.delete(fn);
    },
  };
  return {
    entorno,
    condiciones,
    pendientes: () => pendientes.size,
    pedidos: () => pedidos,
    medidos: () => medidos,
    oyentes: () => oyentes.size,
    /** Deja pasar `ms` y entrega los cuadros que estaban pedidos. */
    avanzar(ms = 16) {
      reloj += ms;
      const listos = [...pendientes.values()];
      pendientes.clear();
      for (const fn of listos) fn(reloj);
    },
    cambiar(nuevas: Partial<typeof condiciones>) {
      Object.assign(condiciones, nuevas);
      for (const fn of oyentes) fn();
    },
  };
}
