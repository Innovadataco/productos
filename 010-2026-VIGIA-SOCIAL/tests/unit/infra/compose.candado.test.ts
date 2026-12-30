/**
 * Candado de infraestructura local: el único contenedor de 010 se llama vs-010-*, escucha solo en 127.0.0.1:5440,
 * tiene tope de memoria y usa su propio volumen. Lee el YAML como texto con un lector mínimo (sin dependencias):
 * entiende mapas, listas de escalares y escalares por sangría; cualquier otra forma se reporta como problema.
 */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

type Nodo = string | string[] | { [clave: string]: Nodo };
type Mapa = { [clave: string]: Nodo };

const limpiar = (valor: string): string => valor.trim().replace(/^(["'])(.*)\1$/, "$2");

function leerYaml(texto: string): Mapa {
  const lineas = texto
    .split("\n")
    .filter((l) => l.trim() !== "" && !l.trim().startsWith("#"))
    .map((l) => ({ sangria: l.length - l.trimStart().length, texto: l.trim() }));
  let i = 0;
  const bloque = (sangria: number): Nodo => {
    if (lineas[i]?.texto.startsWith("- ")) {
      const lista: string[] = [];
      while (lineas[i]?.sangria === sangria && lineas[i]?.texto.startsWith("- ")) lista.push(limpiar(lineas[i++]!.texto.slice(2)));
      return lista;
    }
    const mapa: Mapa = {};
    while (lineas[i]?.sangria === sangria) {
      const partes = /^([\w.-]+):(?:\s+(.*))?$/.exec(lineas[i]!.texto);
      if (!partes) throw new Error(`línea no entendida: ${lineas[i]!.texto}`);
      const [, clave, valor] = partes;
      if (clave! in mapa) throw new Error(`clave repetida: ${clave}`);
      i++;
      const hijo = lineas[i];
      mapa[clave!] = valor !== undefined ? limpiar(valor) : hijo && hijo.sangria > sangria ? bloque(hijo.sangria) : "";
    }
    return mapa;
  };
  const raiz = bloque(0);
  if (i !== lineas.length || typeof raiz === "string" || Array.isArray(raiz)) throw new Error("sangría no entendida");
  return raiz;
}

const comoMapa = (n: Nodo | undefined): Mapa => (n && typeof n === "object" && !Array.isArray(n) ? n : {});
const comoLista = (n: Nodo | undefined): string[] => (Array.isArray(n) ? n : []);

function problemasDelCompose(texto: string): string[] {
  let raiz: Mapa;
  try {
    raiz = leerYaml(texto);
  } catch (error) {
    return [(error as Error).message];
  }
  const servicios = comoMapa(raiz.services);
  const db = comoMapa(servicios.db);
  const volumenes = comoLista(db.volumes);
  const declarados = Object.keys(comoMapa(raiz.volumes));
  const esPropio = (montaje: string): boolean => {
    const origen = montaje.split(":")[0]!;
    return origen.startsWith("vs010_") && declarados.includes(origen);
  };
  const reglas: ReadonlyArray<readonly [boolean, string]> = [
    [raiz.name === "vs-010", "name debe ser vs-010"],
    [Object.keys(servicios).join() === "db", "un solo servicio: db"],
    [db.image === "postgres:16-alpine", "image debe ser postgres:16-alpine"],
    [db.container_name === "vs-010-db", "container_name debe ser vs-010-db"],
    [comoLista(db.ports).join() === "127.0.0.1:5440:5432", "ports debe ser exactamente 127.0.0.1:5440:5432"],
    [db.mem_limit === "384m", "mem_limit debe ser 384m"],
    [volumenes.length > 0 && volumenes.every(esPropio), "solo volúmenes nombrados propios (vs010_*)"],
    [!("network_mode" in db) && !("privileged" in db), "sin network_mode ni privileged"],
  ];
  return reglas.filter(([cumple]) => !cumple).map(([, motivo]) => motivo);
}

const RUTA = new URL("../../../docker-compose.yml", import.meta.url);
const real = (): string => (existsSync(RUTA) ? readFileSync(RUTA, "utf8") : "");

describe("candado del docker-compose de 010", () => {
  test("el docker-compose.yml real cumple", () => {
    expect(problemasDelCompose(real())).toEqual([]);
  });

  test.each([
    ["se publica en todas las interfaces", "127.0.0.1:5440:5432", "5440:5432", /ports/],
    ["cambia el puerto", "127.0.0.1:5440:5432", "127.0.0.1:5441:5432", /ports/],
    ["se quita el tope de memoria", "    mem_limit: 384m\n", "", /mem_limit/],
    ["sube el tope de memoria", "mem_limit: 384m", "mem_limit: 2g", /mem_limit/],
    ["cambia el nombre del proyecto", "name: vs-010\n", "name: otro\n", /name debe/],
    ["cambia el nombre del contenedor", "container_name: vs-010-db", "container_name: db", /container_name/],
    ["monta una carpeta del equipo", "- vs010_postgres:/var", "- ./datos:/var", /volúmenes/],
    ["agrega otro servicio", "services:\n", "services:\n  otro:\n    image: x\n", /un solo servicio/],
  ])("muerde si %s", (_caso, antes, despues, motivo) => {
    expect(real()).toContain(antes);
    expect(problemasDelCompose(real().replace(antes, despues)).join("\n")).toMatch(motivo);
  });
});
