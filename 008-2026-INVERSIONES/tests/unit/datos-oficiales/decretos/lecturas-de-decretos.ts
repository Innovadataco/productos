// Apoyo del candado de decretos en USD (lecturas-en-pesos.candado.test.ts): encuentra, en el texto de un archivo, CADA lectura de
// dividendo_decretado y dice qué trae su `where`. Una lectura es:
// - `<algo>.dividendoDecretado.<findMany | findFirst | findFirstOrThrow | findUnique | findUniqueOrThrow | aggregate | groupBy | count>(…)`,
//   con saltos de línea entre las piezas;
// - la tabla usada sin método (desestructurada, guardada en una variable o pasada): no se puede seguir, cuenta como lectura sin where;
// - la relación `dividendosDecretados` / `decretosRegistrados` dentro de un include o un select;
// - `$queryRaw` / `$queryRawUnsafe` cuyo texto nombra dividendo_decretado.
// Las escrituras (create, update, updateMany, delete…) no son lecturas. Puro: solo texto.

export type TipoLectura = "METODO" | "SIN_METODO" | "RELACION" | "SQL";

export interface Lectura {
  readonly tipo: TipoLectura;
  /** 1, 2, 3… en el orden del archivo: la llave de una excepción por lectura. */
  readonly indice: number;
  /** Lo que se leyó, para el mensaje. */
  readonly texto: string;
  /** El `where` (o el texto del SQL) si la lectura trae uno; null si no. */
  readonly donde: string | null;
}

const METODOS_DE_LECTURA = "findMany|findFirst|findFirstOrThrow|findUnique|findUniqueOrThrow|aggregate|groupBy|count";
const TABLA = /(?<![\w"'`])dividendoDecretado\b/g;
const RELACION = /\b(?:dividendosDecretados|decretosRegistrados)\s*:/g;
const SQL = /\$queryRaw(?:Unsafe)?\s*[`(]/g;
const CIERRE: Readonly<Record<string, string>> = { "(": ")", "{": "}", "[": "]" };

/** El texto entre el delimitador de apertura de `desde` y su cierre (con anidados y cadenas simples); null si no cierra. */
function balanceado(texto: string, desde: number): string | null {
  const abre = texto[desde];
  const cierra = abre === undefined ? undefined : CIERRE[abre];
  if (abre === undefined || cierra === undefined) return null;
  let nivel = 0;
  let comilla: string | null = null;
  for (let i = desde; i < texto.length; i++) {
    const c = texto[i]!;
    if (comilla !== null) {
      if (c === "\\") i++;
      else if (c === comilla) comilla = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") comilla = c;
    else if (c === abre) nivel++;
    else if (c === cierra && --nivel === 0) return texto.slice(desde + 1, i);
  }
  return null;
}

/** El valor de la clave `where` del objeto: lo que está entre sus llaves, o el texto hasta la coma si no es un objeto en línea; null si no hay `where`. */
function dondeDe(argumentos: string): string | null {
  const m = /\bwhere\s*:\s*/.exec(argumentos);
  if (m === null) return null;
  const inicio = m.index + m[0].length;
  if (argumentos[inicio] === "{") return balanceado(argumentos, inicio) ?? "";
  return argumentos.slice(inicio).split(/[,}]/)[0] ?? "";
}

/** Las lecturas de dividendo_decretado de un archivo, en el orden en que aparecen. */
export function lecturasDe(texto: string): Lectura[] {
  const halladas: { posicion: number; tipo: TipoLectura; texto: string; donde: string | null }[] = [];

  for (const m of texto.matchAll(TABLA)) {
    const despues = texto.slice(m.index + m[0].length);
    const metodo = new RegExp(`^\\s*\\??\\.\\s*(${METODOS_DE_LECTURA})\\b\\s*\\(`).exec(despues);
    if (metodo !== null) {
      const abre = m.index + m[0].length + metodo[0].length - 1;
      halladas.push({ posicion: m.index, tipo: "METODO", texto: `dividendoDecretado.${metodo[1]}`, donde: dondeDe(balanceado(texto, abre) ?? "") });
    } else if (!/^\s*\??\.\s*(create|createMany|update|updateMany|upsert|delete|deleteMany)\b/.test(despues)) {
      halladas.push({ posicion: m.index, tipo: "SIN_METODO", texto: "dividendoDecretado sin método (desestructurado o guardado)", donde: null });
    }
  }

  for (const m of texto.matchAll(RELACION)) {
    const inicio = m.index + m[0].length;
    const valor = /^\s*\{/.exec(texto.slice(inicio));
    const objeto = valor === null ? null : balanceado(texto, inicio + valor[0].length - 1);
    halladas.push({ posicion: m.index, tipo: "RELACION", texto: m[0].replace(/\s*:$/, ""), donde: objeto === null ? null : dondeDe(objeto) });
  }

  for (const m of texto.matchAll(SQL)) {
    const cuerpo = balanceado(texto, m.index + m[0].length - 1) ?? texto.slice(m.index + m[0].length).split("`")[0] ?? "";
    if (/dividendo_decretado/.test(cuerpo)) halladas.push({ posicion: m.index, tipo: "SQL", texto: "$queryRaw sobre dividendo_decretado", donde: cuerpo });
  }

  return halladas.sort((a, b) => a.posicion - b.posicion).map(({ posicion: _p, ...l }, i) => ({ ...l, indice: i + 1 }));
}

const FILTRO_DE_MONEDA = /DECRETOS_EN_(?:PESOS|USD)/;
const MONEDA_EN_SQL = /"?moneda"?\s*(?:=|IN)\s*\(?\s*'(?:COP|USD)'/i;

/** ¿Esa lectura dice qué moneda lee? El filtro vive DENTRO de su where (no en el archivo): el SQL, con `moneda = 'COP'|'USD'`. */
export function declaraMoneda(l: Lectura): boolean {
  if (l.donde === null) return false;
  return l.tipo === "SQL" ? MONEDA_EN_SQL.test(l.donde) : FILTRO_DE_MONEDA.test(l.donde);
}
