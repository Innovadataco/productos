/** Reparte una vuelta entre los clientes: con inicio rotado, tope de simultáneos y sin que uno corte a los demás. */
import { anotarSinCaer } from "@/agente/ciclo";
import { ErrorMostrable } from "@/errores";

export interface OpcionesPorCliente {
  readonly vuelta: number;
  readonly aLaVez: number;
  readonly senal: AbortSignal;
  alFallar(id: string, error: unknown): void;
}

export async function porCadaCliente(
  ids: readonly string[],
  { vuelta, aLaVez, senal, alFallar }: OpcionesPorCliente,
  fn: (id: string) => Promise<void>,
): Promise<void> {
  // Con un tope así no se atendería a nadie, y en silencio.
  if (!Number.isInteger(aLaVez) || aLaVez < 1) throw new ErrorMostrable("aLaVez debe ser un entero mayor que cero");
  if (ids.length === 0) return;
  const primero = vuelta % ids.length;
  const enOrden = [...ids.slice(primero), ...ids.slice(0, primero)];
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
