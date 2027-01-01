/** Lo que responden las rutas de «Ahora». Solo tipos: los usan el servidor y el navegador. */
import type { AjusteIlegible, DatosAhora, LecturaAhora, RespuestaAhora } from "../../pantallas/contrato/ahora";

/** Igual a lo que entrega `leerAhora` (contrato 6a-6b, §3). */
export type CargaAhora =
  | { readonly tipo: "datos"; readonly datos: DatosAhora }
  | { readonly tipo: "sin_datos"; readonly lectura: LecturaAhora; readonly ajuste?: AjusteIlegible };

/** Igual a lo que entrega `responderSugerida`. */
export type RespuestaSugerida =
  | { readonly tipo: "respondida"; readonly respuesta: RespuestaAhora; readonly carga: CargaAhora }
  | { readonly tipo: "no_reconocida" };

/** GET /api/ahora, con 200. */
export type CuerpoAhora = { readonly estado: "listo"; readonly carga: CargaAhora };
/** POST /api/ahora/pregunta, con 200. */
export type CuerpoPregunta =
  | { readonly estado: "respondida"; readonly respuesta: RespuestaAhora; readonly carga: CargaAhora }
  | { readonly estado: "no_reconocida" };
/** 401 en cualquiera de las dos. */
export type CuerpoSinSesion = { readonly estado: "sin_sesion" };
