/** Cuándo se pide, qué se conserva y qué se borra. Reloj, visibilidad y servicio son de mentira. */
import { beforeEach, describe, expect, test, vi } from "vitest";
import { CASOS_DEL_CONTRATO, DATOS_ALERTA, DATOS_CALMA } from "@/app/vitrina/ejemplos.ficticio";
import {
  AJUSTE_DE_HORA_MS, AUSENCIA_MS, CADA_MS, CALMA_SIN_NOTICIAS_MS, crearControladorAhora, DATOS_SIN_NOTICIAS_MS,
  ESPERAS_MS, HORA_SIN_NOTICIAS_MS, PULSO_MS, SUENO_MS as DORMIDO_MS, type ControladorAhora,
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
const SIN_RED = { tipo: "fallo", sinConexion: true } as const;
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
let tareas: readonly { readonly id: symbol; readonly en: number; readonly hacer: () => void }[];
let volvioLaRed: () => void;
let restaurada: () => void;
let congelada: () => void;
let visible: boolean;
let abiertaHace: number;
let avisosDeSalida: number;
let salioEnOtra: () => void;
let avisar: () => void;
let control: ControladorAhora;
let detener: () => void;

function programar(ms: number, hacer: () => void) {
  const tarea = { id: Symbol(), en: ahora + ms, hacer };
  tareas = [...tareas, tarea];
  return () => void (tareas = tareas.filter(({ id }) => id !== tarea.id));
}

function abrir(inicial: CargaAhora | null) {
  const servicio: ServicioAhora = {
    cargar: () => cargas.pedir(),
    preguntar: (id) => (pedidas.push(id), preguntas.pedir()),
    salir: () => salidas.pedir(),
  };
  control = crearControladorAhora(
    {
      servicio,
      reloj: { ahora: () => ahora, programar },
      visibilidad: { visible: () => visible, alCambiar: (fn) => ((avisar = fn), () => void (avisar = () => undefined)) },
      ventana: {
        alVolverLaRed: (fn) => ((volvioLaRed = fn), () => void (volvioLaRed = () => undefined)),
        alCongelar: (fn) => ((congelada = fn), () => void (congelada = () => undefined)),
        abiertaHace: () => abiertaHace,
        avisarSalida: () => void (avisosDeSalida += 1),
        alSalirEnOtra: (fn) => ((salioEnOtra = fn), () => void (salioEnOtra = () => undefined)),
        alRestaurar: (fn) => ((restaurada = fn), () => void (restaurada = () => undefined)),
      },
    },
    inicial,
  );
  detener = control.iniciar();
}
/** Pasa el tiempo con el equipo despierto: cada tarea corre a su hora. */
function pasar(ms: number) {
  const hasta = ahora + ms;
  for (;;) {
    const [tarea] = tareas.filter(({ en }) => en <= hasta).toSorted((a, b) => a.en - b.en);
    if (!tarea) return void (ahora = hasta);
    ahora = Math.max(ahora, tarea.en);
    tareas = tareas.filter((otra) => otra !== tarea);
    tarea.hacer();
  }
}
/** Minuto a minuto, y todo lo que se pide falla igual. */
async function fallar(minutos: number, traida: typeof FALLO | typeof SIN_RED) {
  for (let i = 0; i < minutos; i += 1) {
    pasar(CADA_MS);
    if (cargas.cuantas() > 0) await cargas.contestar(traida);
  }
}
const estado = () => {
  const situacion = control.situacion();
  if (situacion.tipo !== "dentro") throw new Error("ya está fuera");
  return situacion.estado;
};
/** Como la escribe el equipo, sin depender de la zona de quien corre la prueba. */
const horaDe = (ms: number) => {
  const en = new Date(ms);
  return { iso: en.toISOString(), etiqueta: `${en.getHours()}:${String(en.getMinutes()).padStart(2, "0")}` };
};
const mostrar = (seVe: boolean) => ((visible = seVe), avisar());

beforeEach(() => {
  abiertaHace = 0;
  avisosDeSalida = 0;
  cargas = buzon();
  preguntas = buzon();
  salidas = buzon();
  pedidas = [];
  ahora = 1_000_000;
  tareas = [];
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

  test("sin nada leído, el aviso de un ajuste ilegible también llega a la pantalla", () => {
    abrir({ tipo: "sin_datos", lectura: { tipo: "primera_lectura" }, ajuste: "sin_analisis" });
    expect(estado()).toEqual({ tipo: "sin_datos", lectura: { tipo: "primera_lectura" }, ajuste: "sin_analisis" });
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

    pasar(ESPERAS_MS[1]);
    await cargas.contestar(bien(CALMA));
    expect(estado().tipo).toBe("listo");
  });

  test("«En calma» no se sostiene para siempre: pasa a no saberse", async () => {
    abrir(CALMA);
    // Minuto a minuto: un salto largo sería el equipo dormido.
    const nivelTras = async (ms: number) => {
      ahora += ms % CADA_MS;
      for (let falta = ms - (ms % CADA_MS); falta > 0; falta -= CADA_MS) {
        await fallar(1, FALLO);
      }
      return (estado() as Extract<EstadoAhora, { tipo: "listo" }>).datos.mensaje.nivel;
    };

    expect(await nivelTras(CALMA_SIN_NOTICIAS_MS - 1)).toBe("calma");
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
    const datos = { ...DATOS_CALMA, mensaje: { ...DATOS_CALMA.mensaje, id: "m-nuevo" } };
    await cargas.contestar(bien({ tipo: "datos", datos }));
    expect(estado()).toEqual({ tipo: "listo", datos, respuesta: RESPUESTA });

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

  test("con el servidor caído casi media hora, un cambio de pestaña no borra la alerta", async () => {
    abrir(ALERTA);
    await fallar(DATOS_SIN_NOTICIAS_MS / CADA_MS - 1, FALLO);
    mostrar(false);
    pasar(1000);
    mostrar(true);

    expect(estado()).toMatchObject({ tipo: "error", datos: DATOS_ALERTA });
  });

  test("si el equipo se duerme con la página a la vista, al despertar tampoco enseña lo de antes", async () => {
    abrir(CALMA);
    ahora += AUSENCIA_MS;
    pasar(0);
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
    const nuevos = { ...DATOS_CALMA, mensaje: { ...DATOS_CALMA.mensaje, id: "m-nuevo" } };
    await cargas.contestar(bien({ tipo: "datos", datos: nuevos }));
    await preguntas.contestar({ tipo: "bien", respuesta: RESPUESTA, carga: CALMA });

    expect(estado()).toEqual({ tipo: "listo", datos: nuevos, respuesta: RESPUESTA });
  });

  test("si contestó por ayer y ya se ve el día nuevo, tampoco se enseña", async () => {
    abrir(CALMA);
    control.preguntar(OPCION);
    pasar(CADA_MS);
    const deHoy = { ...DATOS_CALMA, horas: [DATOS_CALMA.horas[0]] as const };
    await cargas.contestar(bien({ tipo: "datos", datos: deHoy }));
    await preguntas.contestar({ tipo: "bien", respuesta: RESPUESTA, carga: CALMA });

    expect(estado()).toEqual({ tipo: "error", operacion: "preguntar", pregunta: OPCION, datos: deHoy });
  });

  test("si contestó con un nivel y ya se ve otro, no se enseña: se puede volver a preguntar", async () => {
    abrir(CALMA);
    control.preguntar(OPCION);
    pasar(CADA_MS);
    await cargas.contestar(bien(ALERTA));
    await preguntas.contestar({ tipo: "bien", respuesta: RESPUESTA, carga: CALMA });

    expect(estado()).toEqual({ tipo: "error", operacion: "preguntar", pregunta: OPCION, datos: DATOS_ALERTA });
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

describe("lo que se ve vence por su cuenta", () => {
  test("«En calma» se quita a los 5 minutos aunque el pedido siga sin contestar", () => {
    abrir(CALMA);
    for (let i = 0; i < 4; i += 1) pasar(CADA_MS);
    expect(estado()).toMatchObject({ datos: { mensaje: { nivel: "calma" } } });

    pasar(CALMA_SIN_NOTICIAS_MS - 4 * CADA_MS);

    expect(cargas.cuantas()).toBe(1);
    expect(estado()).toMatchObject({ datos: { mensaje: { nivel: null, texto: `${LO_ULTIMO} ${DATOS_CALMA.mensaje.texto}` } } });
  });

  test("el límite sin noticias es de 30 minutos", () => {
    expect(DATOS_SIN_NOTICIAS_MS).toBe(30 * 60_000);
  });

  test.each([
    ["sin red", SIN_RED, { sinConexion: true }],
    ["si el servidor no contesta bien", FALLO, {}],
  ] as const)("%s, la alerta aguanta 30 minutos; después se borra todo y queda desde cuándo", async (_caso, falla, dice) => {
    const desde = horaDe(ahora);
    abrir(ALERTA);
    await fallar(DATOS_SIN_NOTICIAS_MS / CADA_MS - 1, falla);
    expect(estado()).toMatchObject({ datos: { mensaje: { nivel: "alerta" } } });

    pasar(CADA_MS);

    expect(estado()).toEqual({ tipo: "error", operacion: "cargar", ...dice, desde });
  });

  test("la hora es la del último contacto con Vigía, aunque X no se haya leído nunca", async () => {
    abrir({ tipo: "sin_datos", lectura: { tipo: "primera_lectura" } });
    pasar(CADA_MS);
    const desde = horaDe(ahora);
    await cargas.contestar(bien({ tipo: "datos", datos: { ...DATOS_CALMA, lectura: { tipo: "sin_conectar", ultima: null } } }));
    await fallar(DATOS_SIN_NOTICIAS_MS / CADA_MS, SIN_RED);

    expect(estado()).toEqual({ tipo: "error", operacion: "cargar", sinConexion: true, desde });
  });

  test("la hora es la del equipo, no la universal", async () => {
    vi.stubEnv("TZ", "America/Bogota");
    ahora = Date.parse("2027-01-15T18:05:00Z");
    abrir(ALERTA);
    await fallar(DATOS_SIN_NOTICIAS_MS / CADA_MS, SIN_RED);
    const { desde } = estado() as { readonly desde?: { readonly etiqueta: string } };
    vi.unstubAllEnvs();

    expect(desde?.etiqueta).toBe("13:05");
  });

  test("si nunca contestó, no hay hora que decir", async () => {
    abrir(null);
    await fallar(DATOS_SIN_NOTICIAS_MS / CADA_MS, SIN_RED);

    expect(estado()).toEqual({ tipo: "error", operacion: "cargar", sinConexion: true });
  });

  test("al día siguiente la hora sola ya no dice cuándo fue, y se quita", async () => {
    abrir(ALERTA);
    await fallar(HORA_SIN_NOTICIAS_MS / CADA_MS, SIN_RED);

    expect(estado()).toEqual({ tipo: "error", operacion: "cargar", sinConexion: true });
  });

  test("una carga buena vuelve a contar desde cero", async () => {
    abrir(CALMA);
    await fallar(4, FALLO);
    volvioLaRed();
    await cargas.contestar(bien(CALMA));

    for (let i = 0; i < 4; i += 1) pasar(CADA_MS);

    expect(estado()).toMatchObject({ datos: { mensaje: { nivel: "calma" } } });
  });
});

describe("sin conexión", () => {
  test("solo lo dice si el pedido no llegó, y cambia si después contesta mal", async () => {
    abrir(ALERTA);
    pasar(CADA_MS);
    await cargas.contestar(SIN_RED);
    expect(estado()).toEqual({ tipo: "error", operacion: "cargar", datos: DATOS_ALERTA, sinConexion: true });

    volvioLaRed();
    await cargas.contestar(FALLO);
    expect(estado()).toEqual({ tipo: "error", operacion: "cargar", datos: DATOS_ALERTA });
  });

  test("tras cada fallo espera más, hasta 5 minutos, y al contestar bien vuelve al minuto", async () => {
    abrir(ALERTA);
    pasar(CADA_MS);
    for (const espera of [...ESPERAS_MS, ESPERAS_MS.at(-1)!]) {
      await cargas.contestar(FALLO);
      pasar(espera - 1);
      expect(cargas.cuantas()).toBe(0);
      pasar(1);
      expect(cargas.cuantas()).toBe(1);
    }

    await cargas.contestar(bien(ALERTA));
    pasar(CADA_MS);
    expect(cargas.cuantas()).toBe(1);
  });

  test("al volver la red pide enseguida; con la página oculta, no", async () => {
    abrir(ALERTA);
    volvioLaRed();
    expect(cargas.cuantas()).toBe(1);
    await cargas.contestar(bien(ALERTA));

    mostrar(false);
    volvioLaRed();

    expect(cargas.cuantas()).toBe(0);
  });
});

describe("al volver con «Atrás»", () => {
  test("no enseña nada hasta que el servidor confirme, y lo pedido antes no cuenta", async () => {
    abrir(ALERTA);
    pasar(CADA_MS);

    restaurada();
    expect([estado(), cargas.cuantas()]).toEqual([{ tipo: "cargando" }, 2]);
    await cargas.contestar(bien(ALERTA));
    expect(estado()).toEqual({ tipo: "cargando" });

    await cargas.contestar(FUERA);
    expect(control.situacion()).toEqual({ tipo: "fuera" });
  });

  test("si ya había salido, sigue fuera y no pide", async () => {
    abrir(ALERTA);
    control.salir();
    await salidas.contestar(true);

    restaurada();

    expect([control.situacion(), cargas.cuantas()]).toEqual([{ tipo: "fuera" }, 0]);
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

    expect([estado(), cargas.cuantas()]).toEqual([{ tipo: "cargando" }, 1]);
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

test("al cambiar el día se quita la respuesta de ayer; el mismo día sigue", async () => {
  abrir(ALERTA);
  control.preguntar(OPCION);
  await preguntas.contestar({ tipo: "bien", respuesta: RESPUESTA, carga: ALERTA });
  pasar(CADA_MS);
  await cargas.contestar(bien(ALERTA));
  expect(estado()).toHaveProperty("respuesta", RESPUESTA);

  const [medianoche] = DATOS_CALMA.horas;
  pasar(CADA_MS);
  await cargas.contestar(bien({ tipo: "datos", datos: { ...DATOS_CALMA, horas: [medianoche!] } }));

  expect(estado()).not.toHaveProperty("respuesta");
});

describe("temporizadores que se cruzan", () => {
  /** Corre lo que tocaba a una hora cuando el reloj marca un poco antes. */
  const adelantada = (en: number) => {
    const aEsaHora = tareas.filter((una) => una.en === en);
    expect(aEsaHora).not.toEqual([]);
    tareas = tareas.filter((una) => una.en !== en);
    ahora = en - 1;
    for (const { hacer } of aEsaHora) hacer();
  };

  test("uno que se adelanta un milisegundo no borra los datos: se vuelve a programar", async () => {
    const inicio = ahora;
    abrir(ALERTA);
    await fallar(DATOS_SIN_NOTICIAS_MS / CADA_MS - 1, FALLO);
    pasar(CADA_MS - PULSO_MS / 2);

    adelantada(inicio + DATOS_SIN_NOTICIAS_MS);
    expect(estado()).toMatchObject({ datos: { mensaje: { nivel: "alerta" } } });
    pasar(1);

    expect(estado()).not.toHaveProperty("datos");
  });

  test("si vuelve sin red tras una ausencia larga, la hora del último contacto también se quita a las 24 horas", async () => {
    abrir(ALERTA);
    mostrar(false);
    pasar(AUSENCIA_MS);
    mostrar(true);
    await cargas.contestar(SIN_RED);
    expect(estado()).toHaveProperty("desde");

    await fallar((HORA_SIN_NOTICIAS_MS - AUSENCIA_MS) / CADA_MS, SIN_RED);

    expect(estado()).toEqual({ tipo: "error", operacion: "cargar", sinConexion: true });
  });

  test("una pregunta de antes de «Atrás» no enseña nada sin confirmar la sesión", async () => {
    abrir(ALERTA);
    control.preguntar(OPCION);
    restaurada();

    await preguntas.contestar({ tipo: "bien", respuesta: RESPUESTA, carga: ALERTA });

    expect(estado()).toEqual({ tipo: "cargando" });
  });

  test("una pregunta bien contestada devuelve la espera a un minuto", async () => {
    abrir(ALERTA);
    // Pide a los minutos 1, 2, 4 y 8: el siguiente quedaba para el 13.
    await fallar(8, FALLO);
    control.preguntar(OPCION);
    await preguntas.contestar({ tipo: "bien", respuesta: RESPUESTA, carga: ALERTA });

    pasar(CADA_MS);

    expect(cargas.cuantas()).toBe(1);
  });

  test("si la red vuelve con un pedido colgado, al fallar se pide otra vez enseguida, y una sola", async () => {
    abrir(ALERTA);
    pasar(CADA_MS);
    volvioLaRed();
    await cargas.contestar(SIN_RED);
    expect(cargas.cuantas()).toBe(1);

    await cargas.contestar(SIN_RED);

    expect(cargas.cuantas()).toBe(0);
  });

  test("a los 30 minutos sigue diciendo «sin conexión» aunque se esté reintentando", async () => {
    abrir(ALERTA);
    await fallar(DATOS_SIN_NOTICIAS_MS / CADA_MS - 1, SIN_RED);
    control.reintentar();

    pasar(CADA_MS);

    expect(estado()).toMatchObject({ tipo: "error", sinConexion: true });
  });

  test("detenido no deja ningún temporizador", async () => {
    abrir(ALERTA);
    pasar(CADA_MS);
    detener();
    await cargas.contestar(FALLO);

    expect(tareas).toEqual([]);
  });
});

test("un ajuste de segundos hacia atrás no recarga desde cero", async () => {
  abrir(ALERTA);
  pasar(CADA_MS);
  ahora -= AJUSTE_DE_HORA_MS;
  await cargas.contestar(bien(ALERTA));
  expect(estado()).toEqual({ tipo: "listo", datos: DATOS_ALERTA });

  pasar(CADA_MS);
  ahora -= AJUSTE_DE_HORA_MS + 1;
  await cargas.contestar(bien(ALERTA));
  expect(estado()).toEqual({ tipo: "cargando" });
});

describe("al irse con «Atrás» y volver", () => {
  test("los datos se sueltan antes de que el navegador guarde la página", () => {
    abrir(ALERTA);
    congelada();

    expect([estado(), cargas.cuantas(), tareas]).toEqual([{ tipo: "cargando" }, 0, []]);
  });

  test.each([
    ["primero se ve y después se restaura", () => [mostrar(true), restaurada()]],
    ["primero se restaura y después se ve", () => [((visible = true), restaurada()), mostrar(true)]],
  ])("si %s, sale un solo pedido", (_orden, volver) => {
    abrir(ALERTA);
    congelada();
    mostrar(false);

    volver();

    expect([estado(), cargas.cuantas()]).toEqual([{ tipo: "cargando" }, 1]);
  });
});

test("si la red vuelve con la página oculta y un pedido colgado, al fallar ya a la vista se pide otra vez", async () => {
  abrir(ALERTA);
  pasar(CADA_MS);
  mostrar(false);
  volvioLaRed();
  mostrar(true);
  await cargas.contestar(SIN_RED);

  expect(cargas.cuantas()).toBe(1);
});

test("el aviso de red de un pedido abandonado no adelanta los siguientes", async () => {
  abrir(ALERTA);
  pasar(CADA_MS);
  volvioLaRed();
  mostrar(false);
  pasar(PLAZO_MS + 1);
  mostrar(true);
  expect(cargas.cuantas()).toBe(2);
  await cargas.contestar(SIN_RED);
  await cargas.contestar(SIN_RED);

  expect(cargas.cuantas()).toBe(0);
});

describe("si el equipo se durmió con la página a la vista más de 30 minutos", () => {
  // El reloj avanza y ningún temporizador ha corrido todavía.
  const dormir = () => void (ahora += DATOS_SIN_NOTICIAS_MS);

  test("un pedido que falla al despertar no deja los datos viejos", async () => {
    abrir(ALERTA);
    dormir();
    volvioLaRed();
    await cargas.contestar(SIN_RED);

    expect(estado()).not.toHaveProperty("datos");
    expect(estado()).toMatchObject({ tipo: "error", operacion: "cargar", sinConexion: true });
  });

  test("una pregunta que falla justo al cumplirse el plazo tampoco los deja", async () => {
    abrir(ALERTA);
    await fallar(DATOS_SIN_NOTICIAS_MS / CADA_MS - 1, FALLO);
    pasar(CADA_MS - 1);
    control.preguntar(OPCION);
    ahora += 1;
    await preguntas.contestar(FALLO);

    expect(estado()).not.toHaveProperty("datos");
  });

  test("tocar una pregunta no los enseña: primero se vuelve a cargar", () => {
    abrir(ALERTA);
    dormir();
    control.preguntar(OPCION);

    expect([estado(), pedidas, cargas.cuantas()]).toEqual([{ tipo: "cargando" }, [], 1]);
  });
});

test("al volver con «Atrás» sin red tampoco queda la hora del último contacto", async () => {
  abrir(ALERTA);
  congelada();
  restaurada();
  await cargas.contestar(SIN_RED);

  expect(estado()).toEqual({ tipo: "error", operacion: "cargar", sinConexion: true });
});

describe("si el equipo se durmió con la página a la vista", () => {
  /** Dormido, el reloj avanza y los temporizadores no: al despertar les falta lo mismo que al dormirse. */
  const dormir = (ms: number) => {
    ahora += ms;
    tareas = tareas.map((tarea) => ({ ...tarea, en: tarea.en + ms }));
  };
  const SUENO_MS = 40 * 60_000;
  const nadaALaVista = () => expect(estado()).not.toHaveProperty("datos");

  test("si primero vuelve la red, se borra y se pregunta; si ese pedido falla, no reaparece nada", async () => {
    abrir(ALERTA);
    dormir(SUENO_MS);
    volvioLaRed();
    expect([estado(), cargas.cuantas()]).toEqual([{ tipo: "cargando" }, 1]);

    await cargas.contestar(SIN_RED);

    nadaALaVista();
  });

  test("ocultar y mostrar la página al despertar no tapa el sueño", async () => {
    abrir(ALERTA);
    dormir(SUENO_MS);
    mostrar(false);
    mostrar(true);
    expect(estado()).toEqual({ tipo: "cargando" });

    await cargas.contestar(FALLO);

    nadaALaVista();
  });

  test("«Intentar otra vez» y una pregunta también borran antes de pedir", async () => {
    abrir(ALERTA);
    await fallar(1, FALLO);
    dormir(SUENO_MS);
    control.reintentar();
    expect([estado(), cargas.cuantas()]).toEqual([{ tipo: "cargando" }, 1]);

    await cargas.contestar(bien(ALERTA));
    dormir(SUENO_MS);
    control.preguntar(OPCION);

    expect([estado(), pedidas, cargas.cuantas()]).toEqual([{ tipo: "cargando" }, [], 1]);
  });

  test("tras cuatro fallos, con la espera en 5 minutos, se borra al segundo de despertar", async () => {
    abrir(ALERTA);
    await fallar(12, FALLO);
    dormir(SUENO_MS);

    pasar(PULSO_MS);

    expect([estado(), cargas.cuantas()]).toEqual([{ tipo: "cargando" }, 1]);
  });

  test("un pedido colgado desde antes de dormir no trae de vuelta los datos", async () => {
    abrir(ALERTA);
    pasar(CADA_MS);
    dormir(SUENO_MS);
    volvioLaRed();
    // El de antes se abandona: no hay que esperar su plazo para pedir otro.
    expect([estado(), cargas.cuantas()]).toEqual([{ tipo: "cargando" }, 2]);

    await cargas.contestar(bien(ALERTA));
    nadaALaVista();
    await cargas.contestar(SIN_RED);
    nadaALaVista();
  });

  test("si durmió menos de media hora los datos siguen, sin el nivel que ya venció", () => {
    abrir(CALMA);
    dormir(AUSENCIA_MS - PULSO_MS - 1);
    pasar(PULSO_MS);

    expect(estado()).toMatchObject({ tipo: "listo", datos: { mensaje: { nivel: null } } });
  });

  test("tras un sueño corto pide al primer latido, sin esperar el minuto y sin quitar lo que se ve", async () => {
    abrir(ALERTA);
    dormir(DORMIDO_MS);
    pasar(PULSO_MS);
    expect([estado(), cargas.cuantas()]).toEqual([{ tipo: "listo", datos: DATOS_ALERTA }, 1]);

    await cargas.contestar(bien(CALMA));
    pasar(CADA_MS - PULSO_MS);
    expect([estado(), cargas.cuantas()]).toEqual([{ tipo: "listo", datos: DATOS_CALMA }, 0]);
  });

  test("también con la espera en 5 minutos tras los fallos, y si vuelve a fallar espera uno", async () => {
    abrir(ALERTA);
    await fallar(12, FALLO);
    dormir(DORMIDO_MS);
    pasar(PULSO_MS);
    expect(cargas.cuantas()).toBe(1);

    await cargas.contestar(FALLO);
    pasar(CADA_MS - 1);
    expect(cargas.cuantas()).toBe(0);
    pasar(1);
    expect(cargas.cuantas()).toBe(1);
  });

  test("con un pedido reciente en camino no pide otro; con uno pasado de plazo, sí", () => {
    abrir(ALERTA);
    pasar(CADA_MS);
    dormir(DORMIDO_MS);
    pasar(PULSO_MS);
    expect(cargas.cuantas()).toBe(1);

    dormir(PLAZO_MS);
    pasar(PULSO_MS);
    expect(cargas.cuantas()).toBe(2);
  });

  test("si lo que estaba en camino contesta antes del primer latido, no vale: se pide otra vez", async () => {
    abrir(ALERTA);
    pasar(CADA_MS);
    dormir(DORMIDO_MS + 1);
    await cargas.contestar(bien(CALMA));

    expect([estado(), cargas.cuantas()]).toEqual([{ tipo: "listo", datos: DATOS_ALERTA }, 1]);
  });

  test("si la red vuelve antes del primer latido, un pedido pasado de plazo no la tapa", () => {
    abrir(ALERTA);
    pasar(CADA_MS);
    dormir(PLAZO_MS + 1);
    volvioLaRed();

    expect(cargas.cuantas()).toBe(2);
  });

  test("un latido atrasado hasta 10 segundos no es un sueño", () => {
    abrir(ALERTA);
    dormir(DORMIDO_MS - PULSO_MS);
    pasar(PULSO_MS);

    expect(cargas.cuantas()).toBe(0);
  });

  test("despierto, el latido no avisa si nada cambió", () => {
    abrir(ALERTA);
    const avisos = { cuantos: 0 };
    control.escuchar(() => void (avisos.cuantos += 1));

    for (let i = 0; i < 30; i += 1) pasar(PULSO_MS);

    expect(avisos.cuantos).toBe(0);
  });

  test("de ayer a las 9:00 a hoy a las 9:30, la respuesta de ayer no queda como de hoy", async () => {
    abrir(ALERTA);
    control.preguntar(OPCION);
    await preguntas.contestar({ tipo: "bien", respuesta: RESPUESTA, carga: ALERTA });
    dormir(24.5 * 60 * 60_000);
    volvioLaRed();

    // Hoy van las mismas horas que ayer: contarlas no lo diría.
    await cargas.contestar(bien(ALERTA));

    expect(estado()).toEqual({ tipo: "listo", datos: DATOS_ALERTA });
  });
});

describe("oculta", () => {
  test("con los relojes frenados no se toma por sueño: pide una vez, al volver", async () => {
    abrir(ALERTA);
    mostrar(false);
    for (let i = 0; i < 10; i += 1) pasar(CADA_MS);
    expect(cargas.cuantas()).toBe(0);
    mostrar(true);
    expect(cargas.cuantas()).toBe(1);
    await cargas.contestar(bien(ALERTA));
    pasar(PULSO_MS);

    expect(cargas.cuantas()).toBe(0);
  });

  test("no queda ningún temporizador, y tras media hora minuto a minuto se borra al volver", () => {
    abrir(ALERTA);
    mostrar(false);
    expect(tareas).toEqual([]);

    for (let i = 0; i < AUSENCIA_MS / CADA_MS; i += 1) pasar(CADA_MS);
    mostrar(true);

    expect(estado()).toEqual({ tipo: "cargando" });
  });

  test("volver a montarla oculta no reinicia la cuenta", () => {
    abrir(ALERTA);
    mostrar(false);
    pasar(20 * CADA_MS);
    detener();
    detener = control.iniciar();
    pasar(20 * CADA_MS);
    mostrar(true);

    expect(estado()).toEqual({ tipo: "cargando" });
  });
});

describe("lo primero, leído por el servidor", () => {
  test("se fecha cuando se abrió la página, no cuando se montó", () => {
    abiertaHace = DORMIDO_MS;
    abrir(ALERTA);
    expect(cargas.cuantas()).toBe(0);
    pasar(CADA_MS);
    expect(cargas.cuantas()).toBe(1);

    pasar(DATOS_SIN_NOTICIAS_MS - CADA_MS - DORMIDO_MS);
    expect(estado()).not.toHaveProperty("datos");
  });

  test("si la página tardó en montar, como al volver con «Atrás» a medio cargar, primero confirma la sesión", async () => {
    abiertaHace = DORMIDO_MS + 1;
    abrir(ALERTA);
    expect([estado(), cargas.cuantas()]).toEqual([{ tipo: "cargando" }, 1]);

    await cargas.contestar(FUERA);

    expect(control.situacion()).toEqual({ tipo: "fuera" });
  });

  test("si se montó oculta, al mostrarse también confirma antes de enseñar", () => {
    abiertaHace = DORMIDO_MS + 1;
    visible = false;
    abrir(ALERTA);
    expect([estado(), cargas.cuantas()]).toEqual([{ tipo: "cargando" }, 0]);
    mostrar(true);

    expect([estado(), cargas.cuantas()]).toEqual([{ tipo: "cargando" }, 1]);
  });

  test("solo la primera vez: volver a montarla no borra lo que ya se confirmó", async () => {
    abiertaHace = DORMIDO_MS + 1;
    abrir(ALERTA);
    await cargas.contestar(bien(ALERTA));
    detener();
    detener = control.iniciar();

    expect([estado(), cargas.cuantas()]).toEqual([{ tipo: "listo", datos: DATOS_ALERTA }, 0]);
  });
});

describe("salir en otra pestaña", () => {
  test("al salir avisa a las demás; si no pudo salir, no", async () => {
    abrir(ALERTA);
    control.salir();
    await salidas.contestar(false);
    expect(avisosDeSalida).toBe(0);
    control.salir();
    await salidas.contestar(true);

    expect(avisosDeSalida).toBe(1);
  });

  test("a la vista: borra enseguida, pregunta, y no enseña lo que estaba en camino", async () => {
    abrir(ALERTA);
    pasar(CADA_MS);
    salioEnOtra();
    expect([estado(), cargas.cuantas()]).toEqual([{ tipo: "cargando" }, 2]);
    await cargas.contestar(bien(ALERTA));
    expect(estado()).toEqual({ tipo: "cargando" });
    await cargas.contestar(SIN_RED);

    expect(estado()).toEqual({ tipo: "error", operacion: "cargar", sinConexion: true });
  });

  test("oculta: borra enseguida y pregunta al volver", () => {
    abrir(ALERTA);
    mostrar(false);
    salioEnOtra();
    expect([estado(), cargas.cuantas()]).toEqual([{ tipo: "cargando" }, 0]);
    mostrar(true);

    expect(cargas.cuantas()).toBe(1);
  });
});

describe("la respuesta cuando cambia el nivel", () => {
  /** Las mismas horas del día: aquí lo único que cambia es el nivel. */
  const ALERTA: CargaAhora = { tipo: "datos", datos: { ...DATOS_ALERTA, horas: DATOS_CALMA.horas } };
  const SIN_NIVEL: CargaAhora = { tipo: "datos", datos: { ...DATOS_CALMA, mensaje: { ...DATOS_CALMA.mensaje, nivel: null } } };
  const contestada = async (carga: CargaAhora) => {
    abrir(carga);
    control.preguntar(OPCION);
    await preguntas.contestar({ tipo: "bien", respuesta: RESPUESTA, carga });
    expect(estado()).toHaveProperty("respuesta", RESPUESTA);
  };

  test.each([
    ["de calma a alerta", CALMA, ALERTA],
    ["de alerta a calma", ALERTA, CALMA],
    ["de calma a no saberlo", CALMA, SIN_NIVEL],
  ])("%s, se quita", async (_caso, antes, despues) => {
    await contestada(antes);
    pasar(CADA_MS);
    await cargas.contestar(bien(despues));

    expect(estado()).toEqual({ tipo: "listo", datos: despues.tipo === "datos" ? despues.datos : null });
  });

  test("si el cambio lo trae la misma respuesta, se queda", async () => {
    abrir(CALMA);
    control.preguntar(OPCION);
    await preguntas.contestar({ tipo: "bien", respuesta: RESPUESTA, carga: ALERTA });

    expect(estado()).toMatchObject({ tipo: "listo", datos: { mensaje: { nivel: "alerta" } }, respuesta: RESPUESTA });
  });

  test("también al intentar otra vez después de un fallo", async () => {
    await contestada(CALMA);
    pasar(CADA_MS);
    await cargas.contestar(FALLO);
    expect(estado()).toHaveProperty("respuesta", RESPUESTA);
    control.reintentar();
    await cargas.contestar(bien(ALERTA));

    expect(estado()).toMatchObject({ tipo: "listo", datos: { mensaje: { nivel: "alerta" } } });
    expect(estado()).not.toHaveProperty("respuesta");
  });

  test("si sin noticias la calma ya no se sostiene, su respuesta tampoco", async () => {
    await contestada(CALMA);
    await fallar(5, FALLO);

    expect(estado()).toMatchObject({ tipo: "error", datos: { mensaje: { nivel: null } } });
    expect(estado()).not.toHaveProperty("respuesta");
  });
});
