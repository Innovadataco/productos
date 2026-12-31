/**
 * Candado de la vitrina de componentes (E1-PR0). Lo usa `npm run build` dos veces:
 * - `--limpiar`, antes del build: borra .next, para que nunca se compruebe un build viejo.
 * - sin argumentos, después: el build normal (.next, el que sirve `next start`) no puede contener nada de la vitrina.
 *
 * Comprueba siempre, aunque VIGIA_VITRINA esté en el entorno: `npm run build` fuerza la señal apagada, y la vitrina se
 * construye aparte (`npm run build:vitrina`, en .next-vitrina). Falla también si no ve un build completo: sin manifiesto,
 * sin la ruta «/» o sin la carpeta compilada, no puede dar el build por limpio.
 */
import { existsSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** Prefijo de toda ruta de la vitrina: la de la línea 2 (/vitrina) y la centinela de este candado (/vitrina-candado). */
export const PREFIJO_VITRINA = "/vitrina";

const RAIZ = fileURLToPath(new URL("..", import.meta.url));
const SALIDA = join(RAIZ, ".next");
const MANIFIESTO_APP = join(SALIDA, "app-path-routes-manifest.json");
const MANIFIESTO_PAGES = join(SALIDA, "server", "pages-manifest.json");
const COMPILADO = join(SALIDA, "server", "app");
const PUBLICO = join(RAIZ, "public");

/**
 * Las rutas o archivos que son de la vitrina. Recibe rutas web («/vitrina/…») y rutas de archivo relativas a una carpeta
 * («vitrina-candado/page.js»), que se normalizan a «/…» antes de comparar.
 */
export function rutasDeVitrina(rutas) {
  return rutas
    .map((ruta) => (ruta.startsWith("/") ? ruta : `/${ruta.split(sep).join("/")}`))
    .filter((ruta) => ruta.startsWith(PREFIJO_VITRINA));
}

function archivosDe(carpeta) {
  if (!existsSync(carpeta)) return [];
  return readdirSync(carpeta, { recursive: true, withFileTypes: true })
    .filter((entrada) => entrada.isFile())
    .map((entrada) => relative(carpeta, join(entrada.parentPath, entrada.name)));
}

/** Está en el servidor de mentira (src/app/vitrina/entrada/servicio.ficticio.ts) y en ningún otro sitio de src/. */
export const MARCA_DEL_DOBLE = "vigia-servidor-de-mentira-7f3a";

/** Los archivos compilados, en esas carpetas, que traen el servidor de mentira. */
export function conServidorDeMentira(carpetas) {
  return carpetas.flatMap((carpeta) =>
    archivosDe(carpeta)
      .filter((archivo) => readFileSync(join(carpeta, archivo), "utf8").includes(MARCA_DEL_DOBLE))
      .map((archivo) => join(carpeta, archivo)),
  );
}

function leerJson(ruta) {
  return JSON.parse(readFileSync(ruta, "utf8"));
}

function fallar(mensaje) {
  process.stderr.write(`comprobar-vitrina: ${mensaje}\n`);
  process.exit(1);
}

function comprobar() {
  if (!existsSync(MANIFIESTO_APP) || !existsSync(COMPILADO)) fallar("no hay un build en .next; corra `npm run build`");
  const rutasApp = Object.values(leerJson(MANIFIESTO_APP));
  if (!rutasApp.includes("/")) fallar("el manifiesto de .next no tiene la ruta «/»: el build está incompleto");
  const rutasPages = existsSync(MANIFIESTO_PAGES) ? Object.keys(leerJson(MANIFIESTO_PAGES)) : [];
  const encontradas = [
    ...rutasDeVitrina(rutasApp),
    ...rutasDeVitrina(rutasPages),
    ...rutasDeVitrina(archivosDe(COMPILADO)),
    ...rutasDeVitrina(archivosDe(PUBLICO)),
  ];
  if (encontradas.length > 0) {
    fallar(`el build normal contiene la vitrina: ${[...new Set(encontradas)].join(", ")}. La vitrina se construye con \`npm run build:vitrina\`.`);
  }
  const marcados = conServidorDeMentira([join(SALIDA, "static"), join(SALIDA, "server")]);
  if (marcados.length > 0) fallar(`el build normal contiene el servidor de mentira: ${marcados.join(", ")}`);
  process.stdout.write("comprobar-vitrina: el build normal no contiene la vitrina\n");
}

function principal(argumentos) {
  if (argumentos.length === 0) return comprobar();
  if (argumentos.length === 1 && argumentos[0] === "--limpiar") return rmSync(SALIDA, { recursive: true, force: true });
  fallar("uso: comprobar-vitrina.mjs [--limpiar]");
}

const invocado = process.argv[1];
if (invocado && existsSync(invocado) && realpathSync(invocado) === fileURLToPath(import.meta.url)) principal(process.argv.slice(2));
