/** Entrada del proceso agente (`npm run agente`). */
import { correrAgente } from "@/agente/arrancar";
import { relojReal } from "@/agente/reloj";
import { NIVEL_LOG_OMISION, leerEntorno } from "@/config/entorno";
import { comprobarBaseAlArrancar, desconectarAlSalir } from "@/db/arranque";
import { motivoMostrable } from "@/errores";
import { crearRegistro } from "@/registro/log";

async function principal(): Promise<void> {
  const { nivelLog } = leerEntorno(process.env);
  const registro = crearRegistro({ nivel: nivelLog });
  // Sin base, o con otro rol, el agente no arranca.
  await comprobarBaseAlArrancar("vs010_agente");
  const codigo = await correrAgente({ registro, proceso: process, entorno: process.env });
  await desconectar();
  terminar(codigo);
}

/** Una base que no contesta no puede impedir salir. */
const PLAZO_DESCONEXION_MS = 5_000;

async function desconectar(): Promise<void> {
  const plazo = new AbortController();
  await Promise.race([desconectarAlSalir(), relojReal.esperar(PLAZO_DESCONEXION_MS, plazo.signal)]);
  plazo.abort();
}

/**
 * Si venció la gracia puede quedar algo colgado que mantenga vivo a Node: se termina de verdad, pero después de que
 * salgan las líneas ya escritas (con una tubería, stdout puede ir con retraso).
 */
function terminar(codigo: number): void {
  process.exitCode = codigo;
  process.stdout.write("", () => process.exit(codigo));
}

principal().catch((error: unknown) => {
  // El entorno puede ser justo lo inválido: se registra con el nivel por omisión.
  crearRegistro({ nivel: NIVEL_LOG_OMISION }).error("agente no pudo arrancar", { error: motivoMostrable(error) });
  process.exitCode = 1;
});
