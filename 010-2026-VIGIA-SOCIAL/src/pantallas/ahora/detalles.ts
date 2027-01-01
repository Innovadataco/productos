/** Cómo va la lectura y qué falta, en palabras. Puro: del contrato a renglones. */
import type { AjusteIlegible, LecturaAhora, PendientesAhora } from "../contrato/ahora";
import * as textos from "./textos";

export interface Detalle {
  readonly texto: string;
  /** Lo que explica por qué no se sabe el nivel o por qué falta algo: va más fuerte. */
  readonly motivo?: boolean;
}

const motivo = (texto: string): Detalle => ({ texto, motivo: true });

function deLectura(lectura: LecturaAhora): readonly Detalle[] {
  const ultima = "ultima" in lectura && lectura.ultima ? [textos.ultimaLectura(lectura.ultima.etiqueta)] : [];
  switch (lectura.tipo) {
    case "al_dia":
      return ultima.map((texto) => ({ texto }));
    case "atrasada":
      return [motivo(textos.ATRASADA), ...ultima.map((texto) => ({ texto }))];
    case "primera_lectura":
      return [motivo(textos.PRIMERA_LECTURA)];
    case "sin_conectar":
      return [motivo(lectura.ultima ? textos.DESCONECTADA : textos.SIN_CONECTAR), ...ultima.map((texto) => ({ texto }))];
    case "en_pausa": {
      const cuando = [...ultima, ...(lectura.hasta ? [textos.enPausaHasta(lectura.hasta.etiqueta)] : [])];
      return [motivo(textos.MOTIVO_PAUSA[lectura.motivo]), ...(cuando.length > 0 ? [{ texto: cuando.join(" · ") }] : [])];
    }
    default: {
      const imposible: never = lectura;
      return imposible;
    }
  }
}

function dePendientes({ sinAnalizar, porRevisar, vencidas }: PendientesAhora): readonly Detalle[] {
  const causa = sinAnalizar && textos.MOTIVO_SIN_ANALIZAR[sinAnalizar.motivo];
  return [
    ...(sinAnalizar ? [{ texto: textos.sinAnalizar(sinAnalizar.cantidad, sinAnalizar.desde.etiqueta) }] : []),
    ...(causa ? [motivo(causa)] : []),
    ...(porRevisar > 0 ? [{ texto: textos.porRevisar(porRevisar) }] : []),
    ...(vencidas > 0 ? [{ texto: textos.vencidas(vencidas) }] : []),
  ];
}

export function detallesDe(
  lectura: LecturaAhora,
  pendientes?: PendientesAhora,
  ajuste?: AjusteIlegible,
): readonly Detalle[] {
  return [
    ...(ajuste ? [motivo(textos.AJUSTE_ILEGIBLE[ajuste])] : []),
    ...deLectura(lectura),
    ...(pendientes ? dePendientes(pendientes) : []),
  ];
}
