/**
 * Batería de contrato del almacén de la conexión con X. Hoy corre contra el de memoria y mañana contra la base,
 * con su propia fábrica: dos clientes con dos usuarios cada uno, el reloj que la batería le pasa e instancias con
 * conexiones distintas (ver `EscenarioDeConexion`).
 */
import { describe } from "vitest";
import { contratoDelAgente } from "./contrato-agente";
import { contratoDelAbandono, contratoDeLaBaja } from "./contrato-baja";
import { contratoDeLaRenovacion } from "./contrato-renovacion";
import { contratoDeLaRevision } from "./contrato-revision";
import { contratoDeLaWeb } from "./contrato-web";
import { contratoDeLaConstancia } from "./contrato-constancia";
import type { FabricaAlmacenDeConexion } from "./escenario";

export type { EscenarioDeConexion, FabricaAlmacenDeConexion, FilaCompleta } from "./escenario";

export function contratoDelAlmacenDeConexion(nombre: string, fabrica: FabricaAlmacenDeConexion): void {
  describe(`almacén de la conexión con X · ${nombre}`, () => {
    contratoDeLaWeb(fabrica);
    contratoDeLaRenovacion(fabrica);
    contratoDelAgente(fabrica);
    contratoDeLaRevision(fabrica);
    contratoDeLaBaja(fabrica);
    contratoDelAbandono(fabrica);
    contratoDeLaConstancia(fabrica);
  });
}
