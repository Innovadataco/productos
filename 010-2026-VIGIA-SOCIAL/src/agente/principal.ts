/** Entrada del proceso agente (`npm run agente`). */
import { crearAgente } from "@/agente/agente";
import { NIVEL_LOG_OMISION, leerEntorno } from "@/config/entorno";
import { comprobarBaseAlArrancar } from "@/db/arranque";
import { crearRegistro } from "@/registro/log";

async function principal(): Promise<void> {
  const { nivelLog } = leerEntorno(process.env);
  const registro = crearRegistro({ nivel: nivelLog });
  // Sin base, o con otro rol, el agente no arranca.
  await comprobarBaseAlArrancar("vs010_agente");
  process.exitCode = await crearAgente({ registro, proceso: process }).iniciar();
}

principal().catch((error: unknown) => {
  // El entorno puede ser justo lo inválido: se registra con el nivel por omisión.
  const motivo = error instanceof Error ? error.message : "error desconocido";
  crearRegistro({ nivel: NIVEL_LOG_OMISION }).error("agente no pudo arrancar", { error: motivo });
  process.exitCode = 1;
});
