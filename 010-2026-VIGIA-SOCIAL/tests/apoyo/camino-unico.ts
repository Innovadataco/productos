/**
 * Analizador del candado de «camino único»: en src/, a los datos de un cliente solo se llega por la sesión. Lee el
 * árbol de TypeScript y no el texto, así que un comentario que nombre `conCliente` no cuenta. Es puro: recibe los
 * archivos y devuelve los problemas.
 *
 * Protege contra un descuido, no contra quien quiera esquivarlo. No ve: una cadena armada por pedazos, `require`
 * guardado en otra variable (`createRequire`, `module.require`), `eval`, SQL leído de un archivo, ni un archivo
 * autorizado que entregue la puerta o el cliente de Prisma envueltos en otra función o constante.
 */
import { posix } from "node:path";
import ts from "typescript";

/** `ruta` es relativa a la raíz del producto, con `/`. */
export type Archivo = { ruta: string; contenido: string };
export type Problema = { ruta: string; linea: number; motivo: string };

/** Los únicos que importan el valor `conCliente`: abre los datos con el usuario y el cliente de la sesión. */
export const AUTORIZADOS_DE_CON_CLIENTE: readonly string[] = ["src/db/con-sesion.ts"];
/** Las únicas carpetas que importan `conClienteDeAgente`: el agente no es un usuario y no tiene sesión. */
export const CARPETAS_DE_CON_CLIENTE_DE_AGENTE: readonly string[] = ["src/agente/"];
/** Las rutas de lo que la pantalla pide sola, con el nombre que usan los avisos. */
const RUTAS_SIN_RENOVAR: Readonly<Record<string, string>> = {
  "src/app/api/ahora/route.ts": "la ruta de «Ahora»",
  "src/app/api/x/estado/route.ts": "la ruta del estado de X",
};
/** Los únicos que importan la puerta que no renueva la sesión: esas dos. */
export const AUTORIZADOS_DE_SIN_RENOVAR: readonly string[] = Object.keys(RUTAS_SIN_RENOVAR);
/** Los únicos que importan `mirarSesion`: quien abre los datos. */
export const AUTORIZADOS_DE_MIRAR_SESION: readonly string[] = ["src/db/con-sesion.ts"];
/** Los únicos que nombran la función que mira sin renovar. */
export const AUTORIZADOS_DE_NOMBRAR_SESION_MIRAR: readonly string[] = ["src/db/sesion.ts"];
/** Lo que esas rutas pueden exportar: su GET y la configuración de ruta de Next. */
const EXPORTA_UNA_RUTA_SIN_RENOVAR: readonly string[] = [
  "GET",
  "dynamic",
  "dynamicParams",
  "revalidate",
  "fetchCache",
  "runtime",
  "preferredRegion",
  "maxDuration",
];
/** Sin ser rutas, tampoco renuevan: la ruta del estado pasa por ellos. */
const COMUNES_SIN_RENOVAR: Readonly<Record<string, string>> = {
  "src/conexion-x/servidor-comun.ts": "lo común de las rutas de X",
};
/** Lo que renueva la sesión, por módulo; nulo, el módulo entero. Las rutas que se piden solas no pueden usarlo. */
const RENUEVAN_LA_SESION: Readonly<Record<string, readonly string[] | null>> = {
  "src/db/sesion": ["validarSesion", "sigueEnLaSesion"],
  "src/db/con-sesion": ["conSesion"],
  "src/acceso/sesion": null,
  "src/conexion-x/servidor": null,
};
/** Los únicos que escriben `set_config`, `app.cliente_id`, `app.sesion` o `SET app.…`: la envoltura. */
export const AUTORIZADOS_A_FIJAR_VARIABLES: readonly string[] = ["src/db/con-cliente.ts"];
/** Lo de esta carpeta solo lo importa ella misma: así la web no usa una envoltura del agente. */
export const CARPETA_DEL_AGENTE = "src/agente/";
/** Los únicos que importan la puerta a las funciones de ingreso. */
export const AUTORIZADOS_DE_INGRESO: readonly string[] = [
  "src/acceso/registro.ts",
  "src/acceso/entrada.ts",
  "src/acceso/fallos.ts",
];

/** Los únicos que importan el cliente de Prisma del proceso: con `baseDe` se llega a cualquier rol. */
export const AUTORIZADOS_DE_PRISMA: readonly string[] = [
  "src/db/arranque.ts",
  "src/db/clientes-de-sesion.ts",
  "src/db/con-cliente.ts",
  "src/db/ingreso.ts",
  "src/db/sesion.ts",
];
/** Nadie: desde el 1b la función que abre sesiones es interna de la base. */
export const AUTORIZADOS_DE_NOMBRAR_SESION_ABRIR: readonly string[] = [];
/** Los únicos que nombran las funciones de ingreso. */
export const AUTORIZADOS_DE_NOMBRAR_FUNCIONES_DE_INGRESO: readonly string[] = ["src/db/ingreso.ts"];
/** La purga la llaman la web y su comando; a este no se le abren las demás funciones de ingreso. */
export const AUTORIZADOS_DE_NOMBRAR_LA_PURGA: readonly string[] = ["src/db/ingreso.ts", "src/comandos/cuenta/purgar.ts"];
/**
 * Los únicos que nombran el rol de ingreso: quien lo usa, quien define los roles y quien lo comprueba al arrancar la web
 * (db/arranque: abre la conexión y mira su rol, sin llamar ninguna función de ingreso).
 */
export const AUTORIZADOS_DE_NOMBRAR_EL_INGRESO: readonly string[] = [
  "src/db/ingreso.ts",
  "src/db/comprobar-rol.ts",
  "src/db/arranque.ts",
];
const RAIZ_ANALIZADA = "src/";
const ENVOLTURA = "src/db/con-cliente";
const INGRESO = "src/db/ingreso";
const PRISMA = "src/db/prisma";
const CON_SESION = "src/db/con-sesion";
const SESION = "src/db/sesion";
/** De estos módulos, el nombre que solo importan algunos. */
const NOMBRES_RESERVADOS = [
  { modulo: CON_SESION, nombre: "conSesionSinRenovar", autorizados: AUTORIZADOS_DE_SIN_RENOVAR },
  { modulo: SESION, nombre: "mirarSesion", autorizados: AUTORIZADOS_DE_MIRAR_SESION },
];
const EXTENSION = /\.(?:ts|tsx|js|jsx|mjs|cjs|mts|cts)$/;
const VARIABLES_DE_LA_BASE = [/set_config/i, /app\.cliente_id/i, /app\.sesion/i, /\bSET\s+(?:(?:LOCAL|SESSION)\s+)?"?app"?\s*\./i];

/** Lo que no se reexporta ni se vuelve a sacar: las puertas a los datos, mirar la sesión y el cliente de Prisma. */
const NO_SE_VUELVE_A_SACAR: readonly string[] = [
  "conCliente",
  "conClienteDeAgente",
  "conSesionSinRenovar",
  "mirarSesion",
  "baseDe",
  "consultaDe",
];

/** Textos que en la base abren una sesión o llevan a abrirla, y los únicos archivos que pueden escribirlos. */
const TEXTOS_RESERVADOS = [
  {
    patron: /vs010_sesion_mirar/i,
    autorizados: AUTORIZADOS_DE_NOMBRAR_SESION_MIRAR,
    motivo: "nombra vs010_sesion_mirar fuera de db/sesion",
  },
  {
    patron: /vs010_sesion_abrir/i,
    autorizados: AUTORIZADOS_DE_NOMBRAR_SESION_ABRIR,
    motivo: "nombra vs010_sesion_abrir fuera de quien abre la sesión",
  },
  {
    patron: /vs010_(?:enlace_mirar|registro_completar|llave_leer|entrada_completar|intento_anotar)/i,
    autorizados: AUTORIZADOS_DE_NOMBRAR_FUNCIONES_DE_INGRESO,
    motivo: "nombra una función de ingreso fuera de db/ingreso",
  },
  {
    patron: /vs010_cuenta_purgar/i,
    autorizados: AUTORIZADOS_DE_NOMBRAR_LA_PURGA,
    motivo: "nombra vs010_cuenta_purgar fuera de quien purga",
  },
  {
    patron: /vs010_ingreso/i,
    autorizados: AUTORIZADOS_DE_NOMBRAR_EL_INGRESO,
    motivo: "nombra el rol vs010_ingreso sin estar autorizado",
  },
];

/** Una forma de traer un módulo. `nombres` nulo: se trae entero. `modulo` nulo: no es una cadena fija. */
type Acceso = { nodo: ts.Node; modulo: string | null; nombres: readonly string[] | null; reexporta: boolean };

/** Quién trae un módulo, de cualquier forma: estática, dinámica, con alias, relativa o reexportando. */
export function importadoresDe(archivos: readonly Archivo[], modulo: string) {
  return archivos.flatMap(({ ruta, contenido }) => {
    const arbol = ts.createSourceFile(ruta, contenido, ts.ScriptTarget.Latest, true);
    return todosLosNodos(arbol)
      .flatMap(accesosDe)
      .filter((a) => a.modulo !== null && destino(ruta, a.modulo) === modulo)
      .map((a) => ({
        ruta,
        linea: arbol.getLineAndCharacterOfPosition(a.nodo.getStart(arbol)).line + 1,
        reexporta: a.reexporta,
      }));
  });
}

export function problemasDeCaminoUnico(archivos: readonly Archivo[]): Problema[] {
  return archivos.filter((a) => a.ruta.startsWith(RAIZ_ANALIZADA)).flatMap(problemasDeArchivo);
}

function problemasDeArchivo({ ruta, contenido }: Archivo): Problema[] {
  const arbol = ts.createSourceFile(ruta, contenido, ts.ScriptTarget.Latest, true);
  const nodos = todosLosNodos(arbol);
  const accesos = nodos.flatMap(accesosDe);
  const hallazgos = [
    ...accesos.flatMap((acceso) => motivosDeAcceso(ruta, acceso).map((motivo) => ({ nodo: acceso.nodo, motivo }))),
    ...reexportacionesLocales(nodos),
    ...variablesFijadas(ruta, nodos),
    ...textosReservados(ruta, nodos),
    ...exportacionesSinRenovar(ruta, arbol),
  ];
  return hallazgos.map(({ nodo, motivo }) => ({
    ruta,
    linea: arbol.getLineAndCharacterOfPosition(nodo.getStart(arbol)).line + 1,
    motivo,
  }));
}

/** Una sola lista para todo el árbol: juntar una por nivel copiaba cada nodo tantas veces como su profundidad. */
function todosLosNodos(raiz: ts.Node): ts.Node[] {
  const todos: ts.Node[] = [];
  const visitar = (nodo: ts.Node): void => {
    todos.push(nodo);
    nodo.forEachChild(visitar);
  };
  visitar(raiz);
  return todos;
}

function textoFijo(nodo: ts.Node | undefined): string | null {
  return nodo && ts.isStringLiteralLike(nodo) ? nodo.text : null;
}

/** Nombres de origen de los especificadores que traen un valor (los `type` no). */
function valoresDe(elementos: ts.NodeArray<ts.ImportSpecifier | ts.ExportSpecifier>): string[] {
  return elementos.filter((e) => !e.isTypeOnly).map((e) => (e.propertyName ?? e.name).text);
}

/** `default` trae el módulo como un todo: con llaves o sin ellas. */
function sinDefault(nombres: string[]): string[] | null {
  return nombres.includes("default") ? null : nombres;
}

function accesosDe(nodo: ts.Node): Acceso[] {
  if (ts.isImportDeclaration(nodo)) return accesosDeImport(nodo);
  if (ts.isExportDeclaration(nodo)) return accesosDeExport(nodo);
  if (ts.isImportEqualsDeclaration(nodo)) {
    const referencia = nodo.moduleReference;
    if (nodo.isTypeOnly || !ts.isExternalModuleReference(referencia)) return [];
    return [{ nodo, modulo: textoFijo(referencia.expression), nombres: null, reexporta: false }];
  }
  if (ts.isCallExpression(nodo) && esCargaDinamica(nodo.expression)) {
    return [{ nodo, modulo: textoFijo(nodo.arguments[0]), nombres: null, reexporta: false }];
  }
  return [];
}

function esCargaDinamica(llamado: ts.Expression): boolean {
  return llamado.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(llamado) && llamado.text === "require");
}

function accesosDeImport(nodo: ts.ImportDeclaration): Acceso[] {
  const clausula = nodo.importClause;
  if (clausula?.isTypeOnly) return [];
  const base = { nodo, modulo: textoFijo(nodo.moduleSpecifier), reexporta: false };
  // `import "x"` no trae valores, pero ejecuta el módulo.
  if (!clausula) return [{ ...base, nombres: [] }];
  const ligaduras = clausula.namedBindings;
  if (clausula.name || (ligaduras && ts.isNamespaceImport(ligaduras))) return [{ ...base, nombres: null }];
  const valores = ligaduras ? valoresDe(ligaduras.elements) : [];
  return valores.length > 0 ? [{ ...base, nombres: sinDefault(valores) }] : [];
}

function accesosDeExport(nodo: ts.ExportDeclaration): Acceso[] {
  if (nodo.isTypeOnly || !nodo.moduleSpecifier) return [];
  const base = { nodo, modulo: textoFijo(nodo.moduleSpecifier), reexporta: true };
  const clausula = nodo.exportClause;
  if (!clausula || ts.isNamespaceExport(clausula)) return [{ ...base, nombres: null }];
  const valores = valoresDe(clausula.elements);
  return valores.length > 0 ? [{ ...base, nombres: sinDefault(valores) }] : [];
}

/** La ruta del producto a la que apunta un especificador, sin extensión; nulo si es un paquete. */
function destino(ruta: string, modulo: string): string | null {
  let camino: string;
  if (modulo.startsWith("@/")) camino = posix.join(RAIZ_ANALIZADA, modulo.slice("@/".length));
  else if (modulo.startsWith(".")) camino = posix.join(posix.dirname(ruta), modulo);
  else return null;
  return camino.replace(EXTENSION, "");
}

function motivosDeAcceso(ruta: string, { modulo, nombres, reexporta }: Acceso): string[] {
  if (modulo === null) return ["el módulo que se carga no es una cadena fija: no se puede comprobar"];
  const apunta = destino(ruta, modulo);
  if (apunta !== null && entraAlAgente(ruta, apunta)) return [`importa de ${CARPETA_DEL_AGENTE} desde fuera`];
  if (apunta === INGRESO) {
    if (!AUTORIZADOS_DE_INGRESO.includes(ruta)) return ["importa db/ingreso sin estar autorizado"];
    return reexporta ? ["reexporta db/ingreso"] : [];
  }
  if (apunta === PRISMA) return motivosDePrisma(ruta, nombres, reexporta);
  // Quien la reexportara desde otra ruta publicaría la sesión sin renovar con otro método o en otra dirección.
  const importada = AUTORIZADOS_DE_SIN_RENOVAR.find((r) => r.replace(EXTENSION, "") === apunta);
  if (importada) return [`importa ${RUTAS_SIN_RENOVAR[importada]}`];
  const propia = RUTAS_SIN_RENOVAR[ruta];
  const sinRenovar = propia ?? COMUNES_SIN_RENOVAR[ruta];
  if (sinRenovar && apunta !== null && renuevaLaSesion(apunta, nombres)) {
    return [`${sinRenovar} no puede importar lo que renueva la sesión`];
  }
  if (apunta === CON_SESION || apunta === SESION) return motivosDeReservados(ruta, apunta, nombres, reexporta);
  if (apunta !== ENVOLTURA) return [];
  // Entero, nadie: ningún archivo está autorizado para las dos puertas a la vez.
  if (nombres === null) return ["trae el módulo completo de con-cliente: importe por nombre"];
  return nombres.flatMap((nombre) => motivosDeNombre(ruta, nombre, reexporta));
}

function renuevaLaSesion(apunta: string, nombres: readonly string[] | null): boolean {
  const reservados = RENUEVAN_LA_SESION[apunta];
  if (reservados === undefined) return false;
  return reservados === null || nombres === null || nombres.some((nombre) => reservados.includes(nombre));
}

function motivosDePrisma(ruta: string, nombres: readonly string[] | null, reexporta: boolean): string[] {
  if (!AUTORIZADOS_DE_PRISMA.includes(ruta)) return [`db/prisma solo lo importa ${AUTORIZADOS_DE_PRISMA.join(", ")}`];
  if (nombres === null) return ["trae el módulo completo de db/prisma: importe por nombre"];
  return reexporta ? nombres.map((nombre) => `reexporta ${nombre}`) : [];
}

function motivosDeReservados(ruta: string, apunta: string, nombres: readonly string[] | null, reexporta: boolean): string[] {
  // Entero, el módulo trae también el nombre reservado.
  if (nombres === null) return [`trae el módulo completo de ${apunta.slice(RAIZ_ANALIZADA.length)}: importe por nombre`];
  return NOMBRES_RESERVADOS.filter((r) => r.modulo === apunta && nombres.includes(r.nombre)).flatMap((r) => {
    if (reexporta) return [`reexporta ${r.nombre}`];
    return r.autorizados.includes(ruta) ? [] : [`${r.nombre} solo lo importa ${r.autorizados.join(", ")}`];
  });
}

/** Los nombres de valor que un archivo exporta con esta sentencia; `*` si no se pueden saber. */
function exportadosPor(sentencia: ts.Statement): string[] {
  if (ts.isExportAssignment(sentencia)) return ["default"];
  if (ts.isExportDeclaration(sentencia)) {
    const clausula = sentencia.exportClause;
    if (sentencia.isTypeOnly) return [];
    if (!clausula) return ["*"];
    if (ts.isNamespaceExport(clausula)) return [clausula.name.text];
    return clausula.elements.filter((e) => !e.isTypeOnly).map((e) => e.name.text);
  }
  const marcas = ts.canHaveModifiers(sentencia) ? (ts.getModifiers(sentencia) ?? []) : [];
  const tiene = (marca: ts.SyntaxKind) => marcas.some((m) => m.kind === marca);
  if (!tiene(ts.SyntaxKind.ExportKeyword)) return [];
  if (ts.isInterfaceDeclaration(sentencia) || ts.isTypeAliasDeclaration(sentencia)) return [];
  if (tiene(ts.SyntaxKind.DefaultKeyword)) return ["default"];
  if (ts.isVariableStatement(sentencia)) {
    return sentencia.declarationList.declarations.map((d) => (ts.isIdentifier(d.name) ? d.name.text : "*"));
  }
  if (ts.isFunctionDeclaration(sentencia) || ts.isClassDeclaration(sentencia)) return [sentencia.name?.text ?? "*"];
  return ["*"];
}

/** Con otro método, la sesión sin renovar serviría para algo que dispara la persona. */
function exportacionesSinRenovar(ruta: string, arbol: ts.SourceFile): { nodo: ts.Node; motivo: string }[] {
  const propia = RUTAS_SIN_RENOVAR[ruta];
  if (!propia) return [];
  return arbol.statements
    .filter((s) => exportadosPor(s).some((nombre) => !EXPORTA_UNA_RUTA_SIN_RENOVAR.includes(nombre)))
    .map((nodo) => ({ nodo, motivo: `${propia} solo puede exportar GET y la configuración de Next` }));
}

/** `apunta` puede ser la carpeta misma (`@/agente`). */
function entraAlAgente(ruta: string, apunta: string): boolean {
  return `${apunta}/`.startsWith(CARPETA_DEL_AGENTE) && !ruta.startsWith(CARPETA_DEL_AGENTE);
}

function motivosDeNombre(ruta: string, nombre: string, reexporta: boolean): string[] {
  if (nombre !== "conCliente" && nombre !== "conClienteDeAgente") return [];
  // Reexportar abre otra puerta que este candado no seguiría: ni los autorizados.
  if (reexporta) return [`reexporta ${nombre}`];
  if (nombre === "conCliente") {
    return AUTORIZADOS_DE_CON_CLIENTE.includes(ruta)
      ? []
      : [`conCliente solo lo importa ${AUTORIZADOS_DE_CON_CLIENTE.join(", ")}`];
  }
  return CARPETAS_DE_CON_CLIENTE_DE_AGENTE.some((carpeta) => ruta.startsWith(carpeta))
    ? []
    : [`conClienteDeAgente solo lo importa ${CARPETAS_DE_CON_CLIENTE_DE_AGENTE.join(", ")}`];
}

/** `export { x }` y `export default x` de una puerta importada. */
function reexportacionesLocales(nodos: readonly ts.Node[]): { nodo: ts.Node; motivo: string }[] {
  const puertas = new Set(
    nodos
      .filter(ts.isImportSpecifier)
      .filter((e) => NO_SE_VUELVE_A_SACAR.includes((e.propertyName ?? e.name).text))
      .filter((e) => !e.isTypeOnly && !e.parent.parent.isTypeOnly)
      .map((e) => e.name.text),
  );
  return nodos.flatMap((nodo) => {
    let exportados: ts.ModuleExportName[] = [];
    if (ts.isExportAssignment(nodo) && ts.isIdentifier(nodo.expression)) exportados = [nodo.expression];
    if (ts.isExportDeclaration(nodo) && !nodo.isTypeOnly && !nodo.moduleSpecifier) {
      const clausula = nodo.exportClause;
      if (clausula && ts.isNamedExports(clausula)) {
        exportados = clausula.elements.filter((e) => !e.isTypeOnly).map((e) => e.propertyName ?? e.name);
      }
    }
    return exportados.filter((e) => puertas.has(e.text)).map((e) => ({ nodo, motivo: `reexporta ${e.text}` }));
  });
}

/** El texto de una cadena o plantilla (también etiquetada), ya sin escapes. */
function textoDeCadena(nodo: ts.Node): string | null {
  if (ts.isStringLiteralLike(nodo)) return nodo.text;
  if (!ts.isTemplateExpression(nodo)) return null;
  return [nodo.head.text, ...nodo.templateSpans.map((tramo) => tramo.literal.text)].join("?");
}

function variablesFijadas(ruta: string, nodos: readonly ts.Node[]): { nodo: ts.Node; motivo: string }[] {
  if (AUTORIZADOS_A_FIJAR_VARIABLES.includes(ruta)) return [];
  return nodos
    .filter((nodo) => {
      const texto = textoDeCadena(nodo);
      return texto !== null && VARIABLES_DE_LA_BASE.some((patron) => patron.test(texto));
    })
    .map((nodo) => ({ nodo, motivo: "nombra las variables de la base fuera de la envoltura" }));
}

function textosReservados(ruta: string, nodos: readonly ts.Node[]): { nodo: ts.Node; motivo: string }[] {
  return nodos.flatMap((nodo) => {
    const texto = textoDeCadena(nodo);
    if (texto === null) return [];
    return TEXTOS_RESERVADOS.filter((r) => !r.autorizados.includes(ruta) && r.patron.test(texto)).map(({ motivo }) => ({
      nodo,
      motivo,
    }));
  });
}
