/** El almacén real de la web más la lectura que usa `GET estado`, para que el contrato la pruebe. */
import type { AlmacenWeb } from "@/conexion-x/almacen";
import { leerMostrada } from "@/conexion-x/almacen-web-base";
import type { EnTransaccion } from "@/gasto/transaccion";
import type { AlmacenWebDePrueba } from "./escenario";

export const conMostrada = (almacen: AlmacenWeb, enTransaccion: EnTransaccion): AlmacenWebDePrueba => ({
  ...almacen,
  ultima: () => enTransaccion(leerMostrada),
});
