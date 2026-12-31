/** Lo que responde la ruta `cliente`: solo el estado, nunca nombres, ids ni cuántos. */
import type { CuerpoClientes, CuerpoElegirCliente } from "../../acceso/contrato";

export type CuerpoCliente =
  | CuerpoElegirCliente
  | Extract<CuerpoClientes, { estado: "sin_sesion" }>
  | { estado: "sin_cliente" }
  | { estado: "varios_clientes" };
