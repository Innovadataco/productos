/**
 * En el Mac del dueño (con red): pide a Yahoo la serie diaria de los nemotécnicos de su lista privada (hasta 40) y escribe por
 * stdout el CSV de cierres que `importar-historia` carga en el migrador (vía B, E2b-Y):
 *   ./node_modules/.bin/tsx scripts/exportar-historia.ts --nemos <lista.txt> --desde 2022-01-01 [--hasta AAAA-MM-DD] --contador <archivo> > <historia.csv.parcial> && mv …
 * (No hay script npm: package.json no se toca en esta fase.) Se niega a escribir en una terminal y en un archivo que otros
 * puedan leer (el CSV muestra qué especies hay): la salida va a un archivo de la carpeta 700 de la corrida, nunca a la carpeta
 * privada del dueño. La salida y la lista deben ser archivos propios con modo & 077 = 0 (la salida puede ser un tubo). Sin base de datos. Por stderr solo conteos, códigos y números de línea de la lista; nunca
 * nemotécnicos ni precios. Ritmo y cortes: src/precios/historia/politica.ts (nunca desde el VPS).
 * Salida: 0 bien · 3 alguna especie quedó fuera · 7 corte (bloqueo o tope diario; el CSV trae las completas) · 2 uso o lista
 * ilegible, salida o lista no privadas, o falta --contador · 1 lista inválida, sin cierres, tope del CSV o la salida se cerró.
 */
import { closeSync, constants, fstatSync, openSync } from "node:fs";
import { leerArchivoAcotado } from "../src/lib/archivo-acotado";
import { escribirCompleto } from "../src/precios/exportar";
import {
  ErrorArgumentosCarga, MENSAJE_SALIDA_TERMINAL, USO_EXPORTAR_HISTORIA, exportarHistoria, leerArgumentosHistoria, reporteHistoria, validarArchivoPrivado,
  validarSalida, type ArgumentosHistoria, type ValidacionArchivo,
} from "../src/precios/historia/exportar-historia";
import { abrirContadorDia, type ContadorDia } from "../src/precios/historia/politica";
import { diaIso, fechaEnBogota } from "../src/precios/horario";
import { MAX_BYTES_LISTA, leerListaNemos, type NemoDeLista } from "../src/precios/lista-nemos";
import { reporteErroresCsv } from "../src/precios/reporte";

function argumentos(): ArgumentosHistoria | null {
  try {
    return leerArgumentosHistoria(process.argv.slice(2), process.env, fechaEnBogota(new Date()));
  } catch (e) {
    if (!(e instanceof ErrorArgumentosCarga)) throw e;
    console.error(`❌ ${e.message}\n${USO_EXPORTAR_HISTORIA}`);
    return null;
  }
}

/** Revisa el descriptor de stdout (fstat): archivo propio y privado, o un tubo. */
function salidaPrivada(): ValidacionArchivo {
  try {
    return validarArchivoPrivado(fstatSync(1), process.getuid?.(), true);
  } catch {
    return { ok: false, codigo: "ARCHIVO_NO_PRIVADO" };
  }
}

/** Revisa la lista con fstat de su descriptor, antes de leerla. Si no se puede abrir, lo dice la lectura (LISTA_ILEGIBLE). */
function listaPrivada(ruta: string): ValidacionArchivo {
  let fd: number;
  try {
    fd = openSync(ruta, constants.O_RDONLY | constants.O_NONBLOCK);
  } catch {
    return { ok: true };
  }
  try {
    return validarArchivoPrivado(fstatSync(fd), process.getuid?.(), false);
  } catch {
    return { ok: false, codigo: "ARCHIVO_NO_PRIVADO" };
  } finally {
    closeSync(fd);
  }
}

/** La lista, o el código de salida si no sirve (2 si no se puede leer; 1 si su contenido no vale). */
function lista(ruta: string): readonly NemoDeLista[] | 1 | 2 {
  const privada = listaPrivada(ruta);
  if (!privada.ok) {
    console.error(
      privada.codigo === "ARCHIVO_NO_REGULAR"
        ? "❌ LISTA_NO_REGULAR · la lista debe ser un archivo regular."
        : "❌ LISTA_NO_PRIVADA · la lista debe ser un archivo propio sin permisos para grupo ni otros (chmod 600).",
    );
    return 2;
  }
  const leida = leerArchivoAcotado(ruta, MAX_BYTES_LISTA);
  if (!leida.ok && leida.codigo === "ARCHIVO_DEMASIADO_GRANDE") {
    console.error(`❌ LISTA_DEMASIADO_GRANDE · la lista pasa de ${MAX_BYTES_LISTA} bytes.`);
    return 1;
  }
  if (!leida.ok) {
    console.error(`❌ ${leida.codigo === "ARCHIVO_NO_REGULAR" ? "LISTA_NO_REGULAR" : "LISTA_ILEGIBLE"} · no se pudo leer la lista indicada (debe ser un archivo regular).`);
    return 2;
  }
  const r = leerListaNemos(leida.bytes);
  if (r.ok) return r.nemos;
  for (const linea of reporteErroresCsv(r, "LISTA_INVALIDA")) console.error(linea);
  return 1;
}

/** El contador del tope diario y de la marca de corte; el código de salida si no se puede abrir (falla cerrado: sin contador no se pide). */
function contador(ruta: string): ContadorDia | 1 {
  const r = abrirContadorDia(ruta, diaIso(fechaEnBogota(new Date())));
  if (r.ok) return r.contador;
  console.error(`❌ ${r.codigo} · el contador del tope diario no se puede usar; no se pidió nada.`);
  return 1;
}

async function main(): Promise<number> {
  const a = argumentos();
  if (a === null) return 2;
  if (!validarSalida(process.stdout.isTTY).ok) {
    console.error(MENSAJE_SALIDA_TERMINAL);
    return 2;
  }
  if (!salidaPrivada().ok) {
    console.error("❌ SALIDA_NO_PRIVADA · la salida debe ser un archivo propio sin permisos para grupo ni otros (chmod 600) o un tubo.");
    return 2;
  }
  const nemos = lista(a.nemos);
  if (typeof nemos === "number") return nemos;
  const tope = contador(a.contador);
  if (tope === 1) return 1;
  const r = await exportarHistoria({ lista: nemos, desde: a.desde, hasta: a.hasta, ahora: new Date(), buscar: fetch, contador: tope });
  const reporte = reporteHistoria(r);
  if (r.csv !== null) {
    try {
      await escribirCompleto(process.stdout, r.csv);
    } catch {
      console.error("❌ SALIDA_CERRADA · no se pudo escribir el CSV completo (¿se cerró el tubo o se llenó el disco?): no lo use.");
      return 1;
    }
  }
  for (const linea of reporte.lineas) console.error(linea);
  return reporte.codigoSalida;
}

// Sin process.exit(): el CSV termina de escribirse antes de que el proceso acabe (en macOS un tubo es asíncrono).
main()
  .then((codigo) => {
    process.exitCode = codigo;
  })
  .catch((e: unknown) => {
    console.error(`❌ La exportación de la historia falló: ${e instanceof Error ? e.name : "error"}`);
    process.exitCode = 1;
  });
