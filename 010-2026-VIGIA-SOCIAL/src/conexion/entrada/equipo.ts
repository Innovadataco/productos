/** Qué palabra usar. Lo decide el servidor. El iPad se presenta como Mac y dirá «equipo», que es correcto. */
import type { Equipo } from "../../pantallas/entrada/contrato";

export const equipoDe = (userAgent: string | null): Equipo =>
  /iPhone|Android/.test(userAgent ?? "") ? "celular" : "computador";
