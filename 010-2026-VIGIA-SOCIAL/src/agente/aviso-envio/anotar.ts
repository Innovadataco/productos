/** Lo que los ciclos de envío dejan en el registro: ids y motivos, cada cosa una vez por hora. */
import type { Registrar } from "@/agente/aviso-destino/abrir";
import { crearLimiteDeAvisos } from "@/agente/avisos";
import { anotarSinCaer } from "@/agente/ciclo";
import type { Reloj } from "@/agente/reloj";
import { datosDeError } from "@/lectura/registro-de-error";
import type { Registro } from "@/registro/log";

export interface Anotador {
  readonly registrar: Registrar;
  motivo(motivo: string, datos: Readonly<Record<string, string>>): void;
  falla(paso: string, cliente: string, error: unknown): void;
}

export function crearAnotador(registro: Registro, reloj: Reloj, ciclo: string): Anotador {
  const toca = crearLimiteDeAvisos(() => reloj.ahora());
  const decir = (nivel: "warn" | "error", clave: string, mensaje: string, datos: object): void =>
    anotarSinCaer(mensaje, () => {
      if (toca(clave)) registro[nivel](mensaje, { ciclo, ...datos });
    });
  return Object.freeze({
    registrar: (evento: string, datos: Readonly<Record<string, string>>) =>
      decir("warn", `${evento}:${datos.cliente}:${datos.usuario}`, evento, datos),
    motivo: (motivo: string, datos: Readonly<Record<string, string>>) =>
      decir("warn", `motivo:${datos.cliente}:${motivo}`, "un aviso no salió", { ...datos, motivo }),
    falla: (paso: string, cliente: string, error: unknown) =>
      decir("error", `${paso}:${cliente}`, "falló un paso de los avisos", { cliente, paso, ...datosDeError(error) }),
  });
}
