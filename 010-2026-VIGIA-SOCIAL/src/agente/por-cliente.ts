/** Reparte una vuelta entre los clientes: con inicio rotado, tope de simultáneos y sin que uno corte a los demás. */
import { anotarSinCaer } from "@/agente/ciclo";
import { ErrorMostrable } from "@/errores";

export interface OpcionesPorCliente {
  readonly vuelta: number;
  readonly aLaVez: number;
  readonly senal: AbortSignal;
  alFallar(id: string, error: unknown): void;
}

/** El mismo orden empezando cada vuelta por otro: los de delante no se quedan con todo. */
export function rotados(ids: readonly string[], vuelta: number): string[] {
  const primero = ids.length === 0 ? 0 : vuelta % ids.length;
  return [...ids.slice(primero), ...ids.slice(0, primero)];
}

export async function porCadaCliente(
  ids: readonly string[],
  { vuelta, aLaVez, senal, alFallar }: OpcionesPorCliente,
  fn: (id: string) => Promise<void>,
): Promise<void> {
  // Con un tope así no se atendería a nadie, y en silencio.
  if (!Number.isInteger(aLaVez) || aLaVez < 1) throw new ErrorMostrable("aLaVez debe ser un entero mayor que cero");
  if (ids.length === 0) return;
  const enOrden = rotados(ids, vuelta);
  // Un solo iterador compartido: cada cliente lo toma un único trabajador.
  const pendientes = enOrden.values();

  const trabajar = async (): Promise<void> => {
    while (!senal.aborted) {
      const siguiente = pendientes.next();
      if (siguiente.done) return;
      try {
        await fn(siguiente.value);
      } catch (error) {
        anotarSinCaer("falló un cliente", () => alFallar(siguiente.value, error));
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(aLaVez, enOrden.length) }, trabajar));
}
