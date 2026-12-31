import "server-only";

/**
 * Cupo de operaciones a la vez (§3.2). Tres resultados que no se pueden confundir:
 *  - `ocupado` (429): no había lugar y la operación NUNCA empezó; lo que la persona traía sigue como estaba.
 *  - `sin_respuesta` (503): empezó y venció el plazo; no se sabe si alcanzó a confirmar.
 *  - `hecho`: terminó a tiempo.
 *
 * El lugar se libera cuando la operación termina de verdad, no al vencer el plazo: si no, entrarían más operaciones
 * reales que el tope. JavaScript no puede matar una operación, así que para que ninguna se quede con el lugar, cada
 * espera de adentro debe tener su propio límite (la base corta con los plazos del rol, `scripts/preparar-base.mjs`, y
 * la transacción con los de `src/db/con-cliente.ts`). Al vencer se avisa además con la señal. Una que no termine nunca
 * ni atienda la señal conserva su lugar hasta que el proceso reinicie.
 */
export const CUPO_POR_OPERACION = 8;
/** Por encima de lo que la transacción puede tardar, para no dar por perdido lo que la base va a responder. */
export const PLAZO_DE_CUPO_MS = 10_000;

export type ResultadoConCupo<T> = Readonly<
  { estado: "hecho"; valor: T } | { estado: "ocupado" } | { estado: "sin_respuesta" }
>;

export type ConCupo = <T>(operacion: (senal: AbortSignal) => Promise<T>) => Promise<ResultadoConCupo<T>>;

export function crearCupo({ maximo = CUPO_POR_OPERACION, plazoMs = PLAZO_DE_CUPO_MS } = {}): ConCupo {
  let enCurso = 0;
  return async <T>(operacion: (senal: AbortSignal) => Promise<T>): Promise<ResultadoConCupo<T>> => {
    if (enCurso >= maximo) return { estado: "ocupado" };
    enCurso += 1;
    const control = new AbortController();
    // Aquí y solo aquí se libera: cuando la operación termina, bien o mal, a tiempo o tarde.
    const trabajo = (async (): Promise<ResultadoConCupo<T>> => {
      try {
        return { estado: "hecho", valor: await operacion(control.signal) };
      } finally {
        enCurso -= 1;
      }
    })();
    let reloj: ReturnType<typeof setTimeout> | undefined;
    const plazo = new Promise<ResultadoConCupo<T>>((resolver) => {
      reloj = setTimeout(() => {
        // Primero la respuesta: lo que la operación haga al recibir la señal ya no la cambia.
        resolver({ estado: "sin_respuesta" });
        control.abort();
      }, plazoMs);
    });
    try {
      return await Promise.race([trabajo, plazo]);
    } finally {
      clearTimeout(reloj);
    }
  };
}

const DONDE = Symbol.for("vigia.acceso.cupos");
type Cupos = Readonly<{ registro: ConCupo; entrada: ConCupo }>;

/** En el global: con dos cargas del módulo habría dos contadores y el doble del tope. */
function cuposDelProceso(): Cupos {
  const puestos = Reflect.get(globalThis, DONDE) as Cupos | undefined;
  if (puestos) return puestos;
  const nuevos: Cupos = Object.freeze({ registro: crearCupo(), entrada: crearCupo() });
  Object.defineProperty(globalThis, DONDE, { value: nuevos });
  return nuevos;
}

/** Cupos separados: inundar el registro no ocupa la entrada. */
export const { registro: cupoDeRegistro, entrada: cupoDeEntrada } = cuposDelProceso();
