/**
 * Analizador del candado de cabeceras (§2.2). Detrás del proxy, `Host`, `X-Forwarded-*` y la dirección del pedido los
 * decide quien manda el pedido o dan la dirección interna: el origen se compara solo con VIGIA_ORIGEN. Las Server
 * Actions de Next confían en `X-Forwarded-Host` y dejan pasar sin `Origin`. Lee el árbol de TypeScript, no el texto.
 *
 * Protege contra un descuido, no contra quien quiera esquivarlo. No ve: un nombre armado por pedazos; la dirección
 * leída a través de otra variable (`const r = request; r.url`) en un archivo donde `r` no se declara como pedido; ni
 * las cabeceras recorridas enteras (`for … of request.headers`).
 */
import ts from "typescript";
import { importadoresDe } from "./camino-unico";

/** `ruta` es relativa a la raíz del producto, con `/`. */
export type Archivo = { ruta: string; contenido: string };
export type Problema = { ruta: string; linea: number; motivo: string };

const RAIZ_ANALIZADA = "src/";
const SERVER_ACTION = 'declara una Server Action ("use server"): la entrada va por Route Handlers';
const CABECERA = "lee una cabecera del proxy: ni Host ni X-Forwarded-* se usan, el origen sale de VIGIA_ORIGEN";
const DIRECCION = "usa la dirección del pedido (url o nextUrl): redirija con una ruta relativa";

const CABECERA_PROHIBIDA = /^(?:host|forwarded|x-forwarded-.*)$/i;
const NOMBRES_DE_PEDIDO = ["request", "req"];
const TIPOS_DE_PEDIDO = ["Request", "NextRequest"];
const METODOS_DE_RUTA = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];
const CONTENEDORES_DE_CABECERAS = ["headers", "cabeceras"];
/** X devuelve el navegador con el código en la consulta: es lo único que se toma de la dirección, y solo aquí. */
const LECTOR_DE_LA_CONSULTA = "src/conexion-x/consulta-del-pedido";
const ARCHIVO_DEL_LECTOR = `${LECTOR_DE_LA_CONSULTA}.ts`;
const UNICO_QUE_LO_IMPORTA = "src/conexion-x/servidor.ts";
const LECTURA = "return new URL(request.url).searchParams;";

export function problemasDeCabeceras(archivos: readonly Archivo[]): Problema[] {
  return archivos.filter((a) => a.ruta.startsWith(RAIZ_ANALIZADA)).flatMap(problemasDeArchivo);
}

function problemasDeArchivo({ ruta, contenido }: Archivo): Problema[] {
  const arbol = ts.createSourceFile(ruta, contenido, ts.ScriptTarget.Latest, true);
  const nodos = todosLosNodos(arbol);
  const pedidos = new Set([...NOMBRES_DE_PEDIDO, ...nodos.flatMap(parametrosDePedido)]);
  return nodos.flatMap((nodo) => {
    const motivo = motivoDe(nodo, pedidos);
    if (!motivo || (ruta === ARCHIVO_DEL_LECTOR && soloLaConsulta(nodo))) return [];
    return [{ ruta, linea: arbol.getLineAndCharacterOfPosition(nodo.getStart(arbol)).line + 1, motivo }];
  });
}

/** Su única sentencia: una función exportada que recibe `request` y devuelve la consulta. */
function soloExportaLaLectura(contenido: string): boolean {
  const arbol = ts.createSourceFile(ARCHIVO_DEL_LECTOR, contenido, ts.ScriptTarget.Latest, true);
  const [funcion, ...demas] = arbol.statements;
  if (demas.length > 0 || !funcion || !ts.isFunctionDeclaration(funcion) || funcion.asteriskToken) return false;
  const marcas = ts.getModifiers(funcion) ?? [];
  if (marcas.length !== 1 || marcas[0]?.kind !== ts.SyntaxKind.ExportKeyword) return false;
  const [pedido, ...otros] = funcion.parameters;
  if (otros.length > 0 || !pedido || pedido.initializer || pedido.name.getText(arbol) !== "request") return false;
  const [lectura, ...resto] = funcion.body?.statements ?? [];
  return resto.length === 0 && lectura?.getText(arbol) === LECTURA;
}

/** El archivo de la excepción existe, no tiene nada más y solo lo importa el servidor, sin reexportarlo. */
export function problemasDelLectorDeConsulta(archivos: readonly Archivo[]): Problema[] {
  const lector = archivos.find((a) => a.ruta === ARCHIVO_DEL_LECTOR);
  const deForma = (motivo: string) => [{ ruta: ARCHIVO_DEL_LECTOR, linea: 1, motivo }];
  const forma = !lector
    ? deForma("falta el archivo que lee la consulta del retorno")
    : soloExportaLaLectura(lector.contenido) ? [] : deForma(`solo puede exportar la función que hace: ${LECTURA}`);
  const ajenos = importadoresDe(archivos, LECTOR_DE_LA_CONSULTA)
    .filter((i) => i.ruta !== UNICO_QUE_LO_IMPORTA || i.reexporta)
    .map(({ ruta, linea }) => ({ ruta, linea, motivo: `la consulta del pedido solo la importa ${UNICO_QUE_LO_IMPORTA}` }));
  return [...forma, ...ajenos];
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

function motivoDe(nodo: ts.Node, pedidos: ReadonlySet<string>): string | null {
  if (esUseServer(nodo)) return SERVER_ACTION;
  if (nombraCabecera(nodo) || leeHost(nodo)) return CABECERA;
  if (leeDireccion(nodo, pedidos)) return DIRECCION;
  return null;
}

function esUseServer(nodo: ts.Node): boolean {
  return ts.isExpressionStatement(nodo) && ts.isStringLiteral(nodo.expression) && nodo.expression.text === "use server";
}

/** El nombre de una cabecera prohibida escrito como cadena o como comienzo de una plantilla. */
function nombraCabecera(nodo: ts.Node): boolean {
  if (ts.isStringLiteralLike(nodo)) return CABECERA_PROHIBIDA.test(nodo.text);
  return ts.isTemplateExpression(nodo) && CABECERA_PROHIBIDA.test(nodo.head.text);
}

function sinEnvoltorios(nodo: ts.Expression): ts.Expression {
  if (
    ts.isParenthesizedExpression(nodo) ||
    ts.isNonNullExpression(nodo) ||
    ts.isAsExpression(nodo) ||
    ts.isSatisfiesExpression(nodo) ||
    ts.isAwaitExpression(nodo)
  ) {
    return sinEnvoltorios(nodo.expression);
  }
  return nodo;
}

/** `headers`, `x.headers` o `headers()`. */
function sonCabeceras(expresion: ts.Expression): boolean {
  const nodo = sinEnvoltorios(expresion);
  if (ts.isCallExpression(nodo)) return sonCabeceras(nodo.expression);
  const nombre = ts.isPropertyAccessExpression(nodo) ? nodo.name : nodo;
  return ts.isIdentifier(nombre) && CONTENEDORES_DE_CABECERAS.includes(nombre.text);
}

/** El nombre de la propiedad que un elemento de desestructuración saca. */
function propiedadSacada(nodo: ts.Node): string | null {
  if (!ts.isBindingElement(nodo) || !ts.isObjectBindingPattern(nodo.parent)) return null;
  const nombre = nodo.propertyName ?? nodo.name;
  return ts.isIdentifier(nombre) || ts.isStringLiteral(nombre) ? nombre.text : null;
}

function leeHost(nodo: ts.Node): boolean {
  if (ts.isPropertyAccessExpression(nodo)) return nodo.name.text === "host" && sonCabeceras(nodo.expression);
  if (propiedadSacada(nodo) !== "host") return false;
  const declaracion = nodo.parent.parent;
  return (
    ts.isVariableDeclaration(declaracion) &&
    declaracion.initializer !== undefined &&
    sonCabeceras(declaracion.initializer)
  );
}

function esTipoDePedido(parametro: ts.ParameterDeclaration): boolean {
  const tipo = parametro.type;
  return (
    tipo !== undefined &&
    ts.isTypeReferenceNode(tipo) &&
    ts.isIdentifier(tipo.typeName) &&
    TIPOS_DE_PEDIDO.includes(tipo.typeName.text)
  );
}

/** El primer parámetro de `GET`, `POST`…, declarado como función o como constante. */
function esPrimerParametroDeRuta(parametro: ts.ParameterDeclaration): boolean {
  const funcion = parametro.parent;
  if (funcion.parameters[0] !== parametro) return false;
  const nombrada = ts.isFunctionDeclaration(funcion) ? funcion : funcion.parent;
  if (!ts.isFunctionDeclaration(nombrada) && !ts.isVariableDeclaration(nombrada)) return false;
  return nombrada.name !== undefined && METODOS_DE_RUTA.includes(nombrada.name.getText());
}

function recibeElPedido(parametro: ts.ParameterDeclaration): boolean {
  return esTipoDePedido(parametro) || esPrimerParametroDeRuta(parametro);
}

function parametrosDePedido(nodo: ts.Node): string[] {
  return ts.isParameter(nodo) && ts.isIdentifier(nodo.name) && recibeElPedido(nodo) ? [nodo.name.text] : [];
}

function esPedido(expresion: ts.Expression, pedidos: ReadonlySet<string>): boolean {
  const nodo = sinEnvoltorios(expresion);
  if (ts.isIdentifier(nodo)) return pedidos.has(nodo.text);
  if (ts.isPropertyAccessExpression(nodo)) return NOMBRES_DE_PEDIDO.includes(nodo.name.text);
  if (!ts.isCallExpression(nodo) || !ts.isPropertyAccessExpression(nodo.expression)) return false;
  return nodo.expression.name.text === "clone" && esPedido(nodo.expression.expression, pedidos);
}

/** Exactamente `new URL(<pedido>.url).searchParams`: el anfitrión y la ruta se descartan. */
function soloLaConsulta(nodo: ts.Node): boolean {
  if (!ts.isPropertyAccessExpression(nodo) || nodo.name.text !== "url") return false;
  const url = nodo.parent;
  if (!ts.isNewExpression(url) || url.arguments?.length !== 1 || url.arguments[0] !== nodo) return false;
  if (!ts.isIdentifier(url.expression) || url.expression.text !== "URL") return false;
  return ts.isPropertyAccessExpression(url.parent) && url.parent.name.text === "searchParams";
}

/** `x.nombre` o `x["nombre"]`. */
function acceso(nodo: ts.Node): { de: ts.Expression; nombre: string } | null {
  if (ts.isPropertyAccessExpression(nodo)) return { de: nodo.expression, nombre: nodo.name.text };
  if (!ts.isElementAccessExpression(nodo) || !ts.isStringLiteralLike(nodo.argumentExpression)) return null;
  return { de: nodo.expression, nombre: nodo.argumentExpression.text };
}

function leeDireccion(nodo: ts.Node, pedidos: ReadonlySet<string>): boolean {
  const leido = acceso(nodo);
  if (leido) return leido.nombre === "nextUrl" || (leido.nombre === "url" && esPedido(leido.de, pedidos));
  const sacada = propiedadSacada(nodo);
  if (sacada === "nextUrl") return true;
  if (sacada !== "url") return false;
  const origen = nodo.parent.parent;
  if (ts.isParameter(origen)) return recibeElPedido(origen);
  return ts.isVariableDeclaration(origen) && origen.initializer !== undefined && esPedido(origen.initializer, pedidos);
}
