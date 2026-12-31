/** El nivel lo decide el código con cuentas distintas, nunca con mensajes (contrato §2, regla 1). */
import type { LecturaAhora, NivelAhora } from "@/pantallas/contrato/ahora";
import type { Autores, Resumen } from "./resumen";

const MINUTO_MS = 60_000;
/** Lo más que dura una alerta sin lecturas nuevas, aunque la ventana del cliente sea más larga (contrato). */
const SIN_LEER_MAXIMO_MIN = 60;

export interface Regla {
  readonly umbral: number;
  readonly lectura: LecturaAhora;
}

/** «No puedo decirlo» (`null`) es la salida de todo lo que no alcance para alerta ni asegure calma. */
function decidir(r: Resumen, conteo: Autores, { umbral, lectura }: Regla): NivelAhora | null {
  const { autoresEnContra: a, autoresEnContraOPendientes: ap } = conteo;
  if (a === null || lectura.tipo === "primera_lectura") return null;
  if (a >= umbral) return "alerta";
  return lectura.tipo === "al_dia" && r.configurado && ap !== null && ap < umbral ? "calma" : null;
}

/** Sin estar al día, lo leído solo sostiene la alerta mientras la última lectura caiga dentro de la ventana y no pase de una hora. */
function yaNoSostiene(r: Resumen, lectura: LecturaAhora): boolean {
  if (lectura.tipo === "al_dia" || lectura.tipo === "primera_lectura") return false;
  if (!lectura.ultima) return true;
  return r.ahora.getTime() - Date.parse(lectura.ultima.iso) > Math.min(r.ventanaMin, SIN_LEER_MAXIMO_MIN) * MINUTO_MS;
}

export function nivelDe(r: Resumen, regla: Regla): NivelAhora | null {
  return yaNoSostiene(r, regla.lectura) ? null : decidir(r, r.ventana, regla);
}

/** El de un tramo de reloj es su historia: no caduca. */
export function nivelDeTramo(r: Resumen, tramo: Autores, regla: Regla): NivelAhora | null {
  return decidir(r, tramo, regla);
}
