/** Cuándo se pide, qué se conserva y qué se borra. Reloj, visibilidad y servicio son de mentira. */
import { beforeEach, describe, expect, test } from "vitest";
import { CASOS_DEL_CONTRATO, DATOS_ALERTA, DATOS_CALMA } from "@/app/vitrina/ejemplos.ficticio";
import {
  ALERTA_SIN_NOTICIAS_MS, AUSENCIA_MS, CADA_MS, CALMA_SIN_NOTICIAS_MS, crearControladorAhora, type ControladorAhora,
} from "@/conexion/ahora/controlador";
import type { CargaAhora } from "@/conexion/ahora/cuerpos";
import { PLAZO_MS, type Contestada, type ServicioAhora, type Traida } from "@/conexion/ahora/servicio";
import { LO_ULTIMO } from "@/pantallas/ahora/textos";
import type { EstadoAhora, RespuestaAhora } from "@/pantallas/contrato/ahora";

const CALMA: CargaAhora = { tipo: "datos", datos: DATOS_CALMA };
const ALERTA: CargaAhora = { tipo: "datos", datos: DATOS_ALERTA };
const RESPUESTA = (CASOS_DEL_CONTRATO.respuesta as Extract<EstadoAhora, { tipo: "listo" }>).respuesta as RespuestaAhora;
const OPCION = { origen: "opcion", opcionId: "hora-pico", texto: "¿A qué hora hablaron más?" } as const;
const FALLO = { tipo: "fallo" } as const;
const FUERA = { tipo: "fuera" } as const;
const bien = (carga: CargaAhora) => ({ tipo: "bien", carga }) as const;

/** Una llamada que la prueba contesta cuando quiere. */
function buzon<T>() {
  const pendientes: ((valor: T) => void)[] = [];
  return {
    pedir: () => new Promise<T>((listo) => void pendientes.push(listo)),
    contestar: async (valor: T) => {
      pendientes.shift()!(valor);
      for (let i = 0; i < 5; i += 1) await Promise.resolve();
    },
    cuantas: () => pendientes.length,
  };
}

let cargas: ReturnType<typeof buzon<Traida<{ readonly carga: CargaAhora }>>>;
let preguntas: ReturnType<typeof buzon<Traida<Contestada>>>;
let salidas: ReturnType<typeof buzon<boolean>>;
let pedidas: string[];
let ahora: number;
let tarea: { readonly en: number; readonly hacer: () => void } | null;
let visible: boolean;
let avisar: () => void;
let control: ControladorAhora;
let detener: () => void;

function abrir(inicial: CargaAhora | null) {
  const servicio: ServicioAhora = {
    cargar: () => cargas.pedir(),
    preguntar: (id) => (pedidas.push(id), preguntas.pedir()),
    salir: () => salidas.pedir(),
  };
  control = crearControladorAhora(
    {
      servicio,
      reloj: { ahora: () => ahora, programar: (ms, hacer) => ((tarea = { en: ahora + ms, hacer }), () => void (tarea = null)) },
      visibilidad: { visible: () => visible, alCambiar: (fn) => ((avisar = fn), () => void (avisar = () => undefined)) },
    },
    inicial,
  );
  detener = control.iniciar();
}
/** Pasa el tiempo; si hay algo programado para entonces, corre. */
function pasar(ms: number) {
  ahora += ms;
  if (!tarea || tarea.en > ahora) return;
  const { hacer } = tarea;
  tarea = null;
  hacer();
}
const estado = () => {
  const situacion = control.situacion();
  if (situacion.tipo !== "dentro") throw new Error("ya está fuera");
  return situacion.estado;
};
const mostrar = (seVe: boolean) => ((visible = seVe), avisar());

beforeEach(() => {
  cargas = buzon();
  preguntas = buzon();
  salidas = buzon();
  pedidas = [];
  ahora = 1_000_000;
  tarea = null;
  visible = true;
});

describe("al abrir", () => {
  test("muestra lo que trajo la página, sin pedirlo otra vez", () => {
    abrir(CALMA);

    expect(estado()).toEqual({ tipo: "listo", datos: DATOS_CALMA });
    expect(cargas.cuantas()).toBe(0);
  });

  test("sin nada leído dice por qué; si el servidor no pudo leer, es un error", () => {
    abrir({ tipo: "sin_datos", lectura: { tipo: "primera_lectura" } });
    expect(estado()).toEqual({ tipo: "sin_datos", lectura: { tipo: "primera_lectura" } });

    abrir(null);
    expect(estado()).toEqual({ tipo: "error", operacion: "cargar" });
  });
});

describe("cada minuto", () => {
  test("pide al minuto, no antes, y otra vez un minuto después de la respuesta", async () => {
    abrir(CALMA);
    pasar(CADA_MS - 1);
    expect(cargas.cuantas()).toBe(0);
    pasar(1);
    expect(cargas.cuantas()).toBe(1);
    // Mientras no conteste, no se acumulan.
    pasar(10 * CADA_MS);
    expect(cargas.cuantas()).toBe(1);

    await cargas.contestar(bien(ALERTA));
    expect(estado()).toEqual({ tipo: "listo", datos: DATOS_ALERTA });
    pasar(CADA_MS);
    expect(cargas.cuantas()).toBe(1);
  });

  test("mientras pide de fondo, la pantalla no cambia", () => {
    abrir(CALMA);
    const antes = estado();
    pasar(CADA_MS);

    expect(estado()).toBe(antes);
  });

  test("con la página oculta no pide; al volver pide enseguida", () => {
    abrir(CALMA);
    mostrar(false);
    pasar(5 * CADA_MS);
    expect(cargas.cuantas()).toBe(0);

    mostrar(true);
    expect(cargas.cuantas()).toBe(1);
    expect(estado().tipo).toBe("listo");
  });

  test("al volver tras media hora no enseña nada hasta que el servidor confirme", async () => {
    abrir(ALERTA);
    mostrar(false);
    pasar(AUSENCIA_MS);
    mostrar(true);
    expect(estado()).toEqual({ tipo: "cargando" });

    await cargas.contestar(FUERA);
    expect(control.situacion()).toEqual({ tipo: "fuera" });
  });

  test("volver a la página con un pedido en curso no hace otro", () => {
    abrir(CALMA);
    pasar(CADA_MS);
    mostrar(false);
    mostrar(true);

    expect(cargas.cuantas()).toBe(1);
  });

  test("si la respuesta llega con la página oculta, no programa la siguiente", async () => {
    abrir(CALMA);
    pasar(CADA_MS);
    mostrar(false);
    await cargas.contestar(bien(ALERTA));
    pasar(10 * CADA_MS);

    expect(cargas.cuantas()).toBe(0);
  });

  test("detenido, no pide más", () => {
    abrir(CALMA);
    detener();
    pasar(CADA_MS);
    avisar();

    expect(cargas.cuantas()).toBe(0);
  });
});

describe("si no contesta", () => {
  test("conserva lo último y dice que no pudo; el mismo fallo no crea otro estado", async () => {
    abrir(CALMA);
    pasar(CADA_MS);
    await cargas.contestar(FALLO);
    const fallo = estado();
    expect(fallo).toEqual({ tipo: "error", operacion: "cargar", datos: DATOS_CALMA });

    pasar(CADA_MS);
    await cargas.contestar(FALLO);
    expect(estado()).toBe(fallo);

    pasar(CADA_MS);
    await cargas.contestar(bien(CALMA));
    expect(estado().tipo).toBe("listo");
  });

  test.each([
    ["calma", CALMA, CALMA_SIN_NOTICIAS_MS],
    ["alerta", ALERTA, ALERTA_SIN_NOTICIAS_MS],
  ] as const)("«%s» no se sostiene para siempre: pasa a no saberse", async (nivel, carga, tope) => {
    abrir(carga);
    // Minuto a minuto: un salto largo sería el equipo dormido.
    const nivelTras = async (ms: number) => {
      ahora += ms % CADA_MS;
      for (let falta = ms - (ms % CADA_MS); falta > 0; falta -= CADA_MS) {
        pasar(CADA_MS);
        await cargas.contestar(FALLO);
      }
      return (estado() as Extract<EstadoAhora, { tipo: "listo" }>).datos.mensaje.nivel;
    };

    expect(await nivelTras(tope - 1)).toBe(nivel);
    expect(await nivelTras(CADA_MS)).toBeNull();
  });

  test("«Intentar otra vez» pasa por «cargando» y, si falla igual, llega otro objeto", async () => {
    abrir(CALMA);
    pasar(CADA_MS);
    await cargas.contestar(FALLO);
    const antes = estado();

    control.reintentar();
    expect(estado()).toEqual({ tipo: "cargando", datos: DATOS_CALMA });
    await cargas.contestar(FALLO);

    expect(estado()).toEqual(antes);
    expect(estado()).not.toBe(antes);
  });
});

describe("preguntar", () => {
  test("piensa en el mismo momento, manda solo el id y contesta con los datos nuevos", async () => {
    abrir(CALMA);
    control.preguntar(OPCION);
    expect(estado()).toEqual({ tipo: "pensando", pregunta: OPCION, datos: DATOS_CALMA });
    expect(pedidas).toEqual(["hora-pico"]);

    await preguntas.contestar({ tipo: "bien", respuesta: RESPUESTA, carga: ALERTA });

    expect(estado()).toEqual({ tipo: "listo", datos: DATOS_ALERTA, respuesta: RESPUESTA });
  });

  test("la respuesta sigue a la vista al actualizar, y si la actualización falla", async () => {
    abrir(CALMA);
    control.preguntar(OPCION);
    await preguntas.contestar({ tipo: "bien", respuesta: RESPUESTA, carga: CALMA });
    pasar(CADA_MS);
    await cargas.contestar(bien(ALERTA));
    expect(estado()).toEqual({ tipo: "listo", datos: DATOS_ALERTA, respuesta: RESPUESTA });

    pasar(CADA_MS);
    await cargas.contestar(FALLO);
    expect(estado()).toMatchObject({ tipo: "error", respuesta: RESPUESTA });
  });

  test("lo que llega de fondo cambia los datos, no la pregunta en curso ni la fallida", async () => {
    abrir(CALMA);
    control.preguntar(OPCION);
    pasar(CADA_MS);
    await cargas.contestar(bien(ALERTA));
    expect(estado()).toEqual({ tipo: "pensando", pregunta: OPCION, datos: DATOS_ALERTA });

    await preguntas.contestar(FALLO);
    expect(estado()).toEqual({ tipo: "error", operacion: "preguntar", pregunta: OPCION, datos: DATOS_ALERTA });
    pasar(CADA_MS);
    await cargas.contestar(bien(CALMA));
    expect(estado()).toEqual({ tipo: "error", operacion: "preguntar", pregunta: OPCION, datos: DATOS_CALMA });

    control.reintentar();
    expect(estado()).toMatchObject({ tipo: "pensando", pregunta: OPCION });
    expect(pedidas).toHaveLength(2);
  });

  test("una recarga pedida antes de la respuesta no la pisa con datos más viejos", async () => {
    abrir(CALMA);
    pasar(CADA_MS);
    control.preguntar(OPCION);
    await preguntas.contestar({ tipo: "bien", respuesta: RESPUESTA, carga: ALERTA });
    await cargas.contestar(bien(CALMA));

    expect(estado()).toEqual({ tipo: "listo", datos: DATOS_ALERTA, respuesta: RESPUESTA });
  });

  test("una pregunta escrita no se manda: es un fallo", async () => {
    abrir(CALMA);
    control.preguntar({ origen: "escrita", texto: "¿Y ahora?" });
    await Promise.resolve();
    await Promise.resolve();

    expect(pedidas).toEqual([]);
    expect(estado()).toMatchObject({ tipo: "error", operacion: "preguntar" });
  });
});

describe("nada se afirma sin noticias", () => {
  const mensaje = () => (estado() as Extract<EstadoAhora, { tipo: "listo" }>).datos.mensaje;
  const SIN_SOSTENER = { nivel: null, texto: `${LO_ULTIMO} ${DATOS_CALMA.mensaje.texto}` };

  test("al volver a los 5 minutos, «En calma» se quita antes de que conteste, y la frase dice que es lo último", async () => {
    abrir(CALMA);
    mostrar(false);
    pasar(CALMA_SIN_NOTICIAS_MS);
    mostrar(true);
    expect(mensaje()).toMatchObject(SIN_SOSTENER);
    // Otra vuelta no repite el aviso dentro de la frase.
    mostrar(false);
    mostrar(true);
    expect(mensaje()).toMatchObject(SIN_SOSTENER);

    await cargas.contestar(bien(CALMA));
    expect(estado()).toEqual({ tipo: "listo", datos: DATOS_CALMA });
  });

  test("una pregunta, contestada o no, tampoco sostiene un nivel viejo", async () => {
    abrir(CALMA);
    ahora += CALMA_SIN_NOTICIAS_MS;
    control.preguntar(OPCION);
    expect(mensaje()).toMatchObject(SIN_SOSTENER);

    await preguntas.contestar(FALLO);
    expect(estado()).toMatchObject({ tipo: "error", operacion: "preguntar", datos: { mensaje: SIN_SOSTENER } });
  });

  test.each([
    ["pensando", async () => undefined],
    ["fallida", async () => preguntas.contestar(FALLO)],
  ])("tras media hora se borra también con una pregunta %s", async (_, seguir) => {
    abrir(CALMA);
    control.preguntar(OPCION);
    await seguir();
    mostrar(false);
    pasar(AUSENCIA_MS);
    mostrar(true);

    expect(estado()).toEqual({ tipo: "cargando" });
  });

  test("la respuesta a una pregunta de antes de la ausencia no trae datos de vuelta", async () => {
    abrir(CALMA);
    control.preguntar(OPCION);
    mostrar(false);
    pasar(AUSENCIA_MS);
    mostrar(true);
    await preguntas.contestar({ tipo: "bien", respuesta: RESPUESTA, carga: CALMA });
    expect(estado()).toEqual({ tipo: "cargando" });

    await cargas.contestar(bien(ALERTA));
    expect(estado()).toEqual({ tipo: "listo", datos: DATOS_ALERTA });
  });

  test("con el servidor caído más de media hora, un cambio de pestaña no borra la alerta", async () => {
    abrir(ALERTA);
    for (let minuto = 1; minuto <= 31; minuto += 1) {
      pasar(CADA_MS);
      await cargas.contestar(FALLO);
    }
    mostrar(false);
    pasar(1000);
    mostrar(true);

    expect(estado()).toMatchObject({ tipo: "error", datos: DATOS_ALERTA });
  });

  test("si el equipo se duerme con la página a la vista, al despertar tampoco enseña lo de antes", async () => {
    abrir(CALMA);
    pasar(AUSENCIA_MS);
    expect(estado()).toEqual({ tipo: "cargando" });
    await cargas.contestar(bien(ALERTA));
    expect(estado()).toEqual({ tipo: "listo", datos: DATOS_ALERTA });
  });

  test("abierta en segundo plano y vista horas después, tampoco", () => {
    visible = false;
    abrir(CALMA);
    ahora += AUSENCIA_MS;
    mostrar(true);

    expect(estado()).toEqual({ tipo: "cargando" });
  });

  test.each([
    ["una pregunta", () => control.preguntar(OPCION), () => preguntas.contestar(FALLO)],
    ["una carga", () => pasar(CADA_MS), () => cargas.contestar(bien(CALMA))],
  ])("dormido con %s en curso: no queda atascado, pide de nuevo", async (_, empezar, contestar) => {
    abrir(CALMA);
    empezar();
    ahora += AUSENCIA_MS;
    await contestar();
    expect(estado()).toEqual({ tipo: "cargando" });

    await cargas.contestar(bien(ALERTA));
    expect(estado()).toEqual({ tipo: "listo", datos: DATOS_ALERTA });
  });

  test("una respuesta que estuvo retenida no se enseña como de ahora", async () => {
    abrir(CALMA);
    pasar(CADA_MS);
    ahora += CALMA_SIN_NOTICIAS_MS;
    await cargas.contestar(bien(CALMA));

    expect(mensaje()).toMatchObject(SIN_SOSTENER);
  });

  test("una carga pedida antes de irse no vale al volver: se pide otra", async () => {
    abrir(ALERTA);
    pasar(CADA_MS);
    mostrar(false);
    pasar(PLAZO_MS + 1);
    mostrar(true);
    expect(cargas.cuantas()).toBe(2);

    await cargas.contestar(bien(CALMA));
    expect(estado()).toEqual({ tipo: "listo", datos: DATOS_ALERTA });
    await cargas.contestar(FUERA);
    expect(control.situacion()).toEqual({ tipo: "fuera" });
  });

  test("los datos cuentan desde que se pidieron, no desde que llegaron", async () => {
    abrir(CALMA);
    pasar(CADA_MS);
    ahora += PLAZO_MS;
    await cargas.contestar(bien(CALMA));
    mostrar(false);
    ahora += CALMA_SIN_NOTICIAS_MS - PLAZO_MS;
    mostrar(true);

    expect(mensaje().nivel).toBeNull();
  });
});

describe("respuestas cruzadas", () => {
  test("una pregunta que tarda no pisa la carga que salió después: solo agrega su respuesta", async () => {
    abrir(CALMA);
    control.preguntar(OPCION);
    pasar(CADA_MS);
    await cargas.contestar(bien(ALERTA));
    await preguntas.contestar({ tipo: "bien", respuesta: RESPUESTA, carga: CALMA });

    expect(estado()).toEqual({ tipo: "listo", datos: DATOS_ALERTA, respuesta: RESPUESTA });
  });

  test("el fallo de una carga anterior a la respuesta no se anuncia", async () => {
    abrir(CALMA);
    pasar(CADA_MS);
    control.preguntar(OPCION);
    await preguntas.contestar({ tipo: "bien", respuesta: RESPUESTA, carga: ALERTA });
    await cargas.contestar(FALLO);

    expect(estado()).toEqual({ tipo: "listo", datos: DATOS_ALERTA, respuesta: RESPUESTA });
  });

  test("si el servidor ya no tiene datos, se quitan aunque haya una pregunta", async () => {
    const vacia: CargaAhora = { tipo: "sin_datos", lectura: { tipo: "sin_conectar", ultima: null } };
    abrir(CALMA);
    control.preguntar(OPCION);
    pasar(CADA_MS);
    await cargas.contestar(bien(vacia));
    expect(estado()).toEqual(vacia);

    await preguntas.contestar(FALLO);
    expect(estado()).toEqual(vacia);
  });
});

describe("quedar por fuera", () => {
  test.each([
    ["al actualizar", async () => (pasar(CADA_MS), cargas.contestar(FUERA))],
    ["al preguntar", async () => (control.preguntar(OPCION), preguntas.contestar(FUERA))],
    ["al salir", async () => (control.salir(), salidas.contestar(true))],
  ])("%s: no queda ningún dato y no se pide nada más", async (_, quedar) => {
    abrir(ALERTA);
    await quedar();

    expect(control.situacion()).toEqual({ tipo: "fuera" });
    pasar(10 * CADA_MS);
    mostrar(true);
    expect(cargas.cuantas()).toBe(0);
  });

  test("lo que llega tarde no trae los datos de vuelta", async () => {
    abrir(CALMA);
    pasar(CADA_MS);
    control.preguntar(OPCION);
    control.salir();
    await salidas.contestar(true);
    await cargas.contestar(bien(ALERTA));
    await preguntas.contestar({ tipo: "bien", respuesta: RESPUESTA, carga: ALERTA });

    expect(control.situacion()).toEqual({ tipo: "fuera" });
  });

  test("si no pudo salir lo dice, sigue dentro y se puede repetir; dos toques salen una vez", async () => {
    abrir(CALMA);
    control.salir();
    control.salir();
    expect(salidas.cuantas()).toBe(1);
    expect(control.situacion()).toMatchObject({ saliendo: true, noSalio: false });

    await salidas.contestar(false);
    expect(control.situacion()).toMatchObject({ tipo: "dentro", saliendo: false, noSalio: true });

    control.salir();
    expect(control.situacion()).toMatchObject({ saliendo: true, noSalio: false });
  });
});

describe("si la hora del equipo se atrasa", () => {
  const HORA_MS = 60 * CADA_MS;

  test("no alarga «En calma»: al volver a la página ya no se afirma ni se enseña", async () => {
    abrir(CALMA);
    pasar(CADA_MS);
    await cargas.contestar(FALLO);
    mostrar(false);
    pasar(-HORA_MS);
    mostrar(true);

    expect(estado()).toEqual({ tipo: "cargando" });
    expect(cargas.cuantas()).toBe(1);
  });

  test("el dato pedido antes del atraso tampoco sostiene el nivel", async () => {
    abrir(CALMA);
    ahora -= HORA_MS;
    // Se oculta y se ve ya con la hora atrasada: la ausencia fue corta, pero no se sabe de cuándo es el dato.
    mostrar(false);
    mostrar(true);

    expect(estado()).toMatchObject({ datos: { mensaje: { nivel: null } } });
  });

  test("una carga que salió antes del atraso se vuelve a pedir", async () => {
    abrir(CALMA);
    pasar(CADA_MS);
    ahora -= HORA_MS;
    await cargas.contestar(bien(CALMA));

    expect([estado(), cargas.cuantas()]).toEqual([{ tipo: "cargando" }, 1]);
  });

  test("lo que estaba en camino al irse se abandona y se pide otra vez", () => {
    abrir(CALMA);
    pasar(CADA_MS);
    mostrar(false);
    ahora -= HORA_MS;
    mostrar(true);

    expect(cargas.cuantas()).toBe(2);
  });

  test("una pregunta hecha antes del atraso no trae su respuesta: se empieza de cero", async () => {
    abrir(CALMA);
    control.preguntar(OPCION);
    ahora -= HORA_MS;
    await preguntas.contestar({ tipo: "bien", respuesta: RESPUESTA, carga: CALMA });

    expect([estado(), cargas.cuantas()]).toEqual([{ tipo: "cargando" }, 1]);
  });
});

describe("empezar de cero solo pide si alguien mira", () => {
  test("con la página oculta espera a que vuelva", async () => {
    abrir(ALERTA);
    control.preguntar(OPCION);
    mostrar(false);
    pasar(AUSENCIA_MS);
    await preguntas.contestar(FALLO);
    expect([estado(), cargas.cuantas()]).toEqual([{ tipo: "cargando" }, 0]);

    mostrar(true);

    expect(cargas.cuantas()).toBe(1);
  });

  test("desmontada no pide; si se monta otra vez, sí", async () => {
    abrir(ALERTA);
    control.preguntar(OPCION);
    detener();
    pasar(AUSENCIA_MS);
    await preguntas.contestar(FALLO);
    expect([estado(), cargas.cuantas()]).toEqual([{ tipo: "cargando" }, 0]);

    visible = false;
    detener = control.iniciar();
    expect(cargas.cuantas()).toBe(0);
    detener();
    visible = true;
    detener = control.iniciar();

    expect(cargas.cuantas()).toBe(1);
  });
});
