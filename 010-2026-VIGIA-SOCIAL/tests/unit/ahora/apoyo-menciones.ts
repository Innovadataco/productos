/** De una lista de menciones inventadas al resumen que daría la base: la versión lenta y obvia de los conteos. */
import type { Autores, Conteos, Resumen, TramoResumen } from "@/ahora/resumen";
import { medianocheDe, tramosDeHoy } from "@/ahora/tiempo";
import { AGUA, PUENTE, ZONA } from "./apoyo";

export interface Mencion {
  readonly en: Date;
  readonly autor: string;
  readonly estado: "clasificada" | "pendiente" | "por_revisar" | "sin_texto";
  readonly enContra: boolean;
  readonly tema: string;
  readonly alta: boolean;
}

const MINUTO_MS = 60_000;
const critica = (m: Mencion) => m.estado === "clasificada" && m.enContra;
const falta = (m: Mencion) => m.estado === "pendiente" || m.estado === "por_revisar";
const cuantas = (de: readonly Mencion[], si: (m: Mencion) => boolean) => de.filter(si).length;
const autoresDe = (de: readonly Mencion[]) => new Set(de.map((m) => m.autor)).size;

const contar = (de: readonly Mencion[]): Conteos & Autores => ({
  menciones: de.length,
  analizadas: cuantas(de, (m) => m.estado === "clasificada"),
  enContra: cuantas(de, critica),
  sinAnalizar: cuantas(de, (m) => m.estado === "pendiente"),
  porRevisar: cuantas(de, (m) => m.estado === "por_revisar"),
  autoresEnContra: autoresDe(de.filter(critica)),
  autoresEnContraOPendientes: autoresDe(de.filter((m) => critica(m) || falta(m))),
});

const porTemaDe = (de: readonly Mencion[], nombre: string) => de.filter((m) => critica(m) && m.tema === nombre);

export function resumenDe(menciones: readonly Mencion[], ahora: Date, ventanaMin = 60): Resumen {
  const entre = (desde: number, hasta: number) => menciones.filter((m) => m.en.getTime() > desde && m.en.getTime() <= hasta);
  const t = ahora.getTime();
  const largo = ventanaMin * MINUTO_MS;
  const ventana = entre(t - largo, t);
  const medianoche = medianocheDe(ahora, ZONA);
  const hoy = menciones.filter((m) => m.en >= medianoche && m.en <= ahora);
  const inicios = tramosDeHoy(ahora, ZONA);
  const altas = menciones
    .filter((m) => m.estado === "clasificada" && m.alta && (m.en >= medianoche || ventana.includes(m)))
    .toSorted((a, b) => b.en.getTime() - a.en.getTime());
  const pendientes = menciones.filter((m) => m.estado === "pendiente");
  const temas = [AGUA, PUENTE];
  return {
    ahora,
    zona: ZONA,
    ventanaMin,
    configurado: true,
    ventana: { ...contar(ventana), temas: temas.map((nombre) => ({ nombre, enContra: porTemaDe(ventana, nombre).length })) },
    anterior: contar(entre(t - 2 * largo, t - largo)),
    hoy: contar(hoy),
    temas: temas.map((nombre) => {
      const suyas = porTemaDe(hoy, nombre);
      return { nombre, enContra: suyas.length, enContraGravedadAlta: cuantas(suyas, (m) => m.alta), autores: autoresDe(suyas) };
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
