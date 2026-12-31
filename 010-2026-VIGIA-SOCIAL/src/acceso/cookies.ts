import "server-only";

/** Las dos cookies de §1.5. Solo este archivo las arma y las lee. `Secure` no se quita nunca. */
const COOKIE_DE_SESION = "__Host-vigia_sesion";
const COOKIE_DE_RETO = "__Host-vigia_reto";
const VIDA_DE_COOKIE_DE_RETO_S = 5 * 60;
/** Lax en la sesión (§13): llegar desde un enlace de otro sitio no hace ver «Entrar» a quien sigue adentro. */
const MISMO_SITIO_DE_SESION = "Lax";
const MISMO_SITIO_DE_RETO = "Strict";
/** base64url y el punto del sobre: nada que pueda abrir otro atributo u otra cabecera. */
const VALOR_ADMITIDO = /^[A-Za-z0-9_.-]+$/;
/** Solo el espacio y el tabulador de la cabecera. `trim()` quitaría también otros que el navegador sí distingue. */
const BORDES = /^[ \t]+|[ \t]+$/g;

function armar(nombre: string, valor: string, vidaS: number, mismoSitio: "Lax" | "Strict"): string {
  return `${nombre}=${valor}; Path=/; HttpOnly; Secure; SameSite=${mismoSitio}; Max-Age=${vidaS}`;
}

function exigirValor(valor: string): string {
  if (!VALOR_ADMITIDO.test(valor)) throw new Error("valor de cookie no admitido");
  return valor;
}

export function cookieDeSesion(token: string, venceEn: Date, ahora: number = Date.now()): string {
  const vidaS = Math.max(0, Math.floor((venceEn.getTime() - ahora) / 1000));
  return armar(COOKIE_DE_SESION, exigirValor(token), vidaS, MISMO_SITIO_DE_SESION);
}

export function cookieDeReto(sobre: string): string {
  return armar(COOKIE_DE_RETO, exigirValor(sobre), VIDA_DE_COOKIE_DE_RETO_S, MISMO_SITIO_DE_RETO);
}

export function borrarCookieDeSesion(): string {
  return armar(COOKIE_DE_SESION, "", 0, MISMO_SITIO_DE_SESION);
}

export function borrarCookieDeReto(): string {
  return armar(COOKIE_DE_RETO, "", 0, MISMO_SITIO_DE_RETO);
}

/** El valor si el nombre llega exactamente una vez y no está vacío. Repetido, no se sabe cuál es: ninguna. */
function leerCookie(cabecera: string | null, nombre: string): string | null {
  const valores = (cabecera ?? "").split(";").flatMap((par) => {
    const igual = par.indexOf("=");
    if (igual < 0 || par.slice(0, igual).replace(BORDES, "") !== nombre) return [];
    return [par.slice(igual + 1).replace(BORDES, "")];
  });
  return valores.length === 1 && valores[0] ? valores[0] : null;
}

export function leerCookieDeSesion(cabecera: string | null): string | null {
  return leerCookie(cabecera, COOKIE_DE_SESION);
}

export function leerCookieDeReto(cabecera: string | null): string | null {
  return leerCookie(cabecera, COOKIE_DE_RETO);
}
