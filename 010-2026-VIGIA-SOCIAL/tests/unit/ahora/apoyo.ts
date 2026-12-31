/** Resúmenes y lecturas inventados para las pruebas de «Ahora». */
import type { LecturaAhora } from "@/pantallas/contrato/ahora";
import type { Conteos, Resumen, TramoResumen, VentanaActual } from "@/ahora/resumen";

export const ZONA = "America/Bogota"; // UTC-5, sin horario de verano.
export const AGUA = "el corte de agua";
export const PUENTE = "la obra del puente";

/** Hora de Bogotá del 15-01-2027; `dia` permite ayer. */
export const hora = (hhmm: string, dia = 15): Date => new Date(`2027-01-${dia}T${hhmm.padStart(5, "0")}:00-05:00`);

export function conteos(menciones = 0, cambios: Partial<Conteos> = {}): Conteos {
  return { menciones, analizadas: menciones, enContra: 0, sinAnalizar: 0, porRevisar: 0, ...cambios };
}

/** Un día del que pudo perderse algo. */
export const aMedias = (c: Conteos = conteos()) => ({ ...c, completo: false });

export function ventana(menciones = 0, cambios: Partial<VentanaActual> = {}): VentanaActual {
  return { ...conteos(menciones), autoresEnContra: 0, autoresEnContraOPendientes: 0, temas: [], ...cambios };
}

export function tramo(desde: Date, menciones = 0, cambios: Partial<TramoResumen> = {}): TramoResumen {
  return { desde, ...conteos(menciones), autoresEnContra: 0, autoresEnContraOPendientes: 0, ...cambios };
}

/** `hoy` puede ir sin decir si está completo: por omisión lo está. */
export type Cambios = Omit<Partial<Resumen>, "hoy"> & { readonly hoy?: Conteos & { readonly completo?: boolean } };

export function resumen({ hoy = conteos(), ...cambios }: Cambios = {}): Resumen {
  return {
    ahora: hora("15:21"),
    zona: ZONA,
    ventanaMin: 60,
    configurado: true,
    ventana: ventana(),
    anterior: { autoresEnContraOPendientes: 0 },
    hoy: { completo: true, ...hoy },
    temas: [AGUA, PUENTE].map((nombre) => ({ nombre, enContra: 0, enContraGravedadAlta: 0, autores: 0 })),
    gravedadAlta: { total: 0, deAyer: 0, recientes: [] },
    parcialEn: null,
    tramos: [tramo(hora("0:00"))],
    pendientes: { sinAnalizar: 0, masViejaEn: null, porRevisar: 0, vencidas: 0 },
    ...cambios,
  };
}

const momento = (en: Date) => ({ iso: en.toISOString(), etiqueta: "x" });

export const alDia = (ultima = hora("15:20")): LecturaAhora => ({ tipo: "al_dia", ultima: momento(ultima) });
export const atrasada = (ultima: Date): LecturaAhora => ({ tipo: "atrasada", ultima: momento(ultima) });
export const sinConectar = (ultima: Date | null): LecturaAhora => ({
  tipo: "sin_conectar",
  ultima: ultima && momento(ultima),
});
export const enPausa = (ultima: Date | null): LecturaAhora => ({
  tipo: "en_pausa",
  motivo: "x_no_responde",
  ultima: ultima && momento(ultima),
  hasta: null,
});
