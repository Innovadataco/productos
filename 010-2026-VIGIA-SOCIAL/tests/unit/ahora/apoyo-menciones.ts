/** De una lista de menciones inventadas al resumen que daría la base: la versión lenta y obvia de los conteos. */
import type { Autores, Conteos, Resumen, TramoResumen } from "@/ahora/resumen";
import { medianocheDe, tramosDeHoy } from "@/ahora/tiempo";
import { AGUA, PUENTE, ZONA } from "./apoyo";

/** Lo que cambia de un cliente a otro. */
export interface Cliente {
  readonly ventanaMin?: number;
  readonly configurado?: boolean;
  readonly zona?: string;
  /** El inicio de la última lectura terminada. */
  readonly ultima?: Date;
}

export interface Mencion {
  readonly en: Date;
  readonly autor: string;
  readonly estado: "clasificada" | "pendiente" | "por_revisar" | "sin_texto";
  readonly enContra: boolean;
  readonly tema: string;
  readonly alta: boolean;
  /** Su publicación ya no está: no se sabe de qué cuenta era. */
  readonly borrada?: boolean;
  /** Cuándo se guardó; si no se dice, cuando se escribió. */
  readonly guardada?: Date;
}

const MINUTO_MS = 60_000;
const critica = (m: Mencion) => m.estado === "clasificada" && m.enContra;
const podriaSerlo = (m: Mencion) => critica(m) || m.estado !== "clasificada";
const cuantas = (de: readonly Mencion[], si: (m: Mencion) => boolean) => de.filter(si).length;
const autoresDe = (de: readonly Mencion[]) => new Set(de.map((m) => m.autor)).size;

/** `null` si falta la publicación de alguna. */
const todosDe = (de: readonly Mencion[]) => (de.some((m) => m.borrada) ? null : autoresDe(de));

const contar = (de: readonly Mencion[]): Conteos & Autores => ({
  menciones: de.length,
  analizadas: cuantas(de, (m) => m.estado === "clasificada"),
  enContra: cuantas(de, critica),
  sinAnalizar: cuantas(de, (m) => m.estado === "pendiente"),
  porRevisar: cuantas(de, (m) => m.estado === "por_revisar"),
  autoresEnContra: autoresDe(de.filter((m) => critica(m) && !m.borrada)),
  autoresEnContraOPendientes: todosDe(de.filter(podriaSerlo)),
});

const porTemaDe = (de: readonly Mencion[], nombre: string) => de.filter((m) => critica(m) && m.tema === nombre);

export function resumenDe(menciones: readonly Mencion[], ahora: Date, cliente: Cliente = {}): Resumen {
  const { ventanaMin = 60, configurado = true, zona = ZONA, ultima = ahora } = cliente;
  const entre = (desde: number, hasta: number) => menciones.filter((m) => m.en.getTime() > desde && m.en.getTime() <= hasta);
  const t = ahora.getTime();
  const largo = ventanaMin * MINUTO_MS;
  const ventana = entre(t - largo, t);
  const medianoche = medianocheDe(ahora, zona);
  const hoy = menciones.filter((m) => m.en >= medianoche && m.en <= ahora);
  const inicios = tramosDeHoy(ahora, zona);
  const altas = menciones
    .filter((m) => m.estado === "clasificada" && m.alta && (m.en >= medianoche || ventana.includes(m)))
    .toSorted((a, b) => b.en.getTime() - a.en.getTime());
  const pendientes = menciones.filter((m) => m.estado === "pendiente");
  const temas = [AGUA, PUENTE];
  const minuto = (en: Date) => Math.floor(en.getTime() / MINUTO_MS);
  const posteriores = menciones.filter((m) => !m.borrada && m.en <= ahora && minuto(m.en) > minuto(ultima));
  const [parcialEn = null] = posteriores.map((m) => m.guardada ?? m.en).toSorted((a, b) => b.getTime() - a.getTime());
  return {
    ahora,
    zona,
    ventanaMin,
    configurado,
    ventana: { ...contar(ventana), temas: temas.map((nombre) => ({
        nombre,
        autores: autoresDe(porTemaDe(ventana, nombre).filter((m) => !m.borrada)),
      })) },
    anterior: contar(entre(t - 2 * largo, t - largo)),
    hoy: { ...contar(hoy), completo: ultima >= medianoche && parcialEn === null },
    parcialEn,
    temas: temas.map((nombre) => {
      const suyas = porTemaDe(hoy, nombre);
      return { nombre, enContra: suyas.length, enContraGravedadAlta: cuantas(suyas, (m) => m.alta), autores: todosDe(suyas) };
    }),
    gravedadAlta: {
      total: altas.length,
      deAyer: cuantas(altas, (m) => m.en < medianoche),
      recientes: altas.slice(0, 3).map(({ en, tema }) => ({ en, tema })),
    },
    tramos: inicios.map((desde, i): TramoResumen => {
      const fin = inicios[i + 1];
      return { desde, ...contar(hoy.filter((m) => m.en >= desde && (!fin || m.en < fin))) };
    }) as unknown as Resumen["tramos"],
    pendientes: {
      sinAnalizar: pendientes.length,
      masViejaEn: pendientes.length > 0 ? new Date(Math.min(...pendientes.map((m) => m.en.getTime()))) : null,
      porRevisar: cuantas(menciones, (m) => m.estado === "por_revisar"),
      vencidas: 0,
    },
  };
}
