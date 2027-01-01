/**
 * Proceso agente de 010: arranca, pone a correr sus ciclos y ante SIGTERM o SIGINT se apaga limpio, esperando lo que
 * esté en curso hasta agotar la gracia.
 */
import { anotarSinCaer, type Ciclo } from "@/agente/ciclo";
import { relojReal } from "@/agente/reloj";
import { motivoMostrable } from "@/errores";
import type { Registro } from "@/registro/log";

const SENALES = ["SIGTERM", "SIGINT"] as const;
type Senal = (typeof SENALES)[number];

/** Lo que el agente necesita de `process`; inyectable para probarlo sin señales reales. */
export interface ProcesoConSenales {
  once(senal: Senal, manejador: () => void): unknown;
  off(senal: Senal, manejador: () => void): unknown;
}

export interface OpcionesAgente {
  readonly registro: Registro;
  readonly proceso: ProcesoConSenales;
  readonly ciclos?: readonly Ciclo[];
  /** Se espera antes de arrancar los ciclos, ya con las señales atendidas. Tiene que traer su propio plazo. */
  readonly antes?: () => Promise<void>;
  /** Cuánto se espera al apagar a lo que esté en curso. */
  readonly graciaMs?: number;
  /** Lo que no se puede dejar a medias: se espera tras los ciclos, con su propio plazo. */
  readonly alApagar?: () => Promise<void>;
}

/** El máximo que admite `setInterval`: el temporizador no hace nada, solo impide que Node termine. */
const LATIDO_MS = 2 ** 31 - 1;
/** Menos que los 30 s que suele dar quien detiene el proceso antes de matarlo. */
const GRACIA_MS = 25_000;
/**
 * Para lo pendiente, aparte de la gracia. Lo más largo es retirar una fila: 128 s de envíos, esperas y comprobación en
 * X y 20 s de socket en cada una de sus cuatro operaciones contra la base (208 s); preguntar qué cuenta entró llega a
 * 201 s y una renovación a 121 s. Con holgura y por debajo del turno.
 */
export const PLAZO_PENDIENTE_MS = 240_000;

export interface Agente {
  /** Se resuelve con el código de salida tras la primera señal; se rechaza si no puede arrancar. */
  iniciar(): Promise<number>;
}

interface Marcha {
  /** Se resuelve cuando todos han acabado. */
  readonly todos: Promise<unknown>;
  sinAcabar(): readonly string[];
}

/** Pone a correr todos a la vez; el que acabe o se rompa por su cuenta se anota y no arrastra a los demás. */
function ponerEnMarcha(ciclos: readonly Ciclo[], senal: AbortSignal, registro: Registro): Marcha {
  const vivos = new Set(ciclos);
  const seguir = async (ciclo: Ciclo): Promise<void> => {
    const { nombre } = ciclo;
    try {
      await ciclo.correr(senal);
      if (senal.aborted) return;
      anotarSinCaer(`terminó el ciclo ${nombre}`, () =>
        registro.error("un ciclo terminó sin que se lo pidieran", { ciclo: nombre }),
      );
    } catch (error) {
      anotarSinCaer(`se rompió el ciclo ${nombre}`, () =>
        registro.error("un ciclo se rompió", { ciclo: nombre, error: motivoMostrable(error) }),
      );
    } finally {
      vivos.delete(ciclo);
    }
  };
  return { todos: Promise.all(ciclos.map(seguir)), sinAcabar: () => [...vivos].map((ciclo) => ciclo.nombre) };
}

async function esperarConGracia(todos: Promise<unknown>, graciaMs: number): Promise<void> {
  const plazo = new AbortController();
  await Promise.race([todos, relojReal.esperar(graciaMs, plazo.signal)]);
  // Si acabaron antes, el temporizador de la gracia no puede quedar vivo.
  plazo.abort();
}

/** Vencido su plazo o si falla, se anota: apagarse no puede depender de ello. */
async function cerrarPendiente(alApagar: () => Promise<void>, registro: Registro): Promise<void> {
  const plazo = new AbortController();
  const vencido = async (): Promise<void> => {
    await relojReal.esperar(PLAZO_PENDIENTE_MS, plazo.signal);
    if (plazo.signal.aborted) return;
    anotarSinCaer("lo pendiente no acabó", () =>
      registro.warn("no acabó lo pendiente a tiempo: puede haberse perdido un permiso, revisar en X"),
    );
  };
  try {
    await Promise.race([alApagar(), vencido()]);
  } catch (error) {
    anotarSinCaer("falló lo pendiente al apagar", () =>
      registro.error("falló lo pendiente al apagar", { error: motivoMostrable(error) }),
    );
  } finally {
    plazo.abort();
  }
}

/** Mientras se espera un permiso, una segunda señal solo avisa; la siguiente, ya sin oyentes, termina el proceso. */
function avisarSiInsisten(proceso: OpcionesAgente["proceso"], registro: Registro): () => void {
  const soltar = (): void => SENALES.forEach((senal) => proceso.off(senal, avisar));
  const avisar = (): void => {
    soltar();
    anotarSinCaer("insisten en apagar", () =>
      registro.warn("apagándose: puede haber un permiso a medio guardar; otra señal lo corta"),
    );
  };
  SENALES.forEach((senal) => proceso.once(senal, avisar));
  return soltar;
}

export function crearAgente(opciones: OpcionesAgente): Agente {
  const { registro, proceso, ciclos = [], graciaMs = GRACIA_MS, alApagar, antes } = opciones;
  return Object.freeze({
    iniciar(): Promise<number> {
      return new Promise((resolver, rechazar) => {
        const latido = setInterval(() => {}, LATIDO_MS);
        const corte = new AbortController();
        let marcha: Marcha | undefined;
        const manejadores = SENALES.map((senal) => ({ senal, manejador: () => void apagar(senal) }));
        // Sin oyentes, la siguiente señal termina el proceso por la vía normal.
        const soltarSenales = (): void => manejadores.forEach((m) => proceso.off(m.senal, m.manejador));

        const avisarColgados = (): void => {
          const colgados = marcha?.sinAcabar() ?? [];
          if (colgados.length === 0) return;
          anotarSinCaer("vencida la gracia", () =>
            registro.warn("vencida la gracia con ciclos sin acabar", { ciclos: colgados }),
          );
        };

        const terminar = (senal: Senal): void => {
          clearInterval(latido);
          anotarSinCaer("agente apagado", () => registro.info("agente apagado", { senal }));
          resolver(0);
        };

        const apagar = async (senal: Senal): Promise<void> => {
          soltarSenales();
          const dejarDeAvisar = alApagar ? avisarSiInsisten(proceso, registro) : undefined;
          corte.abort();
          // Sin ciclos no hay nada que esperar: se apaga en el acto.
          if (marcha && ciclos.length > 0) await esperarConGracia(marcha.todos, graciaMs);
          avisarColgados();
          if (alApagar) await cerrarPendiente(alApagar, registro);
          dejarDeAvisar?.();
          terminar(senal);
        };

        manejadores.forEach((m) => proceso.once(m.senal, m.manejador));
        try {
          registro.info("agente arrancó");
        } catch (error) {
          soltarSenales();
          clearInterval(latido);
          rechazar(error);
          return;
        }
        const arrancar = (): void => {
          // Apagado mientras se esperaba: ya no se arranca nada.
          if (!corte.signal.aborted) marcha = ponerEnMarcha(ciclos, corte.signal, registro);
        };
        if (!antes) return arrancar();
        void antes().catch((error: unknown) =>
          anotarSinCaer("falló lo previo a los ciclos", () =>
            registro.error("falló lo previo a los ciclos", { error: motivoMostrable(error) }),
          ),
        ).then(arrancar);
      });
    },
  });
}
