/** El contrato es cerrado y de solo lectura. Lo comprueba `npm run typecheck`: aquí falla tsc, no vitest. */
import { expect, test } from "vitest";
import { DATOS_CALMA } from "@/app/vitrina/ejemplos.ficticio";
import type {
  DatosAhora,
  EstadoAhora,
  FalloDeCarga,
  HorasDelDia,
  LecturaAhora,
  MensajeAgente,
  Momento,
  MotivoPausa,
  MotivoSinAnalizar,
  OpcionAgente,
  PendientesAhora,
  RespuestaAhora,
  TramoHora,
} from "@/pantallas/contrato/ahora";

/** Verdadero solo si los dos tipos son el mismo: ni una clave de más ni una de menos. */
type Igual<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

test("no admite un nivel inventado, una escritura ni un día sin horas", () => {
  const copia: DatosAhora = structuredClone(DATOS_CALMA);
  // @ts-expect-error -- el nivel es «calma» o «alerta».
  const inventado: MensajeAgente = { ...copia.mensaje, nivel: "panico" };
  // @ts-expect-error -- las propiedades son de solo lectura.
  copia.mensaje.texto = "otro";
  // @ts-expect-error -- siempre hay al menos un tramo, el de la medianoche.
  const vacias: HorasDelDia = [];

  expect([inventado, vacias]).toHaveLength(2);
});

test("el mensaje y la opción tienen exactamente sus claves: ni una más", () => {
  const mensaje: Igual<keyof MensajeAgente, "id" | "texto" | "nivel" | "opciones"> = true;
  const opcion: Igual<keyof OpcionAgente, "id" | "texto"> = true;

  expect([mensaje, opcion]).toEqual([true, true]);
});

test("el mensaje trae de cero a tres opciones", () => {
  const una: OpcionAgente = { id: "a", texto: "b" };
  const tres: MensajeAgente["opciones"] = [una, una, una];
  // @ts-expect-error -- cuatro no caben.
  const cuatro: MensajeAgente["opciones"] = [una, una, una, una];

  expect([tres.length, cuatro.length]).toEqual([3, 4]);
});

type Estado<T extends EstadoAhora["tipo"]> = Extract<EstadoAhora, { tipo: T }>;
type Lectura<T extends LecturaAhora["tipo"]> = Extract<LecturaAhora, { tipo: T }>;
type SinAnalizar = NonNullable<PendientesAhora["sinAnalizar"]>;

test("los motivos son listas cerradas", () => {
  const pausa: Igual<
    MotivoPausa,
    "x_no_responde" | "x_pide_esperar" | "x_sin_permiso" | "x_sin_creditos" | "tope_de_gasto" | "falta_configurar"
  > = true;
  const sinAnalizar: Igual<MotivoSinAnalizar, "en_cola" | "modelo_no_responde" | "falta_configurar"> = true;
  // @ts-expect-error -- motivo inventado.
  const otraPausa: MotivoPausa = "sin_ganas";
  // @ts-expect-error -- motivo inventado.
  const otroMotivo: MotivoSinAnalizar = "sin_ganas";

  expect([pausa, sinAnalizar, otraPausa, otroMotivo]).toHaveLength(4);
});

test("«sin_datos» dice por qué, y lo que falta por analizar trae su motivo", () => {
  const momento: Momento = { iso: "2027-01-15T14:00:00Z", etiqueta: "9:00" };
  // @ts-expect-error -- «sin_datos» sin lectura.
  const mudo: EstadoAhora = { tipo: "sin_datos" };
  // @ts-expect-error -- sin motivo.
  const sinMotivo: SinAnalizar = { cantidad: 1, desde: momento };
  // @ts-expect-error -- una hora dice cuántas le faltan.
  const hora: TramoHora = { id: "h-0", etiqueta: "0:00", menciones: 0, enContra: 0, nivel: null };

  expect([mudo, sinMotivo, hora]).toHaveLength(3);
});

type Fallo<T extends Estado<"error">["operacion"]> = Extract<Estado<"error">, { operacion: T }>;

test("la respuesta va en «listo» y sigue en la recarga y en su fallo, pero no con una pregunta", () => {
  const datos: DatosAhora = DATOS_CALMA;
  const respuesta: RespuestaAhora = {
    id: "r",
    pregunta: { origen: "opcion", opcionId: "hora-pico", texto: "¿A qué hora hablaron más?" },
    texto: "t",
    calculada: { iso: "2027-01-15T20:21:00Z", etiqueta: "15:21" },
  };
  const { pregunta } = respuesta;
  const listo: EstadoAhora = { tipo: "listo", datos, respuesta };
  const cargando: EstadoAhora = { tipo: "cargando", datos, respuesta };
  const fallo: EstadoAhora = { tipo: "error", operacion: "cargar", datos, respuesta };
  // @ts-expect-error -- con una pregunta en curso, la respuesta anterior se quita.
  const pensando: Estado<"pensando"> = { tipo: "pensando", pregunta, datos, respuesta };
  // @ts-expect-error -- lo mismo si la pregunta falló.
  const sinContestar: Fallo<"preguntar"> = { tipo: "error", operacion: "preguntar", pregunta, datos, respuesta };
  // @ts-expect-error -- quien nunca ha leído no tiene respuesta.
  const vacio: EstadoAhora = { tipo: "sin_datos", lectura: { tipo: "primera_lectura" }, respuesta };

  expect([listo, cargando, fallo, pensando, sinContestar, vacio]).toHaveLength(6);
});

test("las piezas nuevas tienen exactamente sus claves", () => {
  const claves: readonly true[] = [
    true satisfies Igual<keyof DatosAhora, "mensaje" | "horas" | "lectura" | "pendientes" | "ajuste">,
    true satisfies Igual<keyof TramoHora, "id" | "etiqueta" | "menciones" | "enContra" | "sinAnalizar" | "nivel">,
    true satisfies Igual<keyof Momento, "iso" | "etiqueta">,
    true satisfies Igual<keyof PendientesAhora, "sinAnalizar" | "porRevisar" | "vencidas">,
    true satisfies Igual<keyof SinAnalizar, "cantidad" | "desde" | "motivo">,
    true satisfies Igual<keyof RespuestaAhora, "id" | "pregunta" | "texto" | "calculada">,
    true satisfies Igual<LecturaAhora["tipo"], "al_dia" | "atrasada" | "en_pausa" | "primera_lectura" | "sin_conectar">,
    true satisfies Igual<keyof Lectura<"al_dia">, "tipo" | "ultima">,
    true satisfies Igual<keyof Lectura<"atrasada">, "tipo" | "ultima">,
    true satisfies Igual<keyof Lectura<"en_pausa">, "tipo" | "motivo" | "ultima" | "hasta">,
    true satisfies Igual<keyof Lectura<"primera_lectura">, "tipo">,
    true satisfies Igual<keyof Lectura<"sin_conectar">, "tipo" | "ultima">,
    true satisfies Igual<keyof Estado<"sin_datos">, "tipo" | "lectura" | "ajuste">,
    true satisfies Igual<keyof Estado<"listo">, "tipo" | "datos" | "respuesta">,
    true satisfies Igual<keyof Estado<"cargando">, "tipo" | "datos" | "respuesta">,
    true satisfies Igual<keyof FalloDeCarga<true>, "tipo" | "operacion" | "sinConexion" | "datos" | "respuesta">,
    true satisfies Igual<keyof FalloDeCarga<false>, "tipo" | "operacion" | "sinConexion" | "datos" | "ultima">,
    true satisfies Igual<keyof Estado<"pensando">, "tipo" | "pregunta" | "datos">,
    true satisfies Igual<keyof Fallo<"preguntar">, "tipo" | "operacion" | "pregunta" | "datos">,
    true satisfies Igual<MensajeAgente["nivel"], "calma" | "alerta" | null>,
    true satisfies Igual<TramoHora["nivel"], "calma" | "alerta" | null>,
  ];

  expect(claves).not.toContain(false);
});
