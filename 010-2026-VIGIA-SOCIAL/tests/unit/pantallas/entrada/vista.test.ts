/** E4: cada estado con sus textos literales, sus botones, a dónde llevan, su tono y su forma. */
import { describe, expect, test } from "vitest";
import type { EstadoEntrada } from "@/pantallas/entrada/contrato";
import { calcularVista } from "@/pantallas/entrada/vista";

const quieta = { esperando: false } as const;
const ir = (destino: string) => ({ tipo: "ir", destino });
const REGISTRAR = { tipo: "registrar" };
const ENTRAR = { tipo: "entrar" };
const SEGURIDAD = "Cerré la sesión por seguridad.";
const CON_CARA = [["Entrar con mi cara o huella", ENTRAR]];
const NO_RESPONDE = "Vigía no responde en este momento.";
const SALIR = [["Salir", { tipo: "salir" }]];

type Fila = readonly [
  nombre: string,
  estado: EstadoEntrada,
  titulo: string,
  texto: string | null,
  botones: readonly (readonly unknown[])[],
  tono: "reposo" | "orienta" | "tropiezo",
  recogida: boolean,
];

const TABLA: readonly Fila[] = [
  [
    "primera",
    { tipo: "primera", ...quieta },
    "Hola. Soy Vigía. Cuido lo que dicen de usted.",
    "Para entrar solo necesita su cara o su huella. Sin claves.",
    [["Registrar este celular", REGISTRAR], ["¿Qué guarda Vigía?", ir("que_guarda")]],
    "reposo",
    false,
  ],
  [
    "qué se guarda",
    { tipo: "que_guarda", ...quieta },
    "Su cara y su huella no salen de su celular.",
    "Vigía guarda una llave para abrirle. No recibe ninguna foto ni huella.",
    [["Registrar este celular", REGISTRAR], ["Volver", ir("primera")]],
    "reposo",
    false,
  ],
  [
    "registrado",
    { tipo: "registrado", ...quieta },
    "Listo. Este celular ya abre Vigía.",
    "Registre otro equipo por si pierde este. Pídale a IDC el enlace.",
    [["Entrar", { tipo: "continuar" }]],
    "reposo",
    true,
  ],
  [
    "registro fallido",
    { tipo: "registro_fallido", ...quieta },
    "No se registró el celular.",
    "No pasó nada. Puede intentarlo de nuevo con el mismo enlace.",
    [["Intentar de nuevo", REGISTRAR]],
    "tropiezo",
    false,
  ],
  [
    "enlace que no sirve",
    { tipo: "enlace_no_sirve" },
    "Este enlace ya no sirve.",
    "Dura 30 minutos y se usa una sola vez. Pídale a IDC uno nuevo.",
    [["Ya tengo este celular registrado", ir("entrar")]],
    "tropiezo",
    false,
  ],
  [
    "entrar",
    { tipo: "entrar", ...quieta },
    "Soy Vigía. Cuido lo que dicen de usted.",
    null,
    [...CON_CARA, ["Perdí mi celular", ir("celular_perdido")]],
    "reposo",
    false,
  ],
  [
    "entrada fallida",
    { tipo: "entrada_fallida", ...quieta },
    "No pude confirmar que es usted.",
    "Intente otra vez. Su celular también le deja usar el PIN.",
    [["Intentar de nuevo", ENTRAR], ["Perdí o cambié de celular", ir("celular_perdido")]],
    "tropiezo",
    false,
  ],
  [
    "celular perdido",
    { tipo: "celular_perdido" },
    "Llame a IDC. Lo resolvemos con usted.",
    "Confirmamos que es usted, le quitamos la entrada al celular perdido y le enviamos un enlace para el nuevo.",
    [["Volver", ir("entrar")]],
    "orienta",
    false,
  ],
  [
    "cerrada por inactividad",
    { tipo: "sesion_cerrada", motivo: "inactividad", ...quieta },
    SEGURIDAD,
    "Pasaron 30 minutos sin uso.",
    CON_CARA,
    "reposo",
    false,
  ],
  [
    "cerrada por inactividad con la lectura apagada",
    { tipo: "sesion_cerrada", motivo: "inactividad", leyendo: false, ...quieta },
    SEGURIDAD,
    "Pasaron 30 minutos sin uso.",
    CON_CARA,
    "reposo",
    false,
  ],
  [
    "cerrada por inactividad y leyendo",
    { tipo: "sesion_cerrada", motivo: "inactividad", leyendo: true, ...quieta },
    SEGURIDAD,
    "Pasaron 30 minutos sin uso. Vigía sigue leyendo.",
    CON_CARA,
    "reposo",
    false,
  ],
  [
    "cerrada sin motivo",
    { tipo: "sesion_cerrada", ...quieta },
    SEGURIDAD,
    "Entre otra vez para seguir.",
    CON_CARA,
    "reposo",
    false,
  ],
  [
    "equipo que no sirve",
    { tipo: "equipo_no_sirve" },
    "Este celular no puede guardar su llave.",
    "Actualícelo o abra el enlace en otro equipo. Mientras no se registre, el enlace sigue sirviendo hasta que venza.",
    [["Probar otra vez", ir("primera")]],
    "orienta",
    false,
  ],
  [
    "sin conexión",
    { tipo: "sin_conexion", ...quieta },
    "No tengo conexión.",
    "Revise su internet. Nada se perdió.",
    [["Intentar de nuevo", { tipo: "reintentar" }]],
    "orienta",
    false,
  ],
  ["paso a «Ahora»", { tipo: "dentro" }, "Es usted. Un momento.", null, [], "reposo", true],
  ["primera vez sin código", { tipo: "enlace_sin_codigo" }, "Abra otra vez el enlace que le envió IDC.", null, [["Ya tengo este celular registrado", { tipo: "ir", destino: "entrar" }]], "orienta", false],
  [
    "no responde",
    { tipo: "no_responde", ...quieta },
    NO_RESPONDE,
    "Espere un minuto y pruebe otra vez. Nada se perdió.",
    [["Intentar de nuevo", { tipo: "reintentar" }]],
    "orienta",
    false,
  ],
  [
    "ya registrado",
    { tipo: "ya_registrado", ...quieta },
    "Este celular ya está registrado.",
    "Entre con él. El enlace le sirve para registrar otro.",
    CON_CARA,
    "orienta",
    false,
  ],
  [
    "sin cliente",
    { tipo: "sin_cliente", ...quieta },
    "Su cuenta todavía no tiene acceso.",
    "Llame a IDC. Lo resolvemos con usted.",
    SALIR,
    "orienta",
    false,
  ],
  [
    "varios clientes",
    { tipo: "varios_clientes", ...quieta },
    "Su cuenta tiene varios clientes.",
    "Aquí todavía no se puede elegir uno. Llame a IDC.",
    SALIR,
    "orienta",
    false,
  ],
  [
    "registro incierto",
    { tipo: "registro_incierto", ...quieta },
    NO_RESPONDE,
    "No sé si este celular quedó registrado. Espere un minuto y pruebe a entrar. Si no puede, abra otra vez el enlace.",
    CON_CARA,
    "orienta",
    false,
  ],
];

describe("vista en un celular", () => {
  test.each(TABLA)("%s", (_, estado, titulo, texto, botones, tono, recogida) => {
    const vista = calcularVista(estado, "celular");

    expect(vista.titulo).toBe(titulo);
    expect(vista.texto).toBe(texto);
    expect(vista.botones.map((b) => [b.nombre, b.accion])).toEqual(botones);
    expect([vista.tono, vista.recogida, vista.esperando]).toEqual([tono, recogida, false]);
  });

  const CON_ESPERA = TABLA.map(([, estado]) => estado).filter((estado) => "esperando" in estado);

  test.each(CON_ESPERA)("$tipo esperando conserva textos, botones y tono", (estado) => {
    const antes = calcularVista(estado, "celular");
    const durante = calcularVista({ ...estado, esperando: true }, "celular");

    expect(durante).toEqual({ ...antes, esperando: true });
  });
});

describe("registro sin respuesta segura", () => {
  test.each(["celular", "computador"] as const)("en %s nunca dice «Nada se perdió» y solo ofrece entrar", (equipo) => {
    for (const esperando of [false, true]) {
      const vista = calcularVista({ tipo: "registro_incierto", esperando }, equipo);

      expect(JSON.stringify(vista)).not.toMatch(/nada se perdió/i);
      expect(vista.botones.map((b) => b.accion)).toEqual([{ tipo: "entrar" }]);
    }
  });
});

describe("sin código en la dirección", () => {
  test("no dice que el enlace no sirve, y deja ir a entrar", () => {
    const vista = calcularVista({ tipo: "enlace_sin_codigo" }, "computador");

    expect(JSON.stringify(vista)).not.toMatch(/no sirve/i);
    expect(vista.botones.map((b) => b.nombre)).toEqual(["Ya tengo este equipo registrado"]);
  });
});

describe("texto oculto de la espera", () => {
  const AVISO = "Esperando a su equipo.";

  test.each(TABLA.map(([, estado]) => estado).filter((e) => "esperando" in e))(
    "$tipo lo dice solo con la ventana del sistema abierta",
    (estado) => {
      const aviso = (mas: object) => calcularVista({ ...estado, ...mas } as EstadoEntrada, "celular").aviso;

      expect(aviso({ esperando: true, ventanaAbierta: true })).toBe(AVISO);
      expect(aviso({ esperando: true })).toBeNull();
      expect(aviso({ esperando: false, ventanaAbierta: true })).toBeNull();
    },
  );
});
