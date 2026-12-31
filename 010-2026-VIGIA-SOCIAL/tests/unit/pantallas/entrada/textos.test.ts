/** E5: en un computador se dice «equipo» donde el texto habla de este aparato, y solo ahí. */
import { describe, expect, test } from "vitest";
import { elegirEscenario, VARIANTES } from "@/app/vitrina/entrada/escenarios.ficticio";
import type { EstadoEntrada } from "@/pantallas/entrada/contrato";
import { calcularVista } from "@/pantallas/entrada/vista";

const quieta = { esperando: false } as const;

function textoDe(estado: EstadoEntrada) {
  const { titulo, texto, botones } = calcularVista(estado, "computador");
  return [titulo, texto, botones.map((b) => b.nombre)];
}

const PERDIDO = "Perdí o cambié de celular";

const COMPUTADOR: readonly (readonly [EstadoEntrada, string, string | null, readonly string[]])[] = [
  [
    { tipo: "primera", ...quieta },
    "Hola. Soy Vigía. Cuido lo que dicen de usted.",
    "Para entrar solo necesita su cara, su huella o la contraseña de este equipo.",
    ["Registrar este equipo", "¿Qué guarda Vigía?"],
  ],
  [
    { tipo: "que_guarda", ...quieta },
    "Su cara y su huella no salen de su equipo.",
    "Vigía guarda una llave para abrirle. No recibe ninguna foto ni huella.",
    ["Registrar este equipo", "Volver"],
  ],
  [
    { tipo: "registrado", ...quieta },
    "Listo. Este equipo ya abre Vigía.",
    "Registre otro equipo por si pierde este. Pídale a IDC el enlace.",
    ["Entrar"],
  ],
  [
    { tipo: "registro_fallido", ...quieta },
    "No se registró el equipo.",
    "No pasó nada. Puede intentarlo de nuevo con el mismo enlace.",
    ["Intentar de nuevo"],
  ],
  [
    { tipo: "enlace_no_sirve" },
    "Este enlace ya no sirve.",
    "Dura 30 minutos y se usa una sola vez. Pídale a IDC uno nuevo.",
    ["Ya tengo este equipo registrado"],
  ],
  [
    { tipo: "entrar", ...quieta },
    "Soy Vigía. Cuido lo que dicen de usted.",
    null,
    ["Entrar con este equipo", "Perdí mi celular"],
  ],
  [
    { tipo: "entrada_fallida", ...quieta },
    "No pude confirmar que es usted.",
    "Intente otra vez. Su equipo también le deja usar el PIN o su contraseña.",
    ["Intentar de nuevo", PERDIDO],
  ],
  [
    { tipo: "sesion_cerrada", ...quieta },
    "Cerré la sesión por seguridad.",
    "Entre otra vez para seguir.",
    ["Entrar con este equipo"],
  ],
  [
    { tipo: "celular_perdido" },
    "Llame a IDC. Lo resolvemos con usted.",
    "Confirmamos que es usted, le quitamos la entrada al celular perdido y le enviamos un enlace para el nuevo.",
    ["Volver"],
  ],
  [
    { tipo: "equipo_no_sirve" },
    "Este equipo no puede guardar su llave.",
    "Actualícelo o abra el enlace en otro equipo. Mientras no se registre, el enlace sigue sirviendo hasta que venza.",
    ["Probar otra vez"],
  ],
  [{ tipo: "enlace_sin_codigo" }, "Abra otra vez el enlace que le envió IDC.", null, ["Ya tengo este equipo registrado"]],
  [
    { tipo: "no_responde", ...quieta },
    "Vigía no responde en este momento.",
    "Espere un minuto y pruebe otra vez. Nada se perdió.",
    ["Intentar de nuevo"],
  ],
  [
    { tipo: "ya_registrado", ...quieta },
    "Este equipo ya está registrado.",
    "Entre con él. El enlace le sirve para registrar otro.",
    ["Entrar con este equipo"],
  ],
  [
    { tipo: "sin_cliente", ...quieta },
    "Su cuenta todavía no tiene acceso.",
    "Llame a IDC. Lo resolvemos con usted.",
    ["Salir"],
  ],
  [
    { tipo: "varios_clientes", ...quieta },
    "Su cuenta tiene varios clientes.",
    "Aquí todavía no se puede elegir uno. Llame a IDC.",
    ["Salir"],
  ],
  [
    { tipo: "registro_incierto", ...quieta },
    "Vigía no responde en este momento.",
    "No sé si este equipo quedó registrado. Espere un minuto y pruebe a entrar. Si no puede, abra otra vez el enlace.",
    ["Entrar con este equipo"],
  ],
];

describe("textos en un computador", () => {
  test.each(COMPUTADOR)("$tipo", (estado, titulo, texto, botones) => {
    expect(textoDe(estado)).toEqual([titulo, texto, botones]);
  });

  test.each(COMPUTADOR)("$tipo no dice «este celular» ni «su celular»", (estado) => {
    expect(JSON.stringify(textoDe(estado))).not.toMatch(/este celular|su celular/i);
  });
});

describe("lo que solo vale en un celular", () => {
  const todo = (equipo: "celular" | "computador") =>
    VARIANTES.map(({ parametros }) => calcularVista(elegirEscenario(parametros).estado, equipo));

  test.each(["Sin claves", "Entrar con mi cara o huella"])("ninguna pantalla de computador dice «%s»", (frase) => {
    expect(JSON.stringify(todo("computador"))).not.toContain(frase);
    expect(JSON.stringify(todo("celular"))).toContain(frase);
  });

  test.each(["celular", "computador"] as const)("ningún texto de %s dice «solo sirve con»", (equipo) => {
    expect(JSON.stringify(todo(equipo))).not.toContain("solo sirve con");
  });

  test("en el celular siguen los textos aprobados", () => {
    const primera = calcularVista({ tipo: "primera", ...quieta }, "celular");
    const entrar = calcularVista({ tipo: "entrar", ...quieta }, "celular");

    expect(primera.texto).toBe("Para entrar solo necesita su cara o su huella. Sin claves.");
    expect(entrar.botones[0].nombre).toBe("Entrar con mi cara o huella");
  });
});
