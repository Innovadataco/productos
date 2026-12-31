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

/** Qué regla rompe un estado. Vacío: ninguna. */
function problemas(estado: EstadoAhora): string[] {
  if (estado.tipo === "sin_datos") {
    const { lectura } = estado;
    const nuncaLeyo = lectura.tipo === "primera_lectura" || (lectura.tipo === "sin_conectar" && lectura.ultima === null);
    return nuncaLeyo ? [] : ["sin_datos habiendo leído"];
  }
  const d = datosDe(estado);
  if (!d) return [];
  const { lectura, pendientes, mensaje, horas } = d;
  const faltan = suma(d, "sinAnalizar");
  const primeraQueFalta = horas.findIndex((hora) => hora.sinAnalizar > 0);
  const desde = pendientes.sinAnalizar?.desde.etiqueta.split(":")[0];
  const reglas: readonly (readonly [boolean, string])[] = [
    [lectura.tipo === "sin_conectar" || lectura.tipo === "primera_lectura", "con datos sin haber leído"],
    [lectura.tipo !== "al_dia" && (mensaje.nivel === "calma" || ultimo(d).nivel === "calma"), "calma sin estar al día"],
    [ultimo(d).nivel !== mensaje.nivel, "la última hora y el mensaje difieren de nivel"],
    [lectura.tipo === "al_dia" && lectura.ultima.etiqueta !== ultimo(d).etiqueta, "la última hora no es «ahora»"],
    [
      horas.some((h, i) => h.id !== `h-${i}` || (i < horas.length - 1 ? h.etiqueta !== `${i}:00` : !h.etiqueta.startsWith(`${i}:`))),
      "las horas no van seguidas desde la medianoche",
    ],
    [horas.some((h) => h.enContra + h.sinAnalizar > h.menciones), "una hora cuenta más de lo que recibió"],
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

test.each<[string, EstadoAhora]>([
  ["sin_datos habiendo leído", { tipo: "sin_datos", lectura: { tipo: "al_dia", ultima: hora } }],
  ["sin_datos habiendo leído", { tipo: "sin_datos", lectura: { tipo: "sin_conectar", ultima: hora } }],
  ["con datos sin haber leído", en({ ...calma, lectura: { tipo: "primera_lectura" } })],
  ["calma sin estar al día", en({ ...calma, lectura: { tipo: "atrasada", ultima: hora } })],
  ["calma sin estar al día", en({ ...calma, lectura: { tipo: "en_pausa", motivo: "x_no_responde", ultima: hora, hasta: null } })],
  ["la última hora y el mensaje difieren de nivel", en(conUltimo({ nivel: "alerta" }))],
  ["la última hora no es «ahora»", en(conUltimo({ etiqueta: "15:59" }))],
  ["las horas no van seguidas desde la medianoche", en(conUltimo({ id: "h-99" }))],
  ["una hora cuenta más de lo que recibió", en(conUltimo({ enContra: 99 }))],
  ["lo que falta por analizar no suma", en(conUltimo({ sinAnalizar: 1 }))],
])("la revisión ve «%s»", (motivo, estado) => {
  expect(problemas(estado)).toContain(motivo);
});

/** Las cifras de cada frase, en el orden en que salen, calculadas de las horas y los pendientes. Sin las horas del reloj. */
const CIFRAS: Readonly<Record<Nombre, (d: DatosAhora) => readonly number[]>> = {
  calma: (d) => [ultimo(d).menciones],
  alerta: (d) => [ultimo(d).enContra],
  pensando: (d) => [ultimo(d).enContra],
  cargando: () => [],
  "sin-datos": () => [],
  "error-carga": () => [],
  "error-pregunta": (d) => [ultimo(d).enContra],
  actualizando: (d) => [ultimo(d).enContra],
  "error-actualizar": (d) => [ultimo(d).enContra],
  "alerta-sin-subir": (d) => [ultimo(d).enContra],
  // Las de gravedad alta no viajan en las horas: solo se comprueba aparte que a esa hora hubo algo en contra.
  "gravedad-alta": () => [1],
  "sin-menciones": () => [],
  "sin-analizar": (d) => [ultimo(d).menciones, ultimo(d).menciones - ultimo(d).sinAnalizar],
  "sin-analizar-sin-nivel": (d) => [ultimo(d).menciones, d.pendientes.sinAnalizar!.cantidad],
  "por-revisar": (d) => [ultimo(d).menciones],
  vencidas: (d) => [ultimo(d).menciones],
  "falta-configurar": (d) => [suma(d, "menciones")],
  pausa: (d) => [suma(d, "menciones"), suma(d, "enContra")],
  "pausa-por-gasto": (d) => [suma(d, "menciones"), suma(d, "enContra")],
  atrasada: (d) => [suma(d, "menciones")],
  "primera-lectura": () => [],
  respuesta: (d) => [ultimo(d).menciones],
};

const conDatos = TODOS.flatMap(([nombre, estado]) => {
  const datos = datosDe(estado);
  return datos ? [[nombre, datos] as const] : [];
});
const cifras = (texto: string) => (texto.replace(/\d{1,2}:\d{2}/g, "").match(/\d+/g) ?? []).map(Number);

describe.each(conDatos)("la frase de «%s»", (nombre, datos) => {
  const { texto } = datos.mensaje;

  test("dice las cifras de sus horas y sus pendientes", () => {
    expect(cifras(texto)).toEqual(CIFRAS[nombre](datos));
  });

  test("lo que afirma sin cifras también cuadra", () => {
    if (/ninguna en contra/i.test(texto)) {
      expect(/iban/.test(texto) ? suma(datos, "enContra") : ultimo(datos).enContra).toBe(0);
    }
    if (/no ha llegado ninguna/.test(texto)) expect(suma(datos, "menciones")).toBe(0);
    if (/^Subieron/.test(texto)) expect(datos.horas.at(-2)!.enContra).toBeLessThan(ultimo(datos).enContra);
    const hasta = /^Hasta las (\d{1,2}:\d{2})/.exec(texto)?.[1];
    if (hasta) expect(datos.lectura).toMatchObject({ ultima: { etiqueta: hasta } });
    const aLas = /gravedad alta, a las (\d{1,2}):/.exec(texto)?.[1];
    if (aLas) expect(datos.horas[Number(aLas)]!.enContra).toBeGreaterThan(0);
  });
});

test("la alerta que no sube no tuvo menos en contra la hora anterior", () => {
  const datos = datosDe(CASOS_DEL_CONTRATO["alerta-sin-subir"])!;

  expect(datos.horas.at(-2)!.enContra).toBeGreaterThanOrEqual(ultimo(datos).enContra);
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

/** Las preguntas de los casos nuevos salen del catálogo (§3). Las de los aprobados no se tocan. */
test.each(NOMBRES_CASO)("«%s» ofrece las preguntas del catálogo, en orden y solo si hay de qué hablar", (nombre) => {
  const datos = datosDe(CASOS_DEL_CONTRATO[nombre]);
  if (!datos) return;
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

test("la alerta de la vitrina y la calma siguen siendo lo que eran", () => {
  expect([DATOS_CALMA.mensaje.nivel, DATOS_ALERTA.mensaje.nivel]).toEqual(["calma", "alerta"]);
});
