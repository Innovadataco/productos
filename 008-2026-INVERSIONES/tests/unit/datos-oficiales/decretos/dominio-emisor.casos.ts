// La batería ÚNICA de INV-SPEC-17 / D-042 (la referencia oficial de un decreto acepta la página del emisor de la especie): los casos que
// comparten la función pura (dominio-emisor.test.ts), su control de mutación (dominio-emisor.mutacion.test.ts), el camino de escritura
// (guardar, registrar, importar) y el pintado (fuentes.ts, hoja). No es una prueba (no termina en .test.ts).
// Solo dominios FICTICIOS (`.test` está reservado por la IANA) y, para IP, los rangos de documentación (192.0.2.0/24 y 2001:db8::/32).

/** El dominio guardado de la especie A, y el de otra especie B (el de B NUNCA vale para A, ni al revés). */
export const DOMINIO = "emisor-ficticio.test";
export const DOMINIO_B = "otro-emisor-ficticio.test";

export type Respaldo = "SFC" | "BVC" | "EMISOR" | null;

export interface CasoReferencia {
  /** La referencia tal cual la escribiría el dueño. */
  readonly referencia: string;
  /** Qué dice `referenciaAceptada(referencia, DOMINIO)`. */
  readonly con: Respaldo;
  /** ¿Es una referencia bien formada (https canónico, sin usuario ni puerto, host que no es IP…)? `hostDeReferencia` da el host solo si sí. */
  readonly buenaForma: boolean;
  /** Qué es, en una frase (el nombre del caso). */
  readonly caso: string;
}

const RUTA_LARGA_500 = "a".repeat(500 - "https://emisor-ficticio.test/".length);

/** Lo que SE ACEPTA con el dominio de la especie. */
export const ACEPTADAS: readonly CasoReferencia[] = [
  { referencia: "https://emisor-ficticio.test/x", con: "EMISOR", buenaForma: true, caso: "el dominio del emisor, tal cual" },
  { referencia: "https://ir.emisor-ficticio.test/x", con: "EMISOR", buenaForma: true, caso: "un subdominio del emisor" },
  { referencia: "https://a.b.emisor-ficticio.test/x", con: "EMISOR", buenaForma: true, caso: "un subdominio de dos niveles" },
  { referencia: "https://emisor-ficticio.test/ir/aviso-1.pdf?a=1&b=2%20c#parte:2+3", con: "EMISOR", buenaForma: true, caso: "con ruta, consulta y ancla de caracteres seguros" },
  { referencia: `https://emisor-ficticio.test/${RUTA_LARGA_500}`, con: "EMISOR", buenaForma: true, caso: "de 500 caracteres justos" },
  { referencia: "https://www.superfinanciera.gov.co/ficticio/aviso", con: "SFC", buenaForma: true, caso: "la página de la SFC" },
  { referencia: "https://www.bvc.com.co/ficticio/aviso", con: "BVC", buenaForma: true, caso: "la página de la BVC" },
  { referencia: "sfc:FICT-2027.9_a", con: "SFC", buenaForma: false, caso: "el radicado de la SFC (no es una página: no tiene host)" },
];

/** Lo que SE RECHAZA aunque la especie tenga su dominio guardado (`con: null`). `buenaForma` dice si el rechazo es de forma o solo de dominio. */
export const RECHAZADAS: readonly CasoReferencia[] = [
  // Bien formadas, pero de otro dominio.
  { referencia: "https://otro-emisor-ficticio.test/x", con: null, buenaForma: true, caso: "otro dominio que termina igual, sin el límite de punto" },
  { referencia: "https://emisor-ficticio.test.otro.test/x", con: null, buenaForma: true, caso: "el dominio del emisor como prefijo de otro" },
  { referencia: "https://xemisor-ficticio.test/x", con: null, buenaForma: true, caso: "una letra pegada al dominio" },
  { referencia: "https://www.superfinanciera.gov.co.otro.test/x", con: null, buenaForma: true, caso: "la SFC como prefijo de otro dominio" },
  { referencia: "https://ir.www.bvc.com.co/x", con: null, buenaForma: true, caso: "un subdominio de la BVC (los hosts de la SFC y la BVC son exactos)" },
  { referencia: "https://otro.test/emisor-ficticio.test", con: null, buenaForma: true, caso: "el dominio del emisor solo en la ruta" },
  { referencia: "https://otro.test/x?u=emisor-ficticio.test", con: null, buenaForma: true, caso: "el dominio del emisor solo en la consulta" },
  // Mal formadas.
  { referencia: "https://usuario@emisor-ficticio.test/x", con: null, buenaForma: false, caso: "con usuario" },
  { referencia: "https://usuario:clave@emisor-ficticio.test/x", con: null, buenaForma: false, caso: "con usuario y clave" },
  { referencia: "https://:clave@emisor-ficticio.test/x", con: null, buenaForma: false, caso: "con clave y sin usuario" },
  { referencia: "https://emisor-ficticio.test@otro.test/x", con: null, buenaForma: false, caso: "el dominio del emisor como usuario de otro host" },
  { referencia: "https://emisor-ficticio.test.otro.test/@emisor-ficticio.test/x", con: null, buenaForma: false, caso: "el dominio del emisor como arroba falsa en la ruta (la «@» no es de la ruta segura: la del CHECK de la base)" },
  { referencia: "https://emisor-ficticio.test:8443/x", con: null, buenaForma: false, caso: "con puerto" },
  { referencia: "https://emisor-ficticio.test:443/x", con: null, buenaForma: false, caso: "con el puerto por defecto escrito" },
  { referencia: "https://emisor-ficticio.test:/x", con: null, buenaForma: false, caso: "con los dos puntos y sin puerto" },
  { referencia: "https://emisor-ficticio.test\\@otro.test/x", con: null, buenaForma: false, caso: "con barra invertida (el navegador la toma por barra)" },
  { referencia: "https://emisor-ficticio.test/a\\b", con: null, buenaForma: false, caso: "con barra invertida en la ruta" },
  { referencia: "https://EMISOR-FICTICIO.TEST/x", con: null, buenaForma: false, caso: "el host en mayúsculas" },
  { referencia: "https://Emisor-Ficticio.test/x", con: null, buenaForma: false, caso: "una mayúscula en el host" },
  { referencia: "https://emisor-ficticio.test./x", con: null, buenaForma: false, caso: "con punto final en el host" },
  { referencia: "https://ir.emisor-ficticio.test./x", con: null, buenaForma: false, caso: "con punto final en un subdominio" },
  { referencia: "https://192.0.2.10/x", con: null, buenaForma: false, caso: "una IPv4" },
  { referencia: "https://[2001:db8::1]/x", con: null, buenaForma: false, caso: "una IPv6" },
  { referencia: "https://3221225994/x", con: null, buenaForma: false, caso: "una IPv4 en forma decimal" },
  { referencia: "http://emisor-ficticio.test/x", con: null, buenaForma: false, caso: "http, sin https" },
  { referencia: "HTTPS://emisor-ficticio.test/x", con: null, buenaForma: false, caso: "el esquema en mayúsculas" },
  { referencia: "ftp://emisor-ficticio.test/x", con: null, buenaForma: false, caso: "otro esquema" },
  { referencia: "javascript:alert(1)//emisor-ficticio.test/x", con: null, buenaForma: false, caso: "javascript:" },
  { referencia: "//emisor-ficticio.test/x", con: null, buenaForma: false, caso: "sin esquema, con las dos barras" },
  { referencia: "emisor-ficticio.test/x", con: null, buenaForma: false, caso: "sin esquema" },
  { referencia: "https:emisor-ficticio.test/x", con: null, buenaForma: false, caso: "https: sin barras" },
  { referencia: "https://emisor-ficticio.test/x\ty", con: null, buenaForma: false, caso: "con un tabulador en la ruta" },
  { referencia: "https://emisor-ficticio.test/x\ny", con: null, buenaForma: false, caso: "con un salto de línea en la ruta" },
  { referencia: "https://emisor-ficticio.test/x\ry", con: null, buenaForma: false, caso: "con un retorno de carro en la ruta" },
  { referencia: "https://emisor-ficti\tcio.test/x", con: null, buenaForma: false, caso: "con un tabulador dentro del host" },
  { referencia: "https://emisor-ficticio.test\n/x", con: null, buenaForma: false, caso: "con un salto de línea después del host" },
  { referencia: " https://emisor-ficticio.test/x", con: null, buenaForma: false, caso: "con un espacio antes" },
  { referencia: "https://emisor-ficticio.test/x ", con: null, buenaForma: false, caso: "con un espacio después" },
  { referencia: "https://emisor-ficticio.test/a b", con: null, buenaForma: false, caso: "con un espacio en la ruta" },
  { referencia: 'https://emisor-ficticio.test/a"b', con: null, buenaForma: false, caso: "con comillas" },
  { referencia: "https://emisor-ficticio.test/a<b", con: null, buenaForma: false, caso: "con un signo de menor" },
  { referencia: "https://emisor-ficticio.test/a|b", con: null, buenaForma: false, caso: "con una barra vertical" },
  { referencia: "https://emisor-ficticio.test/ñ", con: null, buenaForma: false, caso: "con un carácter que no es ASCII en la ruta" },
  { referencia: "https://émisor-ficticio.test/x", con: null, buenaForma: false, caso: "un host Unicode" },
  { referencia: "https://\u0435misor-ficticio.test/x", con: null, buenaForma: false, caso: "la «e» cirílica en lugar de la latina (homógrafo)" },
  { referencia: "https://xn--misor-ficticio-wmb.test/x", con: null, buenaForma: true, caso: "un host punycode que no es el dominio del emisor" },
  { referencia: "https://emisor-ficticio.test", con: null, buenaForma: false, caso: "sin ruta" },
  { referencia: "https://emisor-ficticio.test/", con: null, buenaForma: false, caso: "con la ruta vacía (solo la barra)" },
  { referencia: "https://emisor-ficticio.test/a/../b", con: null, buenaForma: false, caso: "con un segmento de punto-punto (el navegador lo resuelve a otra ruta)" },
  { referencia: "https://emisor-ficticio.test/./b", con: null, buenaForma: false, caso: "con un segmento de punto" },
  { referencia: `https://emisor-ficticio.test/${RUTA_LARGA_500}a`, con: null, buenaForma: false, caso: "de 501 caracteres" },
  { referencia: "", con: null, buenaForma: false, caso: "vacía" },
  { referencia: "sfc:", con: null, buenaForma: false, caso: "un radicado vacío" },
  { referencia: `sfc:${"7".repeat(61)}`, con: null, buenaForma: false, caso: "un radicado de 61 caracteres" },
  { referencia: "sfc:con espacio", con: null, buenaForma: false, caso: "un radicado con espacio" },
  { referencia: "ficticia", con: null, buenaForma: false, caso: "un texto cualquiera" },
];

/** Sin dominio guardado, lo único que vale es la SFC, la BVC y el radicado: el https de un emisor (aun el del dominio de la prueba) se rechaza. */
export const SIN_DOMINIO: readonly { readonly referencia: string; readonly con: Respaldo; readonly caso: string }[] = [
  { referencia: "https://emisor-ficticio.test/x", con: null, caso: "el https de un emisor, con la especie sin dominio" },
  { referencia: "https://ir.emisor-ficticio.test/x", con: null, caso: "un subdominio, con la especie sin dominio" },
  { referencia: "https://otro-emisor-ficticio.test/x", con: null, caso: "el de otra especie, con esta sin dominio" },
  { referencia: "https://www.superfinanciera.gov.co/ficticio/aviso", con: "SFC", caso: "la SFC sigue valiendo" },
  { referencia: "https://www.bvc.com.co/ficticio/aviso", con: "BVC", caso: "la BVC sigue valiendo" },
  { referencia: "sfc:FICT-9", con: "SFC", caso: "el radicado sigue valiendo" },
];

/** Dominios guardados que `validarDominioEmisor` ACEPTA (con el mismo texto que devuelve). */
export const DOMINIOS_BUENOS: readonly string[] = [
  "emisor-ficticio.test",
  "ir.emisor-ficticio.test",
  "a1.b2.emisor-ficticio.test",
  "emisor-ficticio.example",
  "e.test",
  `${"a".repeat(63)}.test`,
  `${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(56)}.test`, // 253 en total (la prueba de abajo lo cuenta)
  "emisor-ficticio.co",
  "emisor-ficticio.com.co",
];

/** Dominios guardados que `validarDominioEmisor` RECHAZA, con por qué. */
export const DOMINIOS_MALOS: readonly { readonly texto: string; readonly caso: string }[] = [
  { texto: "com", caso: "un sufijo público solo, de una etiqueta" },
  { texto: "co", caso: "otro sufijo de una sola etiqueta" },
  { texto: "emisor", caso: "una sola etiqueta" },
  { texto: "com.co", caso: "un sufijo público de dos etiquetas (com.co)" },
  { texto: "gov.co", caso: "un sufijo público de dos etiquetas (gov.co)" },
  { texto: "com.mx", caso: "un sufijo público de otro país" },
  { texto: "net.co", caso: "net.co" },
  { texto: "org.co", caso: "org.co" },
  { texto: "edu.co", caso: "edu.co" },
  { texto: "gob.mx", caso: "gob.mx" },
  { texto: "mil.co", caso: "mil.co" },
  { texto: "nom.co", caso: "nom.co" },
  { texto: "co.uk", caso: "co.uk" },
  { texto: "ac.uk", caso: "ac.uk" },
  { texto: "", caso: "vacío" },
  { texto: " ", caso: "un espacio" },
  { texto: " emisor-ficticio.test", caso: "con un espacio antes" },
  { texto: "emisor-ficticio.test ", caso: "con un espacio después" },
  { texto: "emisor-ficticio.test\n", caso: "con un salto de línea al final" },
  { texto: "emisor-ficticio.test\t", caso: "con un tabulador al final" },
  { texto: "https://emisor-ficticio.test", caso: "con esquema" },
  { texto: "http://emisor-ficticio.test", caso: "con otro esquema" },
  { texto: "//emisor-ficticio.test", caso: "con las dos barras" },
  { texto: "emisor-ficticio.test/x", caso: "con ruta" },
  { texto: "emisor-ficticio.test/", caso: "con la barra final" },
  { texto: "emisor-ficticio.test?x=1", caso: "con consulta" },
  { texto: "emisor-ficticio.test#x", caso: "con ancla" },
  { texto: "emisor-ficticio.test:8443", caso: "con puerto" },
  { texto: "emisor-ficticio.test:443", caso: "con el puerto por defecto" },
  { texto: "usuario@emisor-ficticio.test", caso: "con usuario" },
  { texto: "emisor-ficticio.test.", caso: "con punto final" },
  { texto: ".emisor-ficticio.test", caso: "con punto al inicio" },
  { texto: "emisor..ficticio.test", caso: "con una etiqueta vacía" },
  { texto: "*.emisor-ficticio.test", caso: "con comodín" },
  { texto: "192.0.2.10", caso: "una IPv4" },
  { texto: "192.0.2.10:8443", caso: "una IPv4 con puerto" },
  { texto: "[2001:db8::1]", caso: "una IPv6 entre corchetes" },
  { texto: "2001:db8::1", caso: "una IPv6" },
  { texto: "EMISOR-FICTICIO.TEST", caso: "en mayúsculas" },
  { texto: "Emisor-ficticio.test", caso: "con una mayúscula" },
  { texto: "emisor_ficticio.test", caso: "con guion bajo" },
  { texto: "emisor ficticio.test", caso: "con espacio dentro" },
  { texto: "-emisor.test", caso: "una etiqueta que empieza con guion" },
  { texto: "emisor-.test", caso: "una etiqueta que termina con guion" },
  { texto: "emisor-ficticio.t", caso: "la última etiqueta de una letra" },
  { texto: "emisor-ficticio.t3st", caso: "la última etiqueta con un dígito" },
  { texto: "emisor-ficticio.123", caso: "la última etiqueta numérica" },
  { texto: `${"a".repeat(64)}.test`, caso: "una etiqueta de 64 caracteres" },
  { texto: `emisor-ficticio.${"z".repeat(64)}`, caso: "la última etiqueta de 64 letras" },
  { texto: `${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(57)}.test`, caso: "de 254 caracteres" },
  { texto: "emisór-ficticio.test", caso: "con una letra que no es ASCII (IDN)" },
  { texto: "\u0435misor-ficticio.test", caso: "con la «e» cirílica (homógrafo)" },
  { texto: "xn--emisr-ficticio-ubb.test", caso: "una etiqueta punycode (todo IDN se rechaza)" },
  { texto: "emisor-ficticio.xn--p1ai", caso: "un TLD punycode" },
  { texto: "ir.xn--emisor-ficticio-ubb.test", caso: "un subdominio punycode" },
  { texto: "a-xn--b.test", caso: "xn-- en medio de una etiqueta (el CHECK de la base lo busca en cualquier parte)" },
  { texto: "axn--b.test", caso: "xn-- pegado a otra letra dentro de una etiqueta" },
  { texto: "XN--emisr-ficticio-ubb.test", caso: "punycode en mayúsculas" },
  { texto: "www.emisor-ficticio.test", caso: "empieza por www. (se guarda el dominio registrable; los subdominios los cubre hostEnDominio)" },
  { texto: "www.ir.emisor-ficticio.test", caso: "empieza por www., con otro subdominio detrás" },
];

/** Lo que no es texto no es un dominio. */
export const NO_TEXTOS: readonly unknown[] = [null, undefined, 0, 7, true, {}, [], ["emisor-ficticio.test"], Symbol("x")];

/** [host, dominio, ¿el host es el dominio o un subdominio suyo, con límite de punto?]. */
export const HOSTS_EN_DOMINIO: readonly (readonly [string, string, boolean])[] = [
  ["emisor-ficticio.test", DOMINIO, true],
  ["ir.emisor-ficticio.test", DOMINIO, true],
  ["a.b.emisor-ficticio.test", DOMINIO, true],
  ["otro-emisor-ficticio.test", DOMINIO, false],
  ["emisor-ficticio.test.otro.test", DOMINIO, false],
  ["xemisor-ficticio.test", DOMINIO, false],
  ["emisor-ficticio.tes", DOMINIO, false],
  ["ficticio.test", DOMINIO, false],
  ["test", DOMINIO, false],
  ["", DOMINIO, false],
  ["emisor-ficticio.test", DOMINIO_B, false],
  ["otro-emisor-ficticio.test", DOMINIO_B, true],
  ["ir.otro-emisor-ficticio.test", DOMINIO_B, true],
  ["ir.otro-emisor-ficticio.test", DOMINIO, false],
  // El dominio del emisor solo en el medio o al principio no vale.
  ["emisor-ficticio.test.test", DOMINIO, false],
  ["emisor-ficticio.test-otro.test", DOMINIO, false],
];

/**
 * El FORMATO que exige el lector (leerReferencia) y el CHECK nuevo de la base (espejo-check.test.ts lo ata a la migración): https genérico o radicado.
 * Con él se parten las rechazadas: las que ya no pasan el formato caen en REFERENCIA_NO_OFICIAL al leer; las que sí lo pasan llegan a `planificarTodos`
 * y caen ahí en REFERENCIA_FUERA_DEL_EMISOR (aunque tengan una forma rara que el analizador de URL normalizaría: `/a/../b`).
 */
const FORMATO_HTTPS = /^https:\/\/([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}\/[A-Za-z0-9._~/?=&%#:+-]+$/;
const FORMATO_RADICADO = /^sfc:[A-Za-z0-9._-]{1,60}$/;
export const pasaElFormato = (referencia: string): boolean => referencia.length <= 500 && (FORMATO_HTTPS.test(referencia) || FORMATO_RADICADO.test(referencia));

/** Las rechazadas que llegan al camino de escritura (formato válido, dominio equivocado) y las que el lector corta antes. */
export const RECHAZADAS_POR_DOMINIO: readonly CasoReferencia[] = RECHAZADAS.filter((c) => pasaElFormato(c.referencia));
export const RECHAZADAS_POR_FORMA: readonly CasoReferencia[] = RECHAZADAS.filter((c) => !pasaElFormato(c.referencia));
/** Las que caben en una celda de CSV sin comillas ni recorte (el CSV de las pruebas de integración une con comas, sin comillas). */
export const cabeEnCsv = (c: CasoReferencia): boolean => c.referencia === c.referencia.trim() && !/[\n\r\t",]/.test(c.referencia) && c.referencia !== "";

/**
 * Hosts de referencia que `hostDeReferencia` rechaza por el criterio de las etiquetas. `checkLoRechaza`: ¿el CHECK de la base (REFERENCIAS_OFICIALES) también los
 * rechaza? Solo el host de 254 caracteres es una restricción MÁS ESTRICTA de la app: el CHECK de la referencia no limita el host (solo el total, a 500); el 253 es
 * el del CHECK de `dominioEmisor`. espejo-check.test.ts ata el resto (ETIQUETA y ULTIMA_ETIQUETA) al CHECK.
 */
export const HOSTS_MALOS: readonly { readonly referencia: string; readonly caso: string; readonly checkLoRechaza: boolean }[] = [
  { referencia: "https://_x.emisor-ficticio.test/a", caso: "una etiqueta con guion bajo", checkLoRechaza: true },
  { referencia: "https://-x.emisor-ficticio.test/a", caso: "una etiqueta que empieza con guion", checkLoRechaza: true },
  { referencia: "https://x-.emisor-ficticio.test/a", caso: "una etiqueta que termina con guion", checkLoRechaza: true },
  { referencia: "https://a..emisor-ficticio.test/a", caso: "una etiqueta vacía", checkLoRechaza: true },
  { referencia: `https://${"a".repeat(64)}.emisor-ficticio.test/a`, caso: "una etiqueta de 64 caracteres", checkLoRechaza: true },
  { referencia: `https://emisor-ficticio.${"z".repeat(64)}/a`, caso: "la última etiqueta de 64 letras", checkLoRechaza: true },
  { referencia: "https://emisor-ficticio.t3st/a", caso: "la última etiqueta con un dígito", checkLoRechaza: true },
  { referencia: "https://emisor-ficticio.t/a", caso: "la última etiqueta de una letra", checkLoRechaza: true },
  { referencia: "https://localhost/a", caso: "un host de una sola etiqueta", checkLoRechaza: true },
  { referencia: `https://${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(57)}.test/a`, caso: "un host de 254 caracteres (app más estricta: el CHECK lo acepta)", checkLoRechaza: false },
];
