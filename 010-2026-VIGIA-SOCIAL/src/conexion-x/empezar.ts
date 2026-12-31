/** Prepara la autorización y guarda el intento: del `state`, solo su huella; el verificador, cifrado. */
import { esDiaDeCiclo } from "@/gasto/ciclo-cobro";
import { prepararAutorizacion, type Preparacion } from "@/x/autorizar";
import { ErrorXConfiguracion } from "@/x/errores";
import type { AppX } from "@/x/transporte";
import { exigirMismoCliente } from "./comun";
import type { CuerpoEmpezarX } from "./contrato";
import type { DepsWeb } from "./deps";
import { huellaDeSesionParaX, huellaDeState } from "./huellas";

/** `null`: la configuración de la app no sirve. */
function preparar(d: DepsWeb, app: AppX): Preparacion | null {
  try {
    return prepararAutorizacion(app, d.x);
  } catch (error) {
    if (error instanceof ErrorXConfiguracion) return null;
    throw error;
  }
}

export async function empezar(d: DepsWeb): Promise<CuerpoEmpezarX> {
  exigirMismoCliente(d.almacen, d.cifrador, d.sesion);
  if (!(await d.sesion.sigue())) return { estado: "sin_sesion" };
  // Sin día de ciclo no se podría preguntar después qué cuenta entró.
  if (!d.app || !esDiaDeCiclo(d.diaDeCiclo)) return { estado: "sin_configurar" };
  const preparada = preparar(d, d.app);
  if (!preparada) return { estado: "sin_configurar" };
  const id = d.nuevoId();
  const r = await d.almacen.guardarIntento({
    id,
    huellas: {
      state: huellaDeState(preparada.estado.revelar()),
      sesion: huellaDeSesionParaX(d.sesion.token.revelar()),
    },
    verificadorSobre: d.cifrador.cifrarVerificador(id, preparada.verificador),
    llaveVersion: d.cifrador.version,
  });
  return r === "guardado" ? { estado: "listo", url: preparada.url } : { estado: r };
}
