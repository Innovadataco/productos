// Base falsa para las pruebas de la ruta de simular (D-038 R5): un `db` cuya transacción interactiva corre la función con un `tx` falso
// (los comandos crudos solo se anotan) y NO hace nada más. Todo lo que no es `soy` es NO enumerable: así las pruebas viejas que comparan
// el cliente con `{ soy: "la base" }` siguen igual de estrictas, y el cliente de la foto (un Proxy del tx) también se ve así.
// `db.sentencias` anota, en orden, cada comando crudo y cada marca que le ponga la prueba; `db.transacciones` cuenta las transacciones abiertas.
// No es una prueba (no termina en .test.ts). Datos inventados.
export interface DbFalsa {
  readonly soy: string;
  readonly sentencias: string[];
  readonly transacciones: unknown[];
  readonly $transaction: (fn: (t: unknown) => Promise<unknown>, opciones?: unknown) => Promise<unknown>;
}

const oculto = (objeto: object, nombre: string, valor: unknown): void => {
  Object.defineProperty(objeto, nombre, { value: valor, enumerable: false, writable: true, configurable: true });
};

export function dbFalsa(): DbFalsa {
  const sentencias: string[] = [];
  const transacciones: unknown[] = [];
  const tx = { soy: "la base" };
  oculto(tx, "$executeRaw", (partes: TemplateStringsArray) => {
    sentencias.push(partes.join("?").trim());
    return Promise.resolve(0);
  });
  oculto(tx, "$executeRawUnsafe", (sql: string) => {
    sentencias.push(sql.trim());
    return Promise.resolve(0);
  });
  oculto(tx, "$queryRaw", (partes: TemplateStringsArray) => {
    sentencias.push(partes.join("?").trim());
    return Promise.resolve([{ "?column?": 1 }]);
  });
  const db = { soy: "la base" };
  oculto(db, "sentencias", sentencias);
  oculto(db, "transacciones", transacciones);
  oculto(db, "tx", tx);
  oculto(db, "$transaction", async (fn: (t: unknown) => Promise<unknown>, opciones: unknown) => {
    transacciones.push(opciones);
    return fn(tx);
  });
  return db as DbFalsa;
}
