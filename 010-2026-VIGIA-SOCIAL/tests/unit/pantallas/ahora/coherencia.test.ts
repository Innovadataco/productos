/** Los ejemplos de la vitrina cumplen las reglas de quien entrega el estado: cifras, niveles, lectura y preguntas. */
import { describe, expect, test } from "vitest";
import {
  CASOS_DEL_CONTRATO,
  DATOS_ALERTA,
  DATOS_CALMA,
  ESCENARIOS,
  NOMBRES_CASO,
  NOMBRES_ESCENARIO,
  type NombreCaso,
  type NombreEscenario,
} from "@/app/vitrina/ejemplos.ficticio";
import { SIN_DATOS } from "@/pantallas/ahora/textos";
import type { DatosAhora, EstadoAhora, TramoHora } from "@/pantallas/contrato/ahora";
import { pintar } from "./apoyo";

type Nombre = NombreEscenario | NombreCaso;

const TODOS: readonly (readonly [Nombre, EstadoAhora])[] = [
  ...NOMBRES_ESCENARIO.map((n) => [n, ESCENARIOS[n]] as const),
  ...NOMBRES_CASO.map((n) => [n, CASOS_DEL_CONTRATO[n]] as const),
];

const datosDe = (estado: EstadoAhora) => ("datos" in estado ? estado.datos : undefined);
const ultimo = (d: DatosAhora): TramoHora => d.horas[d.horas.length - 1]!;
const suma = (d: DatosAhora, clave: "menciones" | "enContra" | "sinAnalizar") =>
  d.horas.reduce((total, hora) => total + hora[clave], 0);

const nuncaLeyo = (lectura: DatosAhora["lectura"]) =>
  lectura.tipo === "primera_lectura" ||
  ((lectura.tipo === "en_pausa" || lectura.tipo === "sin_conectar") && lectura.ultima === null);

const minutos = (etiqueta: string) => {
  const [hora, resto] = etiqueta.split(":");
  return Number(hora) * 60 + Number(resto);
};

/** Qué regla rompe un estado. Vacío: ninguna. */
function problemas(estado: EstadoAhora): string[] {
  if (estado.tipo === "sin_datos") return nuncaLeyo(estado.lectura) ? [] : ["sin_datos habiendo leído"];
  const d = datosDe(estado);
  // El tipo deja `respuesta` en una carga sin `datos`; no vale, porque se calculó sobre datos.
  if (!d) return "respuesta" in estado && estado.respuesta ? ["respuesta sin datos"] : [];
  const { lectura, pendientes, mensaje, horas } = d;
  const faltan = suma(d, "sinAnalizar");
  const primeraQueFalta = horas.findIndex((hora) => hora.sinAnalizar > 0);
  const desde = pendientes.sinAnalizar?.desde.etiqueta.split(":")[0];
  // De la última lectura a «ahora». Solo etiquetas «H:MM» del mismo día, como las de los ejemplos.
  const leida = "ultima" in lectura ? lectura.ultima : null;
  const hace = leida ? minutos(ultimo(d).etiqueta) - minutos(leida.etiqueta) : 0;
  const reglas: readonly (readonly [boolean, string])[] = [
    [nuncaLeyo(lectura), "con datos sin haber leído"],
    [
      lectura.tipo !== "al_dia" && mensaje.nivel === "alerta" && !(hace >= 0 && hace <= 60),
      "alerta sin lectura en los últimos 60 minutos",
    ],
    // El nivel del último tramo de reloj puede no ser el de los últimos 60 minutos: manda el del mensaje.
    [lectura.tipo !== "al_dia" && mensaje.nivel === "calma", "calma sin estar al día"],
    [lectura.tipo !== "al_dia" && !mensaje.texto.startsWith("Hasta las "), "sin estar al día no dice hasta cuándo"],
    [lectura.tipo !== "al_dia" && /subieron/i.test(mensaje.texto), "«subieron» sin estar al día"],
    // Que `al_dia.ultima` sea «ahora» es convención de los ejemplos, no del contrato.
    [lectura.tipo === "al_dia" && lectura.ultima.etiqueta !== ultimo(d).etiqueta, "la última hora no es «ahora»"],
    [
      horas.some((h, i) => h.id !== `h-${i}` || (i < horas.length - 1 ? h.etiqueta !== `${i}:00` : !h.etiqueta.startsWith(`${i}:`))),
      "las horas no van seguidas desde la medianoche",
    ],
    [horas.some((h) => h.enContra + h.sinAnalizar > h.menciones), "una hora cuenta más de lo que recibió"],
    [pendientes.sinAnalizar?.cantidad === 0, "si no falta ninguna va null, no cero"],
    [(pendientes.sinAnalizar?.cantidad ?? 0) !== faltan, "lo que falta por analizar no suma"],
    [faltan > 0 && desde !== String(primeraQueFalta), "«desde» no cae en la primera hora con faltantes"],
  ];
  return reglas.filter(([rota]) => rota).map(([, motivo]) => motivo);
}

test.each(TODOS)("el ejemplo «%s» cumple las reglas", (_nombre, estado) => {
  expect(problemas(estado)).toEqual([]);
});

const calma = DATOS_CALMA;
const en = (datos: DatosAhora): EstadoAhora => ({ tipo: "listo", datos });
const conUltimo = (cambios: Partial<TramoHora>): DatosAhora => {
  const horas = [...calma.horas.slice(0, -1), { ...ultimo(calma), ...cambios }] as unknown as DatosAhora["horas"];
  return { ...calma, horas };
};
const hora = { iso: "2027-01-15T20:00:00Z", etiqueta: "15:00" };

/** «sin-analizar», con faltantes desde las 14, diciendo otra hora. */
function conDesde(etiqueta: string): DatosAhora {
  const { datos } = CASOS_DEL_CONTRATO["sin-analizar"] as Extract<EstadoAhora, { tipo: "listo" }>;
  const sinAnalizar = { ...datos.pendientes.sinAnalizar!, desde: { ...hora, etiqueta } };
  return { ...datos, pendientes: { ...datos.pendientes, sinAnalizar } };
}

/** Los mismos datos, atrasados y con otra frase. */
function fuera(datos: DatosAhora, texto: string): DatosAhora {
  return { ...datos, lectura: { tipo: "atrasada", ultima: hora }, mensaje: { ...datos.mensaje, texto } };
}

/** Diez minutos antes del «ahora» de la alerta de la vitrina. */
const RECIENTE = { iso: "2027-01-15T14:00:00Z", etiqueta: "9:00" };
const SIN_AL_DIA: readonly DatosAhora["lectura"][] = [
  { tipo: "atrasada", ultima: RECIENTE },
  { tipo: "en_pausa", motivo: "x_no_responde", ultima: RECIENTE, hasta: null },
  { tipo: "sin_conectar", ultima: RECIENTE },
];

/** La alerta sostenida con lo leído no se apaga por desconectarse o entrar en pausa; `null` también vale. */
test.each(SIN_AL_DIA.flatMap((lectura) => [["alerta", lectura] as const, [null, lectura] as const]))(
  "fuera de «al día» el nivel %s cumple",
  (nivel, lectura) => {
    const mensaje = { ...DATOS_ALERTA.mensaje, nivel, texto: "Hasta las 9:00 iban 17 cuentas en contra." };

    expect(problemas(en({ ...DATOS_ALERTA, lectura, mensaje }))).toEqual([]);
  },
);

test.each<[string, EstadoAhora]>([
  ["sin_datos habiendo leído", { tipo: "sin_datos", lectura: { tipo: "al_dia", ultima: hora } }],
  ["sin_datos habiendo leído", { tipo: "sin_datos", lectura: { tipo: "sin_conectar", ultima: hora } }],
  ["con datos sin haber leído", en({ ...calma, lectura: { tipo: "primera_lectura" } })],
  ["calma sin estar al día", en({ ...calma, lectura: { tipo: "atrasada", ultima: hora } })],
  ["calma sin estar al día", en({ ...calma, lectura: { tipo: "en_pausa", motivo: "x_no_responde", ultima: hora, hasta: null } })],
  ["calma sin estar al día", en({ ...calma, lectura: { tipo: "sin_conectar", ultima: hora } })],
  ["sin estar al día no dice hasta cuándo", en({ ...DATOS_ALERTA, lectura: { tipo: "sin_conectar", ultima: hora } })],
  ["«subieron» sin estar al día", en(fuera(DATOS_ALERTA, "Hasta las 15:00 subieron las críticas."))],
  [
    "si no falta ninguna va null, no cero",
    en({ ...calma, pendientes: { ...calma.pendientes, sinAnalizar: { cantidad: 0, desde: hora, motivo: "en_cola" } } }),
  ],
  ["la última hora no es «ahora»", en(conUltimo({ etiqueta: "15:59" }))],
  ["las horas no van seguidas desde la medianoche", en(conUltimo({ id: "h-99" }))],
  ["una hora cuenta más de lo que recibió", en(conUltimo({ enContra: 99 }))],
  ["lo que falta por analizar no suma", en(conUltimo({ sinAnalizar: 1 }))],
  ["«desde» no cae en la primera hora con faltantes", en(conDesde("15:00"))],
])("la revisión ve «%s»", (motivo, estado) => {
  expect(problemas(estado)).toContain(motivo);
});

const PAUSA_SIN_LECTURA = { tipo: "en_pausa", motivo: "x_sin_permiso", ultima: null, hasta: null } as const;

test("en pausa sin haber leído nunca: «sin_datos» cumple y «listo» no", () => {
  expect(problemas({ tipo: "sin_datos", lectura: PAUSA_SIN_LECTURA })).toEqual([]);
  expect(problemas(en({ ...calma, lectura: PAUSA_SIN_LECTURA }))).toContain("con datos sin haber leído");
});

/** La alerta de la vitrina (son las 9:10), atrasada desde `etiqueta`. */
const alertaLeidaALas = (etiqueta: string): EstadoAhora =>
  en({
    ...DATOS_ALERTA,
    lectura: { tipo: "atrasada", ultima: { ...hora, etiqueta } },
    mensaje: { ...DATOS_ALERTA.mensaje, texto: `Hasta las ${etiqueta} iban 17 cuentas en contra.` },
  });

test("una alerta fuera de «al día» cumple con la última lectura justo 60 minutos atrás", () => {
  expect(problemas(alertaLeidaALas("8:10"))).toEqual([]);
});

test.each([
  ["de hace 61 minutos", "8:09"],
  ["posterior a «ahora»", "9:11"],
])("la revisión ve una alerta sostenida con una lectura %s", (_caso, etiqueta) => {
  expect(problemas(alertaLeidaALas(etiqueta))).toEqual(["alerta sin lectura en los últimos 60 minutos"]);
});

const RESPUESTA = {
  id: "r",
  pregunta: { origen: "opcion", opcionId: "hora-pico", texto: "¿A qué hora hablaron más?" },
  texto: "t",
  calculada: hora,
} as const;

test.each<EstadoAhora>([
  { tipo: "cargando", respuesta: RESPUESTA },
  { tipo: "error", operacion: "cargar", respuesta: RESPUESTA },
])("la revisión ve una respuesta sin datos en «$tipo», y con ellos pasa", (estado) => {
  expect(problemas(estado)).toEqual(["respuesta sin datos"]);
  expect(problemas({ ...estado, datos: calma } as EstadoAhora)).toEqual([]);
});

test("el mensaje en alerta con el último tramo en otro nivel cumple", () => {
  const horas = DATOS_ALERTA.horas.map((h, i) => (i === DATOS_ALERTA.horas.length - 1 ? { ...h, nivel: "calma" } : h));

  expect(problemas(en({ ...DATOS_ALERTA, horas: horas as unknown as DatosAhora["horas"] }))).toEqual([]);
});

/** Entre qué valores puede estar una cifra de la frase. */
type Rango = readonly [minimo: number, maximo: number];
type Cuenta = (hora: TramoHora) => number;

const exacta = (n: number): Rango => [n, n];
const dosUltimos = (d: DatosAhora, cuenta: Cuenta) => d.horas.slice(-2).reduce((total, h) => total + cuenta(h), 0);
/**
 * «En la última hora» son los últimos 60 minutos, que caen en los dos últimos tramos de reloj: no menos que el último
 * ni más que los dos juntos.
 */
const enLaHora = (d: DatosAhora, cuenta: Cuenta): Rango => [cuenta(ultimo(d)), dosUltimos(d, cuenta)];
const menciones: Cuenta = (h) => h.menciones;
const enContra: Cuenta = (h) => h.enContra;
const faltantes: Cuenta = (h) => h.sinAnalizar;
/** Una cuenta puede tener varias menciones: de cuentas solo se sabe que no pasan de las menciones en contra. */
const cuentas = (d: DatosAhora): Rango => [0, dosUltimos(d, enContra)];
/** La frase aprobada de alerta cuenta críticas, o sea menciones en contra. */
const criticas = (d: DatosAhora): readonly Rango[] => [enLaHora(d, enContra)];
const mencionesDeLaHora = (d: DatosAhora): readonly Rango[] => [enLaHora(d, menciones)];

/** Las cifras de cada frase, en el orden en que salen. Sin las horas del reloj. */
const CIFRAS: Readonly<Record<Nombre, (d: DatosAhora) => readonly Rango[]>> = {
  calma: mencionesDeLaHora,
  alerta: criticas,
  pensando: criticas,
  cargando: () => [],
  "sin-datos": () => [],
  "error-carga": () => [],
  "error-pregunta": criticas,
  actualizando: criticas,
  "error-actualizar": criticas,
  "alerta-sin-subir": (d) => [cuentas(d)],
  // Las de gravedad alta no viajan en las horas: solo se comprueba aparte que a esa hora hubo algo en contra.
  "gravedad-alta": () => [exacta(1)],
  "sin-menciones": () => [],
  "sin-analizar": (d) => [enLaHora(d, menciones), enLaHora(d, (h) => h.menciones - h.sinAnalizar)],
  "sin-analizar-sin-nivel": (d) => [enLaHora(d, menciones), enLaHora(d, faltantes)],
  "por-revisar": mencionesDeLaHora,
  vencidas: mencionesDeLaHora,
  "falta-configurar": (d) => [exacta(suma(d, "menciones"))],
  pausa: (d) => [exacta(suma(d, "menciones")), exacta(suma(d, "enContra"))],
  "pausa-por-gasto": (d) => [exacta(suma(d, "menciones")), exacta(suma(d, "enContra"))],
  atrasada: (d) => [exacta(suma(d, "menciones"))],
  desconectada: (d) => [exacta(suma(d, "menciones")), exacta(suma(d, "enContra"))],
  "desconectada-en-alerta": (d) => [cuentas(d)],
  "primera-lectura": () => [],
  respuesta: mencionesDeLaHora,
  "recarga-fallida-con-respuesta": mencionesDeLaHora,
};

const cifras = (texto: string) => (texto.replace(/\d{1,2}:\d{2}/g, "").match(/\d+/g) ?? []).map(Number);

function cuadran(texto: string, rangos: readonly Rango[]): boolean {
  const dichas = cifras(texto);
  return dichas.length === rangos.length && rangos.every(([min, max], i) => dichas[i]! >= min && dichas[i]! <= max);
}

/** Lo que la frase afirma y los tramos permiten desmentir. */
function desmentidos(d: DatosAhora): string[] {
  const { texto } = d.mensaje;
  const analizadas = /(\d+) menciones.*entre las (\d+) que ya analicé/.exec(texto);
  const [minimo, maximo] = enLaHora(d, faltantes);
  const sinContar = analizadas ? Number(analizadas[1]) - Number(analizadas[2]) : minimo;
  const hasta = /^Hasta las (\d{1,2}:\d{2})/.exec(texto)?.[1];
  const aLas = /gravedad alta, a las (\d{1,2}):/.exec(texto)?.[1];
  const ultima = "ultima" in d.lectura ? d.lectura.ultima?.etiqueta : undefined;
  const ninguna = /iban/.test(texto) ? suma(d, "enContra") : ultimo(d).enContra;
  const reglas: readonly (readonly [boolean, string])[] = [
    [/ninguna en contra/i.test(texto) && ninguna > 0, "sí hubo en contra"],
    [/no ha llegado ninguna/.test(texto) && suma(d, "menciones") > 0, "sí llegaron menciones"],
    [sinContar < minimo || sinContar > maximo, "lo que falta no cabe en la última hora"],
    // «Subieron» compara con los 60 minutos anteriores, que los tramos de reloj no permiten calcular. Solo es seguro que
    // para subir tiene que haber algo en contra en la última hora.
    [/^Subieron/.test(texto) && dosUltimos(d, enContra) === 0, "no pudo subir: nada en contra"],
    [hasta !== undefined && hasta !== ultima, "«hasta» no es la última lectura"],
    [aLas !== undefined && !d.horas[Number(aLas)]?.enContra, "a esa hora no hubo nada en contra"],
  ];
  return reglas.filter(([rota]) => rota).map(([, motivo]) => motivo);
}

const conDatos = TODOS.flatMap(([nombre, estado]) => {
  const datos = datosDe(estado);
  return datos ? [[nombre, datos] as const] : [];
});

describe.each(conDatos)("la frase de «%s»", (nombre, datos) => {
  test("dice cifras que caben en sus horas y sus pendientes", () => {
    const rangos = CIFRAS[nombre](datos);

    expect(cuadran(datos.mensaje.texto, rangos), `${cifras(datos.mensaje.texto).join()} en ${JSON.stringify(rangos)}`).toBe(true);
  });

  test("no afirma nada que sus horas desmientan", () => {
    expect(desmentidos(datos)).toEqual([]);
  });
});

const datosDelCaso = (nombre: NombreCaso) => datosDe(CASOS_DEL_CONTRATO[nombre])!;

// «sin-analizar»: tramos 14 (3, faltan 2) y 15 (3). «sin-nivel»: 8 (2) y 9 (15, faltan 14). «sin subir»: 22 y 3 en contra.
test.each<[string, NombreCaso, string]>([
  ["menos menciones que el último tramo", "sin-analizar", "Van 2 menciones; las 3 que ya analicé."],
  ["más menciones que los dos últimos tramos", "sin-analizar", "Van 7 menciones; las 3 que ya analicé."],
  ["más por analizar que en los dos últimos tramos", "sin-analizar-sin-nivel", "Llegaron 16 y me faltan 15."],
  ["menos por analizar que en el último tramo", "sin-analizar-sin-nivel", "Llegaron 16 y me faltan 13."],
  ["más cuentas que menciones en contra", "alerta-sin-subir", "26 cuentas en contra en la última hora."],
])("la revisión ve %s", (_regla, nombre, texto) => {
  const datos = datosDelCaso(nombre);

  expect(cuadran(texto, CIFRAS[nombre](datos))).toBe(false);
});

const conFrase = (nombre: NombreCaso, texto: string): DatosAhora => {
  const datos = datosDelCaso(nombre);
  return { ...datos, mensaje: { ...datos.mensaje, texto } };
};

test.each<[string, NombreCaso, string]>([
  ["sí hubo en contra", "alerta-sin-subir", "Ninguna en contra."],
  ["sí llegaron menciones", "atrasada", "Hoy no ha llegado ninguna mención."],
  ["lo que falta no cabe en la última hora", "sin-analizar", "Van 6 menciones, entre las 3 que ya analicé."],
  ["no pudo subir: nada en contra", "sin-analizar", "Subieron las críticas."],
  ["«hasta» no es la última lectura", "atrasada", "Hasta las 13:11 iban 6."],
  ["a esa hora no hubo nada en contra", "atrasada", "Una de gravedad alta, a las 10:20."],
])("la revisión ve «%s»", (motivo, nombre, texto) => {
  expect(desmentidos(conFrase(nombre, texto))).toContain(motivo);
});

test("hay ejemplos con la última hora repartida entre dos tramos, y con otro nivel en el último", () => {
  const repartida = datosDelCaso("sin-analizar");
  const sinSubir = datosDelCaso("alerta-sin-subir");

  expect(cifras(repartida.mensaje.texto)[0]).toBeGreaterThan(ultimo(repartida).menciones);
  expect(cifras(sinSubir.mensaje.texto)[0]).toBeGreaterThan(ultimo(sinSubir).enContra);
  expect([sinSubir.mensaje.nivel, ultimo(sinSubir).nivel]).toEqual(["alerta", "calma"]);
});

test("desconectada después de haber leído: es «listo», sin nivel y dice hasta cuándo", () => {
  expect(CASOS_DEL_CONTRATO.desconectada).toMatchObject({
    tipo: "listo",
    datos: {
      mensaje: { nivel: null, texto: "Hasta las 14:25 iban 9 menciones hoy, 2 en contra." },
      lectura: { tipo: "sin_conectar", ultima: { etiqueta: "14:25" } },
    },
  });
});

test("desconectada en plena alerta: sigue en alerta, con las cuentas repartidas en los dos últimos tramos", () => {
  const datos = datosDelCaso("desconectada-en-alerta");

  expect(datos).toMatchObject({
    mensaje: {
      nivel: "alerta",
      texto: "Hasta las 14:25 iban 17 cuentas en contra en la última hora, la mayoría por el corte de agua.",
    },
    lectura: { tipo: "sin_conectar", ultima: { etiqueta: "14:25" } },
  });
  expect(ultimo(datos).etiqueta).toBe("14:40");
  expect(cifras(datos.mensaje.texto)[0]).toBeGreaterThan(ultimo(datos).enContra);
});

test("la respuesta a «hora-pico» dice la hora con más menciones y sus cifras", () => {
  const estado = CASOS_DEL_CONTRATO.respuesta as Extract<EstadoAhora, { tipo: "listo" }>;
  const pico = estado.datos.horas.reduce((mayor, h) => (h.menciones > mayor.menciones ? h : mayor));

  expect(estado.respuesta).toMatchObject({
    pregunta: { origen: "opcion", opcionId: "hora-pico" },
    texto: `Entre las 9:00 y las 10:00: ${pico.menciones} menciones, ${pico.enContra} en contra.`,
    calculada: { etiqueta: "15:21" },
  });
  expect(pico.id).toBe("h-9");
});

test("si la recarga falla, la respuesta se conserva con sus datos", () => {
  const antes = CASOS_DEL_CONTRATO.respuesta as Extract<EstadoAhora, { tipo: "listo" }>;

  expect(CASOS_DEL_CONTRATO["recarga-fallida-con-respuesta"]).toEqual({
    tipo: "error",
    operacion: "cargar",
    datos: antes.datos,
    respuesta: antes.respuesta,
  });
});

test("el único caso nuevo sin datos es «primera-lectura»", () => {
  expect(NOMBRES_CASO.filter((nombre) => !datosDe(CASOS_DEL_CONTRATO[nombre]))).toEqual(["primera-lectura"]);
});

/** Las preguntas de los casos nuevos salen del catálogo (§3). Las de los aprobados no se tocan. */
test.each(NOMBRES_CASO.filter((nombre) => nombre !== "primera-lectura"))("«%s» ofrece las preguntas del catálogo, en orden y solo si hay de qué hablar", (nombre) => {
  const datos = datosDelCaso(nombre);
  const ids = datos.mensaje.opciones.map((o) => o.id);
  const faltaAlgo = datos.pendientes.sinAnalizar !== null || datos.pendientes.porRevisar > 0;
  const tema = ids.filter((id) => id.startsWith("tema:"));
  const esperadas = [
    ...tema,
    ...(datos.horas.filter((h) => h.menciones > 0).length >= 2 ? ["hora-pico"] : []),
    ...(faltaAlgo ? ["pendientes"] : []),
  ];

  expect(ids).toEqual(esperadas);
  if (tema.length > 0) expect(suma(datos, "enContra")).toBeGreaterThan(0);
});

test.each(NOMBRES_CASO)("la pantalla pinta «%s» con su frase y su nivel, o sin ninguno", (nombre) => {
  const estado = CASOS_DEL_CONTRATO[nombre];
  const mensaje = datosDe(estado)?.mensaje;
  const html = pintar(estado);

  expect(html).toContain(mensaje ? mensaje.texto : SIN_DATOS);
  expect(/data-nivel="(\w+)"/.exec(html)?.[1] ?? null).toBe(mensaje?.nivel ?? null);
});
