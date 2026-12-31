/**
 * Lista cerrada de roles de un usuario en un cliente. El administrador de IDC no es un rol de cliente: es la condición
 * global de `administrador_idc`. Un rol nuevo entra aquí y en una migración que cambie el CHECK.
 */
export const ROLES_CLIENTE = ["ejecutivo"] as const;

export type RolCliente = (typeof ROLES_CLIENTE)[number];

/** Tope de la base para la columna: protege la forma aunque la lista crezca. */
export const LARGO_MAXIMO_ROL = 40;
