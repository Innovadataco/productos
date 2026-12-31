/** Corre en el navegador antes de que Next arranque. */
import { apartarCodigo } from "./conexion/entrada/codigo-del-enlace";

if (typeof window !== "undefined") apartarCodigo(window);
