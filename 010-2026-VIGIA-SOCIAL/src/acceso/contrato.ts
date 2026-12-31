/**
 * Contrato con el navegador (E1-PR1b §1.1). Es lo ÚNICO de `src/acceso/` que el navegador puede importar: solo
 * tipos y una constante, con `import type`, que desaparece al compilar. Lo exige el candado del contrato.
 */
import type {
  AuthenticationResponseJSON, PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON, RegistrationResponseJSON,
} from "@simplewebauthn/server";

/** El código va en el fragmento: `${origen}/primera-vez#<codigo>` */
export const RUTA_PRIMERA_VEZ = "/primera-vez";

export type Equipo = "celular" | "computador";

// Lo que envía el navegador
export type PedidoMirarEnlace = { codigo: string };
export type PedidoEmpezarRegistro = { codigo: string };
export type PedidoTerminarRegistro = { respuesta: RegistrationResponseJSON; equipo: Equipo };
/** Se manda `{}` como JSON: sin cuerpo, el servidor responde 400. */
export type PedidoEmpezarEntrada = Record<string, never>;
export type PedidoTerminarEntrada = { respuesta: AuthenticationResponseJSON };

// Lo que recibe
export type CuerpoMirarEnlace = { estado: "sirve" } | { estado: "no_sirve" };
export type CuerpoEmpezarRegistro =
  | { estado: "listo"; opciones: PublicKeyCredentialCreationOptionsJSON }
  | { estado: "no_sirve" };
export type CuerpoTerminarRegistro =
  | { estado: "registrado" } | { estado: "no_sirve" }
  | { estado: "equipo_no_sirve" } | { estado: "fallo" };
export type CuerpoEmpezarEntrada = { estado: "listo"; opciones: PublicKeyCredentialRequestOptionsJSON };
export type CuerpoTerminarEntrada = { estado: "entro" } | { estado: "fallo" };
export type ClienteElegible = { id: string; nombre: string };
export type CuerpoClientes =
  | { estado: "clientes"; clientes: readonly ClienteElegible[] } | { estado: "sin_sesion" };
export type CuerpoElegirCliente = { estado: "elegido" } | { estado: "no_se_pudo" };
export type CuerpoSalir = { estado: "fuera" };

export type CuerpoRechazo =
  | { estado: "origen_no_permitido" }  // 403
  | { estado: "pedido_invalido" }      // 400: no es JSON o pasa del tope
  | { estado: "ocupado" }              // 429
  | { estado: "no_disponible" };       // 503: sin configuración o sin base
