/**
 * La cabecera `Set-Cookie` de sesión tal como la arma src/acceso/cookies.ts, para probarla en el navegador: ese archivo
 * lleva `server-only` y Playwright no lo puede importar. tests/unit/acceso/cookie-de-prueba.test.ts exige que sean iguales.
 */
export const NOMBRE_DE_COOKIE_DE_SESION = "__Host-vigia_sesion";

export function cabeceraDeSesion(token: string, vidaS: number): string {
  return `${NOMBRE_DE_COOKIE_DE_SESION}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${vidaS}`;
}
