/**
 * Lo que sale de `src/ahora` cumple las reglas del contrato v0.8, las mismas que la línea de pantallas exige a sus
 * ejemplos (tests/unit/pantallas/ahora/coherencia.test.ts). Sobre días inventados con una semilla fija.
 */
import { describe, expect, test } from "vitest";
import { horasDe, mensajeDe } from "@/ahora/mensaje";
import { responder } from "@/ahora/respuestas";
import type { Conteos, Resumen } from "@/ahora/resumen";
import { conArticulo, horaDeReloj, relojDe } from "@/ahora/tiempo";
import type { LecturaAhora } from "@/pantallas/contrato/ahora";
import { AGUA, alDia, atrasada, enPausa, hora, PUENTE, sinConectar } from "./apoyo";
import { resumenDe, type Mencion } from "./apoyo-menciones";

const UMBRAL = 5;
const MINUTO_MS = 60_000;
const DIAS = 400;

/** Mulberry32: la misma semilla da el mismo día. */
function azar(semilla: number): () => number {
  let a = semilla;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

interface Dia {
  readonly r: Resumen;
  readonly lectura: LecturaAhora;
  readonly ultima: Date;
}

function dia(semilla: number): Dia {
  const al = azar(semilla);
  const entero = (n: number) => Math.floor(al() * n);
  const ahora = new Date(hora("0:05").getTime() + entero(23 * 60) * MINUTO_MS);
  const modo = entero(4);
  const ultima = new Date(ahora.getTime() - (modo === 0 ? Math.max(0, entero(150) - 75) : entero(150)) * MINUTO_MS);
  const lectura = [alDia, atrasada, enPausa, sinConectar][modo]!(ultima);
  const estados = ["clasificada", "clasificada", "clasificada", "pendiente", "por_revisar", "sin_texto"] as const;
  const hostil = al();
  const nadaAnalizado = al() < 0.1;
  const conBorradas = al() < 0.2;
  // Una lectura a medias ya guardó parte de lo que llegó después de la última terminada.
  const hasta = al() < 0.2 ? ahora : ultima;
  const menciones = Array.from({ length: entero(40) }, (): Mencion => ({
    en: new Date(hasta.getTime() - Math.floor(al() ** 2 * 10 * 60) * MINUTO_MS),
    autor: `autor-${entero(25)}`,
    estado: nadaAnalizado ? estados[3 + entero(2)]! : al() < 0.5 ? "clasificada" : estados[entero(estados.length)]!,
    enContra: al() < hostil,
    tema: al() < 0.7 ? AGUA : PUENTE,
    alta: al() < 0.03,
    borrada: conBorradas && al() < 0.1,
  }));
  const cliente = {
    ventanaMin: [60, 60, 15, 180][entero(4)]!,
    configurado: al() < 0.8,
    zona: ["America/Bogota", "America/Bogota", "Asia/Tokyo"][entero(3)]!,
  };
  const r = resumenDe(menciones, ahora, { ...cliente, ultima });
  // A veces se saltó una página de hoy.
  const completo = r.hoy.completo && al() < 0.9;
  return { r: { ...r, hoy: { ...r.hoy, completo } }, lectura, ultima };
}

const noSeAnaliza = (c: Conteos): boolean => c.analizadas + c.sinAnalizar + c.porRevisar < c.menciones;

/** Qué regla se rompe. Vacío: ninguna. */
function problemas({ r, lectura, ultima }: Dia): string[] {
  const regla = { umbral: UMBRAL, lectura };
  const { nivel, texto, opciones } = mensajeDe(r, regla);
  const horas = horasDe(r, regla);
  const suma = (clave: "menciones" | "enContra" | "sinAnalizar") => horas.reduce((n, h) => n + h[clave], 0);
  const hace = (r.ahora.getTime() - ultima.getTime()) / MINUTO_MS;
  // Pasados 30 minutos, o media ventana si es menos, ya no vale como «al día», aunque llegue así.
  const fuera = lectura.tipo !== "al_dia" || hace > Math.min(30, r.ventanaMin / 2);
  const maximo = Math.max(...r.tramos.map((t) => t.menciones));
  const pico = r.tramos.findLast((t) => t.menciones === maximo)!;
  const incompleto = (c: { menciones: number; analizadas: number }) => c.analizadas < c.menciones;
  const [, cifra, donde] = /(\d+) menci(?:ón|ones) (hoy|en la última hora|en los últimos)/.exec(texto) ?? [];
  const seco = /ninguna en contra(?! (entre las|en la única))/;
  const deHoy = relojDe(ultima, r.zona).dia === relojDe(r.ahora, r.zona).dia;
  const cuando = conArticulo(horaDeReloj(relojDe(ultima, r.zona)));
  const aMedias = nivel === "alerta" && r.parcialEn !== null;
  const ids = opciones.map((o) => o.id);
  const faltanDeHoy = r.tramos.reduce((n, t) => n + t.sinAnalizar, 0);
  const respuestas = ["tema:corte-de-agua", "tema:obra-del-puente", "hora-pico", "pendientes"].map(
    (opcionId) => responder(r, { opcionId, lectura })!.texto,
  );
  const todo = [texto, ...respuestas];
  const niegaEnSeco = respuestas.slice(0, 2).some((t) => /menciones en contra por [^.]*(?<!analicé)\.$/.test(t) && /no (hay|había)/.test(t));
  const reglas: readonly (readonly [boolean, string])[] = [
    [fuera && nivel === "calma", "calma sin estar al día"],
    [hace > 30 && (nivel === "calma" || /tranquilo/.test(texto) || horas.some((h) => h.nivel === "calma")),
      "calma con una lectura de hace más de 30 minutos"],
    [cifra !== undefined && Number(cifra) !== (donde === "hoy" ? r.hoy : r.ventana).menciones, "la cifra no cuenta todas las recibidas"],
    [seco.test(texto) && incompleto(fuera ? r.hoy : r.ventana), "«ninguna en contra» sin decir entre cuántas"],
    [seco.test(respuestas[2]!) && incompleto(pico), "la hora pico dice «ninguna en contra» sin decir entre cuántas"],
    [!fuera && nivel === null && r.ventana.enContra > 0 && r.configurado && !/ en contra/.test(texto), "calla críticas ya analizadas"],
    [/, por (el|la)/.test(texto.split(". ")[0]!) && nivel === "alerta", "da el tema por el de todas las cuentas"],
    [/todavía sin analizar(?! o por revisar)/.test(texto) && (fuera ? r.hoy : r.ventana).porRevisar > 0,
      "da por «sin analizar» lo que espera revisión"],
    [/todavía sin analizar/.test(texto) && noSeAnaliza(fuera ? r.hoy : r.ventana), "promete analizar lo que llegó sin texto"],
    [/todavía sin analizar/.test(respuestas[2]!) && noSeAnaliza(pico), "la hora pico promete analizar lo que llegó sin texto"],
    [!deHoy && r.ventana.enContra > 0 && !/ en contra/.test(texto), "calla las críticas de anoche"],
    [r.hoy.menciones > 0 && todo.some((t) => /de hoy no tengo/.test(t)), "niega las de hoy que ya tiene"],
    [respuestas.slice(0, 2).some((t) => /\d+ menci\S+ en contra/.test(t) && !/que ya analicé/.test(t))
      && r.hoy.sinAnalizar + r.hoy.porRevisar > 0, "un tema calla lo que falta por analizar"],
    [fuera && nivel === "alerta" && hace > 60 && !r.parcialEn, "alerta sin lectura en los últimos 60 minutos"],
    [nivel === "calma" && (r.ventana.autoresEnContraOPendientes ?? UMBRAL) >= UMBRAL, "calma pudiendo haber alerta"],
    [!fuera && nivel !== "alerta" && r.ventana.autoresEnContra >= UMBRAL, "calla una alerta"],
    [fuera && !(aMedias ? texto.includes(`. Desde ${cuando}`) : texto.startsWith(`Hasta ${cuando}`)), "no dice hasta cuándo"],
    [fuera && r.parcialEn !== null && [texto, ...respuestas.slice(0, 3)].some((t) => /^Hasta las? \d+:\d\d (de ayer )?(iban?|no había)/.test(t)), "fecha con la última lectura lo que se guardó después"],
    [!r.hoy.completo && todo.some((t) => /Hoy no ha llegado|no había llegado|^Ahora no me falta nada/.test(t)), "niega lo de hoy sin saberlo"],
    [!r.hoy.completo && niegaEnSeco, "niega críticas de hoy sin saberlo"],
    [horas.some((h, i) => h.nivel === "calma" && r.tramos[i]!.desde > ultima), "calma en una hora sin leer"],
    [fuera && /subieron/i.test(texto), "«subieron» sin estar al día"],
    [/^Subieron/.test(texto) && (r.anterior.autoresEnContraOPendientes ?? Infinity) >= r.ventana.autoresEnContra, "no subieron"],
    [horas.some((h) => h.enContra + h.sinAnalizar > h.menciones), "una hora cuenta más de lo que recibió"],
    [suma("sinAnalizar") !== faltanDeHoy, "lo que falta por analizar no suma"],
    [horas.some((h, i) => h.id !== `h-${i}`), "las horas no van seguidas desde la medianoche"],
    [/^Hoy no ha llegado ninguna mención\.$/.test(texto) && suma("menciones") > 0, "sí llegaron menciones"],
    [deHoy && /ninguna en contra\./.test(texto) && fuera && suma("enContra") > 0, "sí hubo en contra"],
    [!fuera && /ninguna en contra\./.test(texto) && r.ventana.enContra > 0, "sí hubo en contra en la ventana"],
    [ids.some((id) => id.startsWith("tema:")) !== r.temas.some((t) => t.enContra > 0), "pregunta de tema de más o de menos"],
    [ids.includes("hora-pico") !== horas.filter((h) => h.menciones > 0).length >= 2, "pregunta de hora de más o de menos"],
    [ids.includes("pendientes") !== r.pendientes.sinAnalizar + r.pendientes.porRevisar > 0, "pregunta de pendientes de más o de menos"],
    [nivel === "calma" && !r.configurado, "calma sin configurar"],
    [todo.some((t) => /(^|\D)0 (menciones|cuentas)/.test(t)), "dice «0 menciones»"],
    [todo.some((t) => /undefined|null|NaN/.test(t)), "se le escapa un valor vacío"],
    [fuera && respuestas.slice(0, 3).some((t) => !t.startsWith("Hasta ")), "una respuesta sin fechar"],
    [respuestas.some((t) => /entre (las? \d+:\d+) y \1/i.test(t)), "un rango que empieza y acaba igual"],
    [niegaEnSeco && r.hoy.analizadas < r.hoy.menciones, "niega críticas sin haberlo analizado todo"],
    [horas.at(-1)!.etiqueta !== horaDeReloj(relojDe(r.ahora, r.zona)), "la última hora no marca «ahora»"],
    [r.pendientes.sinAnalizar > 0 && !respuestas[3]!.includes("por analizar"), "calla lo que falta por analizar"],
    [r.gravedadAlta.total > 0 !== /gravedad alta/.test(texto), "calla o inventa la gravedad alta"],
  ];
  return reglas.filter(([rota]) => rota).map(([, motivo]) => motivo);
}

const DIAS_INVENTADOS = Array.from({ length: DIAS }, (_, i) => [i, dia(i)] as const);

test(`${DIAS} días inventados cumplen las reglas del contrato`, () => {
  const rotos = DIAS_INVENTADOS.flatMap(([i, d]) => {
    const que = problemas(d);
    return que.length > 0 ? [`${i}: ${que.join(", ")} · ${mensajeDe(d.r, { umbral: UMBRAL, lectura: d.lectura }).texto}`] : [];
  });
  expect(rotos).toEqual([]);
});

test("esos días pasan por los tres niveles, dentro y fuera de «al día»", () => {
  const vistos = new Set(DIAS_INVENTADOS.map(([, { r, lectura, ultima }]) =>
    `${lectura.tipo === "al_dia" && r.ahora.getTime() - ultima.getTime() <= Math.min(30, r.ventanaMin / 2) * MINUTO_MS ? "dentro" : "fuera"} ${mensajeDe(r, { umbral: UMBRAL, lectura }).nivel}`));
  expect([...vistos].toSorted()).toEqual(["dentro alerta", "dentro calma", "dentro null", "fuera alerta", "fuera null"]);
});

describe("lo que espera revisión", () => {
  const una = (estado: Mencion["estado"]): Mencion =>
    ({ en: hora("15:10"), autor: "autor-1", estado, enContra: false, tema: AGUA, alta: false });

  test("no cuenta como sin analizar en su hora: la pantalla lo cuenta aparte", () => {
    const r = resumenDe([una("pendiente"), una("por_revisar"), una("por_revisar"), una("sin_texto")], hora("15:21"));
    expect(horasDe(r, { umbral: UMBRAL, lectura: alDia() }).at(-1)).toMatchObject({ menciones: 4, sinAnalizar: 1 });
  });
});
