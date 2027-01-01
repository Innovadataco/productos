import "server-only";
import type { ContextoDeSesion } from "@/db/con-sesion";
import type { Transaccion } from "@/db/con-cliente";

/**
 * Cuántas veces por minuto puede una persona pedir «Ahora»: la página y sus dos rutas gastan del mismo tope. Se cuenta
 * con la sesión ya validada, que es cuando se sabe quién es, y antes de leer. En memoria: solo sirve con un proceso web.
 */
export const PEDIDOS_POR_MINUTO = 30;
export const VENTANA_MS = 60_000;

/** No se leyó nada. */
export class DemasiadosPedidos extends Error {
  constructor() {
    super("Demasiados pedidos en un minuto.");
    this.name = "DemasiadosPedidos";
  }
}

export interface Tope {
  /** Anota un pedido. `false` si ya no caben, y ese no se anota: quien insiste no alarga su espera. */
  contar(usuarioId: string): boolean;
  /** De cuántos usuarios se guarda algo. */
  cuantos(): number;
}

/** `performance.now` y no la hora: un ajuste del reloj del servidor no alarga ni acorta el minuto. */
export function crearTope({ reloj = () => performance.now() }: { readonly reloj?: () => number } = {}): Tope {
  /** Cuándo fue cada pedido. El orden es el del último: los que ya no cuentan quedan al principio. */
  const pedidos = new Map<string, readonly number[]>();

  function olvidarViejos(ahora: number): void {
    for (const [usuarioId, suyos] of pedidos) {
      if (ahora - suyos.at(-1)! < VENTANA_MS) return;
      pedidos.delete(usuarioId);
    }
  }

  return {
    contar(usuarioId) {
      const ahora = reloj();
      olvidarViejos(ahora);
      const recientes = (pedidos.get(usuarioId) ?? []).filter((en) => ahora - en < VENTANA_MS);
      if (recientes.length >= PEDIDOS_POR_MINUTO) return false;
      pedidos.delete(usuarioId);
      pedidos.set(usuarioId, [...recientes, ahora]);
      return true;
    },
    cuantos: () => pedidos.size,
  };
}

const DONDE = Symbol.for("vigia.ahora.tope");

/** En el global: la página y las rutas pueden cargar el módulo por separado, y cada copia contaría aparte. */
function topeDelProceso(): Tope {
  const puesto = Reflect.get(globalThis, DONDE) as Tope | undefined;
  if (puesto) return puesto;
  const nuevo = Object.freeze(crearTope());
  Object.defineProperty(globalThis, DONDE, { value: nuevo });
  return nuevo;
}

type Trabajo<T> = (tx: Transaccion, contexto: ContextoDeSesion) => Promise<T>;

/**
 * El trabajo de `conSesion` o de `conSesionSinRenovar`, si a esa persona le quedan pedidos. El error se lanza aquí y no
 * en el tope: el tope puede ser de otra copia del módulo, y quien lo atrapa no reconocería su clase.
 */
export const conTope =
  <T>(trabajo: Trabajo<T>): Trabajo<T> =>
  async (tx, contexto) => {
    if (!topeDelProceso().contar(contexto.usuarioId)) throw new DemasiadosPedidos();
    return trabajo(tx, contexto);
  };
