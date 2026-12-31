/** El nivel lo decide el código con cuentas distintas, nunca con mensajes (contrato §2, regla 1). */
import type { LecturaAhora, NivelAhora } from "@/pantallas/contrato/ahora";
import type { Autores, Resumen, TramoResumen } from "./resumen";
import { lecturaVigente, minutosSinGuardar } from "./vigencia";

/** Lo más que dura una alerta sin lecturas nuevas, aunque la ventana del cliente sea más larga (contrato). */
const SIN_LEER_MAXIMO_MIN = 60;

export interface Regla {
  readonly umbral: number;
  readonly lectura: LecturaAhora;
}

/** «No puedo decirlo» (`null`) es la salida de todo lo que no alcance para alerta ni asegure calma. */
function decidir(r: Resumen, conteo: Autores, { umbral, lectura }: Regla): NivelAhora | null {
  const { autoresEnContra: a, autoresEnContraOPendientes: ap } = conteo;
  if (lectura.tipo === "primera_lectura") return null;
  if (a >= umbral) return "alerta";
  const alDia = lecturaVigente(r, lectura).tipo === "al_dia";
  return alDia && r.configurado && ap !== null && ap < umbral ? "calma" : null;
}

/** Lo leído solo sostiene la alerta mientras lo último guardado caiga dentro de la ventana y no pase de una hora. */
function yaNoSostiene(r: Resumen, lectura: LecturaAhora): boolean {
  const minutos = minutosSinGuardar(r, lectura);
  return minutos === null || !(minutos <= Math.min(r.ventanaMin, SIN_LEER_MAXIMO_MIN));
}

export function nivelDe(r: Resumen, regla: Regla): NivelAhora | null {
  return yaNoSostiene(r, regla.lectura) ? null : decidir(r, r.ventana, regla);
}

/** El de un tramo de reloj es su historia: la alerta no caduca, la calma sí. Del que aún no se ha leído, no hay calma. */
export function nivelDeTramo(r: Resumen, tramo: Autores & Pick<TramoResumen, "desde">, regla: Regla): NivelAhora | null {
  const nivel = decidir(r, tramo, regla);
  const ultima = "ultima" in regla.lectura ? regla.lectura.ultima : null;
  const leido = ultima !== null && Date.parse(ultima.iso) >= tramo.desde.getTime();
  return nivel === "calma" && !leido ? null : nivel;
}
