"use client";
/**
 * La sección «¿Y si…?» de /operar: un formulario (especie, comprar o vender, cantidad, precio límite, comisionista y, si quiere, el precio actual de trii Pro) que
 * manda a POST /api/operar/simular y muestra lo que devuelve, ya formateado por el servidor. La familia también lo usa (sin guardar). Todo se muestra como texto (React escapa): nada de HTML del servidor. Se envía con `fetch` (un
 * formulario nativo, con `Referrer-Policy: no-referrer`, mandaría `Origin: null` y la ruta lo rechazaría).
 * D-038: al DUEÑO su simulación se guarda y la respuesta trae `guardada` (número y fecha): se muestra bajo el título del resultado con la línea de condiciones;
 * sin un número válido (o con un 500) el cliente FALLA CERRADO, sin resultado: «no se guardó» solo si el servidor lo dice (sabe que no), y si no se sabe, «No se pudo confirmar si la simulación se guardó» (D-038 R8). A la familia no se le guarda nada: ve lo de siempre.
 * D-039 fase 1: el DUEÑO (la única respuesta con `decision`) ve el título, su simulación guardada y la zona de cifras (Decision: las líneas del boceto v2 y el cálculo plegado), y nada más. La FAMILIA
 * sigue con lo de siempre: el resultado es la vista práctica (ResultadoPractico: el foco arriba) y el detalle (DetalleSimulacion: un `<details>` cerrado).
 * Con `explicar` (el dueño, con los dos interruptores de la IA) y al menos un punto del después, el resultado trae el botón
 * «Explicar con IA» (BotonExplicar), que manda la simulación MOSTRADA con su huella, justo después de «Dónde mirar»; la lista
 * no lleva región viva. Sin la vista práctica (no se pudo armar), la pantalla es la de siempre.
 */
import { useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { BotonMas, TextoMas, idMas } from "./AyudaMas";
import { BotonExplicar } from "./BotonExplicar";
import { Decision } from "./decision/Decision";
import { SIN_ACCIONES } from "./sin-acciones";
import { horaDeTrii } from "./hora-trii";
import { COMISIONISTA_DUENO } from "@/operar/guardadas/comisionista-dueno";
import { aVistaSenales } from "./decision/vista-senales";
import type { SenalesDueno } from "@/operar/guardadas/dto-dueno";
import { DetalleSimulacion, ParaRevisar } from "./DetalleSimulacion";
import { guardarModo, leerModo, type Modo } from "./modo-resultado";
import { ResultadoPractico } from "./ResultadoPractico";
import { SelectorModo } from "./SelectorModo";
import { COMISIONISTAS_SIMULADOR, ERROR_POR_CAMPO, LADOS_SIMULADOR, TEXTOS_SIMULADOR as T, mensajeDeEstado } from "./textos-simulador";
import { TEXTOS_SIMULADOR_DUENO } from "./textos-simulador-dueno";
import { avisoDePrecio, textoAvisoPrecio, type AvisoPrecio, type ReferenciaPrecio } from "@/operar/pantalla/aviso-precio";
import { precioSugerido, type PrecioSugerido } from "@/operar/pantalla/precio-sugerido";
import { marcaDelPrecioEscrito } from "@/operar/pantalla/marca-del-cliente";
import { valorDelCampo, type YahooVista } from "@/operar/pantalla/precio-yahoo";
import { esRespuestaDueno, esVistaDueno, type EspecieSimulable, type RespuestaDueno, type RespuestaSimulacion, type SimulacionGuardadaVista, type VistaSimulacion } from "./tipos-simulador";

/** La referencia del aviso: el último precio que conoce el sistema, con su fuente y su calificador (dato viejo o fecha del cierre). */
const referenciaDe = (sugerido: PrecioSugerido | null): ReferenciaPrecio | null =>
  sugerido === null ? null : { valor: sugerido.valor, fuente: sugerido.fuente, calificador: sugerido.calificador };

/** La especie del simulador y, solo para el dueño, el precio de Yahoo del día con su rótulo (ya texto). */
export type EspecieConYahoo = EspecieSimulable & { readonly yahoo?: YahooVista | null };
const ID_YAHOO = "sim-yahoo";
const ID_AVISO_PRECIO = "sim-aviso-precio-texto";

type Estado =
  | { readonly tipo: "listo" }
  | { readonly tipo: "calculando" }
  /** Antes de simular: el precio escrito se aleja del último precio. Editar especie, cantidad, precio o precio actual lo cierra (vuelve a «listo»). */
  | { readonly tipo: "aviso"; readonly aviso: AvisoPrecio; readonly sugerido: string | null }
  | { readonly tipo: "resultado"; readonly vista: VistaSimulacion; readonly pedido: Readonly<Record<string, string>>; readonly numero: number; readonly guardada?: SimulacionGuardadaVista; /** Solo el dueño: sus señales (null si se degradaron). */ readonly senales?: SenalesDueno | null }
  | { readonly tipo: "errores"; readonly errores: readonly LineaError[]; readonly campos: readonly string[]; /** Los textos propios del dueño (no se guardó, no se confirmó, tamaño): sin el encabezado de errores de campo. */ readonly sinEncabezado?: true };

/** Una línea de la alerta de errores; la que habla de UN campo lleva su nombre (su `li` tiene el id `sim-err-<campo>`). */
interface LineaError { readonly texto: string; readonly campo?: string }
/** El id de la línea de error de un campo: ese campo la cita en su descripción (3.3.1, 3.3.3). */
const idErrorDe = (campo: string): string => `sim-err-${campo}`;

/** El id del bloque de errores: un campo rechazado SIN línea propia (el servidor solo dio textos) lo cita entero. */
const ID_ERRORES = "sim-errores";
const CAMPOS_DEL_PEDIDO = ["instrumentoId", "lado", "cantidad", "precioLimite", "comisionista", "precioActual"] as const;
const CAMPOS_OPCIONALES: readonly string[] = ["precioActual"];
const camposDe = (v: unknown): string[] => {
  const campos = typeof v === "object" && v !== null ? (v as { campos?: unknown }).campos : undefined;
  return Array.isArray(campos) ? CAMPOS_DEL_PEDIDO.filter((c) => campos.includes(c)) : [];
};
const sinCampos = (errores: readonly string[]): Estado => ({ tipo: "errores", errores: errores.map((texto) => ({ texto })), campos: [] });
const textoDelDueno = (texto: string): Estado => ({ tipo: "errores", errores: [{ texto }], campos: [], sinEncabezado: true });

const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** `vista` debe ser un objeto de verdad: `typeof null === "object"` la dejaba pasar y la pantalla reventaba en `vista.analisis`. */
const esRespuesta = (v: unknown): v is RespuestaSimulacion => esObjeto(v) && (v.ok === true ? esObjeto(v.vista) : Array.isArray(v.errores));

const NUMERO_SIMULACION = /^SIM-\d{6,}$/;
const esTextoNoVacio = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
/** D-038 · lo que el dueño debe recibir tras guardar: un número «SIM-000123» y su fecha y su fecha con hora como textos no vacíos. */
const esGuardada = (v: unknown): v is SimulacionGuardadaVista => {
  if (typeof v !== "object" || v === null) return false;
  const g = v as { numero?: unknown; fecha?: unknown; fechaHora?: unknown };
  return typeof g.numero === "string" && NUMERO_SIMULACION.test(g.numero) && esTextoNoVacio(g.fecha) && esTextoNoVacio(g.fechaHora);
};
/** D-038 R8 · «No se guardó» solo se dice cuando es seguro (lo dice el servidor). En lo demás (red, tiempo, respuesta ilegible o que no valida) no se sabe: se dice eso, sin resultado ni número. */
const noConfirmado = (): Estado => textoDelDueno(T.NO_CONFIRMADO);
const TEXTOS_DEL_SERVIDOR: readonly string[] = [T.NO_SE_GUARDO, T.NO_CONFIRMADO, T.NO_SE_GUARDO_TAMANO];
/**
 * El texto que eligió el servidor en su error, solo si es uno de los conocidos; cualquier otro (o ninguno) es incertidumbre. La ruta solo emite FALLO (T.FALLO) en un 500 cuando
 * todavía no entró a guardar: al dueño eso es «no se guardó», con seguridad.
 */
const textoDelServidor = (datos: unknown): string => {
  const error = esObjeto(datos) ? datos.error : undefined;
  if (error === T.FALLO) return T.NO_SE_GUARDO;
  return TEXTOS_DEL_SERVIDOR.find((t) => t === error) ?? T.NO_CONFIRMADO;
};
/** Lo que el dueño debe recibir para creer una respuesta: la vista del dueño (con su `decision`; sin ella la pantalla caería en la de la familia) con su línea de condiciones y el número guardado válido. */
const esGuardadaCompleta = (r: Extract<RespuestaSimulacion, { readonly ok: true }>): r is Extract<RespuestaDueno, { readonly ok: true }> & { readonly guardada: SimulacionGuardadaVista } =>
  esGuardada((r as { guardada?: unknown }).guardada) && esRespuestaDueno(r) && typeof r.vista.decision === "object" && r.vista.decision !== null && esTextoNoVacio(r.vista.condiciones);
/** El instante de la barra de Yahoo que viaja como `instanteYahoo`: el minuto UTC en ISO (si no cumple el formato, no viaja). */
const INSTANTE_YAHOO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\.000Z$/;

/** `paraExplicar` es el pedido SIN la punta: «Explicar con IA» exige exactamente las siete claves y la punta no cambia el análisis. */
async function simular(cuerpo: Readonly<Record<string, string>>, numero: number, paraExplicar: Readonly<Record<string, string>>, esDueno: boolean): Promise<Estado> {
  try {
    const r = await fetch("/api/operar/simular", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo), cache: "no-store" });
    const datos = (await r.json().catch(() => null)) as unknown;
    // El dueño no recibe resultado sin su número: ante un 500 muestra el texto que eligió el servidor, si es uno de los conocidos (FALLO se lee como «no se guardó»), o la incertidumbre.
    if (!r.ok && esDueno && r.status >= 500) return textoDelDueno(textoDelServidor(datos));
    if (!r.ok) {
      // Un 400 trae los campos rechazados: además del aviso general, una línea por campo (3.3.3).
      const campos = camposDe(datos);
      const porCampo: LineaError[] = r.status === 400 ? campos.flatMap((campo) => (ERROR_POR_CAMPO[campo] === undefined ? [] : [{ texto: ERROR_POR_CAMPO[campo], campo }])) : [];
      return { tipo: "errores", errores: [{ texto: mensajeDeEstado(r.status) }, ...porCampo], campos };
    }
    if (!esRespuesta(datos)) return esDueno ? noConfirmado() : sinCampos([T.FALLO]);
    if (datos.ok && esDueno) return esGuardadaCompleta(datos) ? { tipo: "resultado", vista: datos.vista, senales: datos.senales, pedido: paraExplicar, numero, guardada: datos.guardada } : noConfirmado();
    return datos.ok ? { tipo: "resultado", vista: datos.vista, pedido: paraExplicar, numero } : { tipo: "errores", errores: datos.errores.filter((e): e is string => typeof e === "string").map((texto) => ({ texto })), campos: camposDe(datos) };
  } catch {
    // La red falló o se agotó el tiempo: al dueño no se le puede decir «no se guardó» (el servidor pudo haber guardado).
    return esDueno ? noConfirmado() : sinCampos([T.FALLO]);
  }
}

const ID_GUARDADA = "sim-guardada";

/** El encabezado de un resultado: el título, la simulación guardada (solo el dueño), su línea de condiciones y el aviso de la punta ignorada. */
function CabezaResultado({ vista, guardada, titulo }: { readonly vista: VistaSimulacion; readonly guardada?: SimulacionGuardadaVista; readonly titulo: RefObject<HTMLHeadingElement | null> }) {
  // Solo la vista del dueño trae condiciones (E2' B3). El aviso de la punta lo trae también la familia, y el dueño lo ve siempre que la punta se ignoró (Fábrica 12:07), aunque la señal 7 lo diga.
  const dueno = esVistaDueno(vista) ? vista : null;
  return (
    <>
      <h3 tabIndex={-1} ref={titulo} aria-describedby={guardada === undefined ? undefined : ID_GUARDADA}>{T.RESULTADO}</h3>
      {guardada === undefined ? null : (
        <>
          <p className="op-sim-guardada" id={ID_GUARDADA} data-simulacion-guardada="">Simulación <span className="op-sim-numero" data-numero-simulacion="">{guardada.numero}</span> · <time dateTime={guardada.fechaHora}>{guardada.fecha}</time></p>
          {dueno === null ? null : <p className="nota" data-condiciones-simulacion="">{dueno.condiciones}</p>}
        </>
      )}
      {vista.avisoPunta === undefined ? null : <p className="nota" data-punta-ignorada="">{vista.avisoPunta}</p>}
    </>
  );
}

function Resultado({ vista, senales, operada, guardada, titulo, pedido, numero, explicar, modo, alElegirModo }: {
  readonly vista: VistaSimulacion; readonly senales?: SenalesDueno | null; /** El nemotécnico de la especie de la orden (D2: la posición se lee de ESA especie, no de cualquiera de la vista). */ readonly operada?: string; readonly guardada?: SimulacionGuardadaVista; readonly titulo: RefObject<HTMLHeadingElement | null>; readonly pedido: Readonly<Record<string, string>>; readonly numero: number; readonly explicar: boolean;
  readonly modo: Modo; readonly alElegirModo: (m: Modo) => void;
}) {
  // D-039 fase 1 · el dueño (la única respuesta con `decision`) ve el encabezado y la zona de cifras, y nada más: ni selector de modo, ni tabla de ±2 %, ni resumen, ni análisis ni «Explicar con IA».
  if (esVistaDueno(vista)) {
    return (
      <div className="op-sim-resultado">
        <CabezaResultado vista={vista} guardada={guardada} titulo={titulo} />
        <Decision decision={vista.decision} senales={senales === undefined ? undefined : aVistaSenales(senales, vista.especies.some((e) => e.nemotecnico === operada && e.cantidadAntes !== SIN_ACCIONES))} />
      </div>
    );
  }
  const analisis = vista.analisis ?? null;
  const practico = vista.practico ?? null;
  // Una simulación nueva es otro botón, otro resultado práctico y otro detalle (la `key`, distinta entre hermanos): sin el estado de la anterior y con los plegados cerrados.
  const boton = explicar && analisis !== null && analisis.puedeExplicar ? <BotonExplicar key={`${numero}-${analisis.huellaCambios}`} cuerpo={pedido} huellaCambios={analisis.huellaCambios} /> : null;
  return (
    <div className="op-sim-resultado">
      <CabezaResultado vista={vista} guardada={guardada} titulo={titulo} />
      {practico === null ? (
        <>
          <ParaRevisar a={analisis} />
          {boton}
        </>
      ) : (
        <ResultadoPractico key={`practico-${numero}`} p={practico} boton={boton} modo={modo} selector={<SelectorModo modo={modo} alElegir={alElegirModo} />} />
      )}
      <DetalleSimulacion key={numero} vista={vista} listaCompleta={practico !== null} abierto={practico === null} oculto={practico !== null && modo === "accion"} />
    </div>
  );
}

/**
 * `especieInicial` (H10): el botón «Simular operación» de la hoja de vida abre el simulador con esa acción elegida. Solo vale la que está en la lista; el dueño la
 * puede cambiar. El selector de la hoja NO lo mueve: solo este botón (con `?simular=`).
 */
export function Simulador({ especies, explicar = false, especieInicial, esDueno = false }: { readonly especies: readonly EspecieConYahoo[]; readonly explicar?: boolean; readonly especieInicial?: string; readonly esDueno?: boolean }) {
  // D-038: al dueño su simulación se guarda; la familia sigue sin guardar y con los textos de hoy.
  const TX = esDueno ? { ...T, ...TEXTOS_SIMULADOR_DUENO } : T;
  const [especie, setEspecie] = useState(() => (especies.some((e) => e.id === especieInicial) ? (especieInicial as string) : (especies[0]?.id ?? "")));
  const [lado, setLado] = useState<string>(LADOS_SIMULADOR[0].valor);
  const [cantidad, setCantidad] = useState("");
  // null = el usuario no ha escrito el precio: sigue al último precio conocido (trii, Yahoo o cierre). Lo escrito (aun vacío) manda y no se pisa; es de UNA especie.
  const [precioEscrito, setPrecioEscrito] = useState<string | null>(null);
  const [comisionista, setComisionista] = useState<string>(COMISIONISTAS_SIMULADOR[0].valor);
  // null = el dueño no ha escrito en el campo: sigue a Yahoo. Lo escrito (aun vacío) manda y no se pisa, pero es de UNA especie: al cambiar de especie vuelve a null.
  const [escritoActual, setEscritoActual] = useState<string | null>(null);
  const yahoo = especies.find((e) => e.id === especie)?.yahoo ?? null;
  const precioActual = valorDelCampo(escritoActual, yahoo);
  // El precio de trii escrito en «Precio actual» solo entra a la sugerencia al SALIR del campo (o al enviar): mientras se teclea, el precio prellenado no salta letra a letra.
  const [triiConfirmado, setTriiConfirmado] = useState<string | null>(null);
  const cierreDe = especies.find((e) => e.id === especie)?.cierre;
  const sugeridoCon = (trii: string | null) => precioSugerido({ escritoActual: trii, yahoo, cierre: cierreDe });
  const sugerido = sugeridoCon(triiConfirmado);
  const precio = precioEscrito ?? sugerido?.valor ?? "";
  const [puntaCompra, setPuntaCompra] = useState("");
  const [puntaVenta, setPuntaVenta] = useState("");
  const [puntaHora, setPuntaHora] = useState("");
  // E3' · T6 · la hora de trii nace prellenada con la de Bogotá, en el CLIENTE (al montar: el servidor no sabe la hora del dueño y SSR e hidratación deben coincidir). Lo que se escriba manda.
  useEffect(() => { setPuntaHora((antes) => (antes === "" ? horaDeTrii(new Date()) : antes)); }, []);
  // M1 · la hora es la de la PUNTA: mientras el dueño no la edite, se renueva cada vez que escribe la compra o la venta (no al simular: si escribe las puntas a las 10:40 y simula a las 11:10, viaja 10:40).
  // Si la edita, manda lo que escribió y escribir la punta después no la pisa.
  const horaTocada = useRef(false);
  const escribirPunta = (poner: (v: string) => void) => (v: string) => {
    poner(v);
    if (!horaTocada.current) setPuntaHora(horaDeTrii(new Date()));
  };
  const [estado, setEstado] = useState<Estado>({ tipo: "listo" });
  // «Más datos» (los opcionales) y los «?» abiertos. Un error en un opcional abre «Más datos»: su línea de error debe quedar a la vista.
  const [masDatos, setMasDatos] = useState(false);
  const [masAbiertas, setMasAbiertas] = useState<readonly string[]>([]);
  const abierta = (campo: string) => masAbiertas.includes(campo);
  const alternar = (campo: string) => setMasAbiertas((antes) => (antes.includes(campo) ? antes.filter((c) => c !== campo) : [...antes, campo]));
  // Qué muestra el resultado; solo presentación: cambiarlo no vuelve a pedir nada y no se reinicia entre simulaciones.
  const [modo, setModo] = useState<Modo>(() => leerModo());
  const elegirModo = (m: Modo) => {
    setModo(m);
    guardarModo(m);
  };
  const enCurso = useRef(false);
  const simulaciones = useRef(0);
  const alerta = useRef<HTMLDivElement | null>(null);
  const corregir = useRef<HTMLButtonElement | null>(null);
  const campoPrecio = useRef<HTMLInputElement | null>(null);
  const titulo = useRef<HTMLHeadingElement | null>(null);

  // Sin más regiones vivas en <main> que el `role=status` de «Calculando…» (el contrato de /operar): los errores toman el foco (como el resumen del área de
  // edición) y el resultado lo toma en su título, así el lector de pantalla lo anuncia una vez.
  useEffect(() => {
    if (estado.tipo === "errores") alerta.current?.focus();
    if (estado.tipo === "resultado") titulo.current?.focus();
    if (estado.tipo === "aviso") corregir.current?.focus();
  }, [estado]);

  /** Pide la simulación (sin mirar el aviso del precio). */
  async function lanzar(precioEfectivo: string = precio) {
    if (enCurso.current) return;
    enCurso.current = true;
    setEstado({ tipo: "calculando" });
    try {
      simulaciones.current += 1;
      const pedido = { instrumentoId: especie, lado, cantidad, precioLimite: precioEfectivo, comisionista: esDueno ? COMISIONISTA_DUENO : comisionista, saldoComisionista: "", precioActual };
      // S-PUNTA · las tres claves de la punta solo viajan si se escribió la compra o la venta: sin punta el pedido es el de siete claves de siempre. La hora SOLA (la prellenada, E3' T6) no
      // crea una punta: `leerPunta` la leería como «escribió solo una».
      const punta = { puntaCompra, puntaVenta, puntaHora };
      const conPunta = puntaCompra.trim() !== "" || puntaVenta.trim() !== "";
      // D-038 · el puntero de la barra de Yahoo solo viaja si el campo trae la foto SIN TOCAR (lo que el usuario escribe manda y no lleva puntero).
      const instante = escritoActual === null ? yahoo?.instante : undefined;
      const conInstante: Record<string, string> = instante !== undefined && INSTANTE_YAHOO.test(instante) ? { instanteYahoo: instante } : {};
      // E3b (a) · D1 · la marca «precio de trii escrito por Jelk» viaja solo si el dueño ESCRIBIÓ el campo (`escritoActual` no es null); el precio prellenado con Yahoo no la lleva (y entonces sí el instante: son excluyentes; el servidor además ignora la marca si llega `instanteYahoo`).
      const conMarca = marcaDelPrecioEscrito(escritoActual, esDueno);
      const nuevo = await simular({ ...pedido, ...(conPunta ? punta : {}), ...conInstante, ...conMarca }, simulaciones.current, pedido, esDueno);
      if (nuevo.tipo === "errores" && nuevo.campos.some((c) => CAMPOS_OPCIONALES.includes(c))) setMasDatos(true);
      setEstado(nuevo);
    } finally {
      enCurso.current = false;
    }
  }

  /** Al enviar: si el precio se aleja del último precio que conoce el sistema, se avisa y NO se envía; «Seguir así» y un precio dentro del umbral sí envían. Con el aviso a la vista, ni Enter ni el clic envían. */
  function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (enCurso.current) return;
    // Con el aviso a la vista Enter no envía, pero el foco puede estar en otro campo: vuelve a «Corregir» para que el lector oiga el aviso.
    if (estado.tipo === "aviso") return void corregir.current?.focus();
    // Enviar también confirma el precio de trii que se está escribiendo (sin haber salido del campo): el precio que se evalúa y se envía es el que se ve al volver.
    const sugeridoAhora = sugeridoCon(escritoActual);
    const precioAhora = precioEscrito ?? sugeridoAhora?.valor ?? "";
    setTriiConfirmado(escritoActual);
    const aviso = avisoDePrecio({ precio: precioAhora, cantidad, referencia: referenciaDe(sugeridoAhora) });
    if (aviso === null) return void lanzar(precioAhora);
    setEstado({ tipo: "aviso", aviso, sugerido: sugeridoAhora?.valor ?? null });
  }
  const volverAlPrecio = () => {
    setEstado({ tipo: "listo" });
    campoPrecio.current?.focus();
  };
  const avisoVigente = estado.tipo === "aviso" ? estado.aviso : null;
  // Si la sugerencia cambia con el aviso abierto (p. ej. llega el precio de Yahoo), el aviso ya no habla de lo que se ve: se cierra.
  if (estado.tipo === "aviso" && estado.sugerido !== (sugerido?.valor ?? null)) setEstado({ tipo: "listo" });
  /** Editar un campo que el aviso cita lo cierra: no queda un aviso vivo que reaparezca sin el foco. */
  const cerrarAviso = () => setEstado((antes) => (antes.tipo === "aviso" ? { tipo: "listo" } : antes));

  const calculando = estado.tipo === "calculando";
  // Un campo rechazado se marca inválido y su descripción suma SU línea de error (`sim-err-<campo>`) a su ayuda; sin línea propia, el bloque de errores entero.
  const marca = (campo: (typeof CAMPOS_DEL_PEDIDO)[number], ayuda?: string) => {
    const malo = estado.tipo === "errores" && estado.campos.includes(campo);
    const propia = malo && estado.errores.some((e) => e.campo === campo);
    const descripcion = [ayuda, malo ? (propia ? idErrorDe(campo) : ID_ERRORES) : undefined].filter((d): d is string => d !== undefined).join(" ");
    return { "aria-invalid": malo ? (true as const) : undefined, "aria-describedby": descripcion === "" ? undefined : descripcion };
  };

  /** El aria-describedby de un campo: su línea corta visible y, con su «?» abierto, el texto largo. */
  const ayudaDe = (clave: string, visible?: string): string | undefined => {
    const ids = [visible, abierta(clave) ? idMas(clave) : undefined].filter((d): d is string => d !== undefined);
    return ids.length === 0 ? undefined : ids.join(" ");
  };
  /** La cabecera de un campo con «?»: su etiqueta y el botón que pliega su ayuda larga. */
  const cab = (id: string, etiqueta: string, clave: string) => (
    <div className="op-sim-cab"><label htmlFor={id}>{etiqueta}</label><BotonMas campo={clave} etiqueta={etiqueta} abierta={abierta(clave)} alAlternar={alternar} /></div>
  );
  const conRotuloYahoo = yahoo !== null && escritoActual === null;

  return (
    <section className="bloque op-simulador" id="simulador" aria-labelledby="t-simulador">
      <div className="cabeza"><div><div className="eyebrow">{T.EYEBROW}</div><h2 id="t-simulador">{T.TITULO}</h2></div></div>
      <p>{TX.INTRO}</p>
      {especies.length === 0 ? <p className="nota">{T.SIN_ESPECIES}</p> : (
        <form className="op-sim-form" noValidate onSubmit={enviar}>
          <label htmlFor="sim-especie">{T.ESPECIE}</label>
          <select id="sim-especie" value={especie} onChange={(e) => { setEspecie(e.target.value); setEscritoActual(null); setTriiConfirmado(null); setPrecioEscrito(null); cerrarAviso(); }} {...marca("instrumentoId")}>
            {especies.map((e) => <option key={e.id} value={e.id}>{`${e.nemotecnico} (${e.cantidad} acciones)`}</option>)}
          </select>
          <label htmlFor="sim-lado">{T.LADO}</label>
          <select id="sim-lado" value={lado} onChange={(e) => setLado(e.target.value)} {...marca("lado")}>
            {LADOS_SIMULADOR.map((l) => <option key={l.valor} value={l.valor}>{l.texto}</option>)}
          </select>
          {cab("sim-cantidad", T.CANTIDAD, "cantidad")}
          <input id="sim-cantidad" type="text" inputMode="numeric" autoComplete="off" maxLength={32} value={cantidad} onChange={(e) => { setCantidad(e.target.value); cerrarAviso(); }} {...marca("cantidad", ayudaDe("cantidad"))} />
          <TextoMas campo="cantidad" abierta={abierta("cantidad")}>{T.AYUDA_NUMERO}</TextoMas>
          {cab("sim-precio", T.PRECIO, "precio")}
          <input id="sim-precio" ref={campoPrecio} type="text" inputMode="decimal" autoComplete="off" maxLength={32} value={precio} onChange={(e) => { setPrecioEscrito(e.target.value); cerrarAviso(); }} {...marca("precioLimite", ayudaDe("precio", "sim-ayuda-precio"))} />
          <p className="nota op-sim-ayuda" id="sim-ayuda-precio">{precioEscrito === null && sugerido !== null ? sugerido.linea : T.AYUDA_PRECIO}</p>
          <TextoMas campo="precio" abierta={abierta("precio")}>{T.AYUDA_NUMERO}</TextoMas>
          {esDueno ? null : (
            <>
              <label htmlFor="sim-comisionista">{T.COMISIONISTA}</label>
              <select id="sim-comisionista" value={comisionista} onChange={(e) => setComisionista(e.target.value)} {...marca("comisionista")}>
                {COMISIONISTAS_SIMULADOR.map((c) => <option key={c.valor} value={c.valor}>{c.texto}</option>)}
              </select>
            </>
          )}
          <details className="op-sim-mas-datos" open={masDatos} onToggle={(e) => setMasDatos(e.currentTarget.open)}>
            <summary>{T.MAS_DATOS}</summary>
            <div className="op-sim-mas-datos-cuerpo">
              {cab("sim-precio-actual", T.PRECIO_ACTUAL, "precio-actual")}
              <input id="sim-precio-actual" type="text" inputMode="decimal" autoComplete="off" maxLength={32} value={precioActual} onChange={(e) => { setEscritoActual(e.target.value); cerrarAviso(); }} onBlur={() => setTriiConfirmado(escritoActual)} {...marca("precioActual", ayudaDe("precio-actual", conRotuloYahoo ? ID_YAHOO : "sim-ayuda-precio-actual"))} />
              {conRotuloYahoo && yahoo !== null ? <p className="nota op-sim-ayuda" id={ID_YAHOO}>{yahoo.rotulo}</p> : <p className="nota op-sim-ayuda" id="sim-ayuda-precio-actual">{T.AYUDA_PRECIO_ACTUAL_CORTA}</p>}
              <TextoMas campo="precio-actual" abierta={abierta("precio-actual")}>{TX.AYUDA_PRECIO_ACTUAL}</TextoMas>
              {cab("sim-punta-compra", T.PUNTA_COMPRA, "punta")}
              <input id="sim-punta-compra" type="text" inputMode="decimal" autoComplete="off" maxLength={32} value={puntaCompra} onChange={(e) => escribirPunta(setPuntaCompra)(e.target.value)} aria-describedby={ayudaDe("punta", "sim-ayuda-punta")} />
              <label htmlFor="sim-punta-venta">{T.PUNTA_VENTA}</label>
              <input id="sim-punta-venta" type="text" inputMode="decimal" autoComplete="off" maxLength={32} value={puntaVenta} onChange={(e) => escribirPunta(setPuntaVenta)(e.target.value)} aria-describedby={ayudaDe("punta", "sim-ayuda-punta")} />
              <label htmlFor="sim-punta-hora">{T.PUNTA_HORA}</label>
              <input id="sim-punta-hora" type="text" autoComplete="off" maxLength={5} value={puntaHora} onChange={(e) => { horaTocada.current = true; setPuntaHora(e.target.value); }} aria-describedby={ayudaDe("punta", "sim-ayuda-punta")} />
              <p className="nota op-sim-ayuda" id="sim-ayuda-punta">{T.AYUDA_PUNTA_CORTA}</p>
              <TextoMas campo="punta" abierta={abierta("punta")}>{TX.AYUDA_PUNTA}</TextoMas>
            </div>
          </details>
          <button type="submit" className="op-sim-boton" aria-busy={calculando} aria-disabled={calculando || avisoVigente !== null ? true : undefined} aria-describedby={avisoVigente === null ? undefined : ID_AVISO_PRECIO}>{T.BOTON}</button>
        </form>
      )}
      <div className="op-sim-salida">
        {/* Región de estado PERMANENTE y vacía (4.1.3): un anuncio solo se da si la región ya estaba en la página; la clase `nota` solo mientras tiene texto, para que vacía no ocupe lugar. */}
        <p className={calculando ? "nota" : undefined} role="status" data-sim-estado="">{calculando ? T.CALCULANDO : null}</p>
        {avisoVigente === null ? null : (
          <div className="op-sim-aviso-precio" data-aviso-precio="">
            <p id={ID_AVISO_PRECIO}>{textoAvisoPrecio(avisoVigente)}</p>
            <div className="op-sim-aviso-botones">
              <button type="button" className="op-sim-boton" ref={corregir} aria-describedby={ID_AVISO_PRECIO} onClick={volverAlPrecio}>{T.AVISO_CORREGIR}</button>
              <button type="button" className="op-sim-boton" onClick={() => void lanzar()}>{T.AVISO_SEGUIR}</button>
            </div>
          </div>
        )}
        {estado.tipo === "errores" ? (
          <div className="op-sim-errores" id={ID_ERRORES} role="alert" tabIndex={-1} ref={alerta}>{estado.sinEncabezado === true ? null : <p>{T.ERRORES}</p>}<ul>{estado.errores.map((e, i) => <li key={`${i}-${e.texto}`} id={e.campo === undefined ? undefined : idErrorDe(e.campo)}>{e.texto}</li>)}</ul></div>
        ) : null}
        {estado.tipo === "resultado" ? <Resultado vista={estado.vista} senales={estado.senales} operada={especies.find((e) => e.id === estado.pedido.instrumentoId)?.nemotecnico} guardada={estado.guardada} titulo={titulo} pedido={estado.pedido} numero={estado.numero} explicar={explicar} modo={modo} alElegirModo={elegirModo} /> : null}
      </div>
      <p className="nota">{T.TARIFAS}</p>
    </section>
  );
}
