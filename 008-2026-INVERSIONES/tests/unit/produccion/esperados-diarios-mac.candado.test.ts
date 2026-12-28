// Candado estático de scripts/esperados-diarios-mac.sh (el puente diario de recalcular-esperados, INV-SPEC-23 / D-043). El comportamiento lo prueba
// esperados-diarios-mac.test.ts; aquí se revisa el TEXTO del script, para que ningún cambio futuro meta de contrabando lo que Jelk no autorizó:
// otro comando remoto, argumentos en la cadena remota, la opción de aplicar fuera de su función, un volcado de lo remoto o del correo al log, escrituras
// fuera de su carpeta, launchctl/Telegram, source/eval, curl/npx/node, un segundo ssh. Cada regla tiene su control negativo (el texto real con UNA violación
// inyectada: si la regla deja de morder, la prueba se pone en rojo) y trece MUTANTES del texto real (siete del F3 y seis de la revisión F5b), que se escriben a un temporal y se corren contra los
// falsos: cada uno debe morir por una regla estática o por el comportamiento. Mismo patrón de series-diarias-mac.candado.test.ts.
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { carpetaTemporal, leer008, ruta008 } from "./falsos";
import { CON_CAMBIOS, FALSOS_SERIES, FLUJO_OK, SIN_CAMBIOS, correr, preparar, salidaAplicar, salidaSeco, salidas, ssh, sobre, textoLog, type Prueba } from "./esperados-diarios-apoyo";

vi.setConfig({ testTimeout: 60_000 });

const ARCHIVO = "scripts/esperados-diarios-mac.sh";
const MAX_LINEAS_FUNCION = 50;
const OPCIONES_SSH = /^(BatchMode=yes|ConnectTimeout=\d+|ServerAliveInterval=\d+|ServerAliveCountMax=\d+|ForwardAgent=no|ClearAllForwardings=yes|StrictHostKeyChecking=yes|IdentitiesOnly=yes|IdentityAgent=none|ControlPath=none)$/;
// F5b (seguridad B1): la identidad y el multiplexado van fijos en la línea de ssh; no dependen de ~/.ssh/config ni del agente.
const OPCIONES_SSH_OBLIGATORIAS = ["BatchMode=yes", "ConnectTimeout=20", "ServerAliveInterval=30", "ServerAliveCountMax=4", "ForwardAgent=no", "ClearAllForwardings=yes", "StrictHostKeyChecking=yes", "IdentitiesOnly=yes", "IdentityAgent=none", "ControlPath=none"];
const LINEA_RE_DESTINO = "readonly RE_DESTINO='^([A-Za-z0-9_.][A-Za-z0-9_.-]*@)?[A-Za-z0-9_.:][A-Za-z0-9_.:-]*$'";
// Los comandos de carga que NO son recalcular-esperados (importar-series incluido: la llave de las series no se mezcla con esta).
const OTROS_COMANDOS_CARGA =
  /\b(importar-series|importar-trii|registrar-escision|lote-escision|construir-lotes|importar-plan|registrar-fondo|importar-certificacion|importar-valores-fondo|importar-precios|conciliar-certificacion|corregir-corte-certificacion|registrar-movimiento-fondo|importar-decretos|registrar-rendimientos-fondo|registrar-comision-dividendos|deshacer-comision-dividendos|exportar-hechos-ia|importar-historia|importar-catalogo)\b/;
const LINEA_REMOTO = /^remoto="\$CFG_RAIZ\/repo\/008-2026-INVERSIONES\/scripts\/cargar-prod\.sh recalcular-esperados"$/;
const LINEA_APLICAR = /^if \[ "\$fase" = "aplicar" \]; then printf '%s\\n' --aplicar; fi$/;
// Dónde puede escribir el script: su temporal, su estado, su log, su candado.
const DESTINO_PERMITIDO = /^"?(\$TMP\b|\$LOG|\$CANDADO|\$CFG_ESTADO|\$ESTADO_ARCHIVO|\$nuevo|\$viejo|\$\(dirname "\$CFG_LOG"\)|\/dev\/null)/;
const FUNCIONES_CON_CORREO = new Set(["asignar_clave", "validar_configuracion", "armar_sobre"]);

type Linea = { n: number; t: string; fn: string };

/** Líneas de código: se unen las continuaciones («\»), se descartan comentarios y vacías, y cada una lleva la función en la que está. */
function codigo(texto: string): Linea[] {
  const salida: Linea[] = [];
  let acumulada = "";
  let desde = 0;
  let fn = "";
  texto.split("\n").forEach((cruda, i) => {
    const abre = /^([a-z_][a-z0-9_]*)\(\)\s*\{\s*$/.exec(cruda);
    if (abre && fn === "") fn = abre[1]!;
    const linea = cruda.trim();
    const cierra = cruda === "}";
    if (acumulada === "") desde = i + 1;
    if (!(acumulada === "" && (linea === "" || linea.startsWith("#")))) {
      if (linea.endsWith("\\")) acumulada += `${linea.slice(0, -1).trim()} `;
      else {
        salida.push({ n: desde, t: `${acumulada}${linea}`.trim(), fn });
        acumulada = "";
      }
    }
    if (cierra) fn = "";
  });
  return salida;
}

/** Lo que una línea escribe: destinos de `>` y `>>`, de mkdir, de mv (el último) y de rm. */
function destinos(t: string): string[] {
  const salida: string[] = [];
  for (const m of t.matchAll(/>>?\s*("[^"]*"|[^\s;|&)<>]+)/g)) salida.push(m[1]!);
  const corta = (despues: string) => despues.replace(/\s*(\|\||&&|2>|;).*$/, "");
  const mkdir = /\bmkdir\s+(?:-p\s+)?(.*)$/.exec(t);
  if (mkdir) salida.push(corta(mkdir[1]!));
  const mv = /\bmv\s+(?:-f\s+)?(.*)$/.exec(t);
  if (mv) salida.push([...corta(mv[1]!).matchAll(/"[^"]*"|\S+/g)].map((x) => x[0]).at(-1) ?? "");
  const rm = /\brm\s+(?:-[rf]+\s+)?(.*)$/.exec(t);
  if (rm) salida.push(corta(rm[1]!));
  return salida;
}

function revisar(texto: string): string[] {
  const reglas = new Set<string>();
  const lineas = codigo(texto);
  const marcar = (regla: string, cond: boolean) => cond && reglas.add(regla);
  for (const { t, fn } of lineas) {
    marcar("sin-launchd", /\blaunchctl\b|\bosascript\b|LaunchAgents|LaunchDaemons/.test(t));
    marcar("sin-telegram", /\btg\.sh\b|telegram/i.test(t));
    marcar("sin-source-ni-eval", /(^|[;&|({]\s*|\s)(source|eval)\s/.test(t) || /^\.\s+\S/.test(t));
    marcar("sin-secretos", /\btoken\b|\bpassw|\bsecret|BEGIN [A-Z ]*PRIVATE|ssh-(rsa|ed25519)|\b\d{6,}:[A-Za-z0-9_-]{20,}|\bghp_/i.test(t));
    marcar("sin-datos-del-vps", /\b\d{1,3}(\.\d{1,3}){3}\b|\bpi-vps\b|\/Users\/|\/root\b/.test(t));
    marcar("sin-ruta-absoluta-de-herramienta", /\/usr\/(local\/)?bin\/(ssh|curl|npx|node)\b|\/opt\/homebrew/.test(t));
    marcar("sin-cambiar-el-path", /(^|[\s;])(export\s+)?PATH=/.test(t));
    marcar("sin-sleep", /(^|[\s;|&(])sleep\s/.test(t));
    marcar("sin-segundo-plano", /(^|[^&>|])&\s*$/.test(t) || /(^|[\s;|&(])(wait|nohup|disown|coproc)\b/.test(t));
    marcar("sin-curl-npx-node", /(^|[\s;|&(])(curl|wget|npx|npm|node|tsx)\s/.test(t));
    marcar("sin-otro-comando-de-carga", OTROS_COMANDOS_CARGA.test(t));
    marcar("sin-otros-escritores", /(^|[\s;|&(])(cp|tee|touch|ln|chmod|chown|install|dd)\s/.test(t));
    // La cadena remota: una sola línea exacta, sin parámetros posicionales ni «$@».
    if (/cargar-prod\.sh/.test(t)) marcar("cargar-prod-solo-recalcular-esperados", !LINEA_REMOTO.test(t));
    marcar("recalcular-esperados-fuera-de-la-cadena", /recalcular-esperados/.test(t) && !LINEA_REMOTO.test(t));
    marcar("cadena-remota-con-parametros", /\bremoto\b/.test(t) && /\$[@*0-9]|\$\{[@*0-9]/.test(t));
    // El correo y lo privado: solo en la validación y en el escritor de la cabecera; jamás al log.
    if (/CFG_EMAIL/.test(t)) {
      marcar("correo-fuera-de-lugar", fn === "" ? t !== 'CFG_EMAIL=""' : !FUNCIONES_CON_CORREO.has(fn) || (fn === "armar_sobre" && !/^printf '%s\\n%s\\n' --email "\$CFG_EMAIL"$/.test(t)));
    }
    marcar("log-con-valores-privados", /^(info|aviso|fallo|registrar|salir_uso)\b.*(CFG_|\$TMP|ssh\.(out|err)|\$HOME|\$archivo|\$remoto)/.test(t));
    // Lo remoto (ssh.out y ssh.err) solo se lee en tres lugares y nunca llega al log.
    if (/ssh\.(out|err)/.test(t)) {
      const permitida =
        /^ssh -o BatchMode=yes .* >"\$TMP\/ssh\.out" 2>"\$TMP\/ssh\.err" \|\| rc=\$\?$/.test(t) ||
        t === 'codigo="$(codigo_remoto "$TMP/ssh.err")"' ||
        t === 'cont="$(head -c "$MAX_LEIDO" "$TMP/ssh.out"; printf x)"';
      marcar("volcado-de-lo-remoto", !permitida);
    }
    marcar("log-escrito-fuera-de-registrar", /\$LOG"?\s*$|>>\s*"\$LOG"/.test(t) && />>/.test(t) && fn !== "registrar");
    if (/\bmktemp\b/.test(t)) marcar("escritura-fuera-de-lo-permitido", t !== 'TMP="$(mktemp -d "${TMPDIR:-/tmp}/esperados-diarios.XXXXXX")" || salir_uso "no se pudo crear el temporal"');
    else marcar("escritura-fuera-de-lo-permitido", destinos(t).some((d) => !DESTINO_PERMITIDO.test(d)));
  }
  // La opción de aplicar vive en UNA línea de UNA función (armar_sobre), condicionada a la fase «aplicar».
  const aplicar = lineas.filter(({ t }) => /--aplicar/.test(t) && !t.startsWith("readonly RE_ENSAYO="));
  marcar("aplicar-fuera-de-su-funcion", aplicar.length !== 1 || !LINEA_APLICAR.test(aplicar[0]!.t) || aplicar[0]!.fn !== "armar_sobre");
  // Una sola llamada a ssh, dentro de llamar_ssh, con opciones en lista blanca y «--» antes del destino.
  const llamadasSsh = lineas.filter(({ t }) => /(^|[\s;|&(])ssh\s/.test(t));
  marcar("una-sola-llamada-a-ssh", llamadasSsh.length !== 1 || llamadasSsh[0]!.fn !== "llamar_ssh");
  for (const { t } of llamadasSsh) {
    const fichas = t.split(/\s+/);
    const dentro = fichas.slice(fichas.indexOf("ssh") + 1);
    const opciones = dentro.flatMap((f, i) => (dentro[i - 1] === "-o" ? [f] : []));
    marcar("ssh-opcion-fuera-de-lista", opciones.some((o) => !OPCIONES_SSH.test(o)));
    marcar("ssh-opcion-fuera-de-lista", dentro.some((f, i) => f.startsWith("-") && f !== "-o" && f !== "--" && dentro[i - 1] !== "-o"));
    marcar("ssh-sin-opciones-obligatorias", OPCIONES_SSH_OBLIGATORIAS.some((o) => !opciones.includes(o)));
    marcar("ssh-sin-doble-guion-antes-del-destino", !/\s--\s+"\$CFG_DESTINO"\s+"\$remoto"\s/.test(` ${t}`));
  }
  // El aplicar solo después de la guarda del seco limpio, que es exactamente esta línea.
  const flujo = lineas.filter(({ fn }) => fn === "correr_flujo").map(({ t }) => t);
  const guarda = flujo.indexOf("if ! evaluar_seco; then");
  const llamadaAplicar = lineas.filter(({ t }) => /\bfase_aplicar\s+"/.test(t));
  marcar("guarda-del-seco-limpio-rota", guarda === -1 || flujo.indexOf('fase_aplicar "$nuevos" "$versiones" "$anulados" || return 0') <= guarda || llamadaAplicar.length !== 1);
  // limpiar borra el temporal.
  marcar("limpiar-no-borra-el-temporal", !lineas.some(({ t, fn }) => fn === "limpiar" && /rm -rf "\$TMP"/.test(t)));
  // F5b: los controles de seguridad que la revisión encontró sin candado (cada uno tiene su mutante más abajo).
  marcar("conf-sin-rechazo-de-enlace", !lineas.some(({ t, fn }) => fn === "leer_configuracion" && /\[ -L "\$archivo" \]/.test(t)));
  marcar("carpeta-conf-sin-mascara-de-grupo-y-otros", !lineas.some(({ t, fn }) => fn === "comprobar_carpeta_conf" && /8#022/.test(t) && /salir_uso/.test(t)));
  marcar(
    "aritmetica-sin-10#",
    lineas.some(({ t, fn }) => (fn === "leer_salida" || fn === "validar_topes" || fn === "validar_tope") && /\$\(\((?!\s*10#)[^)]*(BASH_REMATCH|CFG_TOPE|\$valor)/.test(t)),
  );
  marcar("salida-remota-sin-tope-de-bytes", !lineas.some(({ t, fn }) => fn === "leer_salida" && /head -c "\$MAX_LEIDO" "\$TMP\/ssh\.out"/.test(t)) || !lineas.some(({ t }) => t === "readonly MAX_LEIDO=4096"));
  marcar("limpiar-borra-el-candado-sin-mirar-el-pid", lineas.some(({ t, fn }) => fn === "limpiar" && /rm -rf "\$CANDADO"/.test(t) && !/^if \[ "\$pid" = "\$\$" \]; then /.test(t)) || !lineas.some(({ t, fn }) => fn === "limpiar" && /rm -rf "\$CANDADO"/.test(t)));
  marcar("destino-ssh-aflojado", !lineas.some(({ t }) => t === LINEA_RE_DESTINO));
  // Solo se ejecuta con /bin/bash, estricto y con umask 077 antes de escribir.
  marcar("sin-shebang-bin-bash", !texto.startsWith("#!/bin/bash\n"));
  marcar("sin-set-estricto", !lineas.some(({ t }) => t === "set -euo pipefail"));
  const umask = lineas.findIndex(({ t }) => t === "umask 077");
  const primeraEscritura = lineas.findIndex(({ t }) => /(^|[\s;|&(])(mkdir|mktemp|touch|mv|cp|tee)\s/.test(t) || />>?\s*["$]/.test(t));
  marcar("sin-umask-077-antes-de-escribir", umask === -1 || (primeraEscritura !== -1 && primeraEscritura < umask));
  return [...reglas].sort();
}

/** Largo en líneas de cada función `nombre() {` … `}` en la columna cero. */
function funciones(texto: string): Array<{ nombre: string; lineas: number }> {
  const salida: Array<{ nombre: string; lineas: number }> = [];
  let actual: { nombre: string; desde: number } | null = null;
  texto.split("\n").forEach((l, i) => {
    const m = /^([a-z_][a-z0-9_]*)\(\)\s*\{\s*$/.exec(l);
    if (m && actual === null) actual = { nombre: m[1]!, desde: i };
    else if (l === "}" && actual !== null) {
      salida.push({ nombre: actual.nombre, lineas: i - actual.desde + 1 });
      actual = null;
    }
  });
  return salida;
}

/** Reemplaza `de` por `a` en el texto real; falla si `de` no aparece exactamente una vez (si el script cambia, el mutante no puede quedar sin efecto). */
function cambiar(texto: string, de: string, a: string): string {
  expect(texto.split(de).length - 1, `el texto a mutar debe aparecer una vez: ${de}`).toBe(1);
  return texto.replace(de, () => a);
}

const REAL = leer008(ARCHIVO);

describe("esperados-diarios-mac.sh · candado estático del texto", () => {
  it("el script cumple todas las reglas (ninguna violación)", () => {
    expect(revisar(REAL)).toEqual([]);
  });

  it("tiene el bit de ejecución (launchd lo corre por su ruta)", () => {
    expect(statSync(ruta008(ARCHIVO)).mode & 0o111).toBe(0o111);
  });

  it("cada función mide menos de 50 líneas", () => {
    const fs = funciones(REAL);
    expect(fs.length).toBeGreaterThan(20);
    for (const f of fs) expect(f.lineas, f.nombre).toBeLessThan(MAX_LINEAS_FUNCION);
  });

  it("la cadena remota es una sola línea con recalcular-esperados: única mención de cargar-prod y del comando", () => {
    const menciones = codigo(REAL).filter(({ t }) => /cargar-prod\.sh/.test(t));
    expect(menciones).toHaveLength(1);
    expect(menciones[0]!.t).toMatch(LINEA_REMOTO);
    expect(codigo(REAL).filter(({ t }) => /recalcular-esperados/.test(t))).toHaveLength(1);
    expect(codigo(REAL).filter(({ t }) => OTROS_COMANDOS_CARGA.test(t))).toEqual([]);
  });

  it("la cabecera del sobre la arma armar-sobre.sh con un temporal (nunca /dev/null ni un archivo del repo) y el aplicar vive solo en armar_sobre", () => {
    const llamadasArmar = codigo(REAL).filter(({ t }) => t.startsWith('"$DIR_008/scripts/armar-sobre.sh"'));
    expect(llamadasArmar).toHaveLength(1);
    expect(llamadasArmar[0]!.t).toMatch(/^"\$DIR_008\/scripts\/armar-sobre\.sh" "\$TMP\/cabecera" >"\$TMP\/sobre" 2>"\$TMP\/armar\.err" \|\| rc=\$\?$/);
    expect(codigo(REAL).filter(({ t }) => /--aplicar/.test(t) && !t.startsWith("readonly RE_ENSAYO=")).map(({ fn }) => fn)).toEqual(["armar_sobre"]);
  });

  it("solo lee la configuración de INV_ESPERADOS_CONF (no de las claves de series)", () => {
    expect(REAL).toContain("INV_ESPERADOS_CONF");
    expect(REAL).not.toMatch(/INV_SERIES_/);
  });
});

describe("controles del candado de esperados-diarios-mac.sh (el texto real con UNA violación inyectada: si dejan de morder, el candado no sirve)", () => {
  it("el texto real, sin tocar, pasa limpio", () => {
    expect(revisar(REAL)).toEqual([]);
  });

  const anadidos: Array<[string, string, string]> = [
    ["launchctl", "launchctl kickstart gui/501/com.ejemplo", "sin-launchd"],
    ["osascript", "osascript -e 'display notification \"x\"'", "sin-launchd"],
    ["LaunchAgents", 'cp "$p" "$HOME/Library/LaunchAgents/x.plist"', "sin-launchd"],
    ["tg.sh", '"$HOME/bin/tg.sh" "aviso"', "sin-telegram"],
    ["api.telegram.org", 'x="https://api.telegram.org/botX/sendMessage"', "sin-telegram"],
    ["source", 'source "$conf"', "sin-source-ni-eval"],
    ["punto", '. "$conf"', "sin-source-ni-eval"],
    ["eval", 'eval "$linea"', "sin-source-ni-eval"],
    ["curl", 'curl -fsS "https://ejemplo.invalid/x"', "sin-curl-npx-node"],
    ["npx", "npx --no-install tsx x.ts", "sin-curl-npx-node"],
    ["node", "node --version", "sin-curl-npx-node"],
    ["un segundo ssh", 'ssh -o BatchMode=yes -- "$CFG_DESTINO" true', "una-sola-llamada-a-ssh"],
    ["importar-series", 'x="importar-series"', "sin-otro-comando-de-carga"],
    ["importar-trii", 'x="importar-trii"', "sin-otro-comando-de-carga"],
    ["otra mención de cargar-prod", 'otro="$CFG_RAIZ/scripts/cargar-prod.sh importar-series"', "cargar-prod-solo-recalcular-esperados"],
    ["cargar-prod sin comando", 'otro="$CFG_RAIZ/scripts/cargar-prod.sh"', "cargar-prod-solo-recalcular-esperados"],
    ["recalcular-esperados fuera de la cadena", 'x="recalcular-esperados"', "recalcular-esperados-fuera-de-la-cadena"],
    ["parámetros posicionales en la cadena", 'remoto="$remoto $1"', "cadena-remota-con-parametros"],
    ["«$@» en la cadena", 'remoto="$remoto $@"', "cadena-remota-con-parametros"],
    ["el correo en el log", 'info "correo $CFG_EMAIL"', "log-con-valores-privados"],
    ["el destino en el log", 'aviso "destino $CFG_DESTINO"', "log-con-valores-privados"],
    ["la raíz del VPS en el log", 'fallo "raiz $CFG_RAIZ"', "log-con-valores-privados"],
    ["una línea cruda de lo remoto en el log", 'info "$(head -n 1 "$TMP/ssh.err")"', "log-con-valores-privados"],
    ["el correo fuera de la validación", 'echo "$CFG_EMAIL"', "correo-fuera-de-lugar"],
    ["volcar lo remoto", 'cat "$TMP/ssh.out"', "volcado-de-lo-remoto"],
    ["volcar lo remoto al log", 'cat "$TMP/ssh.err" >>"$LOG"', "volcado-de-lo-remoto"],
    ["escribir en el log fuera de registrar", 'printf x >>"$LOG"', "log-escrito-fuera-de-registrar"],
    ["la opción de aplicar en otra parte", "printf '%s\\n' --aplicar", "aplicar-fuera-de-su-funcion"],
    ["escribir en /etc", "echo x >/etc/ejemplo", "escritura-fuera-de-lo-permitido"],
    ["escribir en HOME", 'echo x >>"$HOME/.bashrc"', "escritura-fuera-de-lo-permitido"],
    ["mkdir fuera", "mkdir -p /tmp/ajeno", "escritura-fuera-de-lo-permitido"],
    ["mv fuera", 'mv "$TMP/a" "$HOME/b"', "escritura-fuera-de-lo-permitido"],
    ["rm fuera", 'rm -rf "$HOME/x"', "escritura-fuera-de-lo-permitido"],
    ["cp", "cp a b", "sin-otros-escritores"],
    ["touch", "touch /tmp/x", "sin-otros-escritores"],
    ["tee", "echo x | tee y", "sin-otros-escritores"],
    ["IPv4", "destino=192.168.10.20", "sin-datos-del-vps"],
    ["ruta del dueño", "cd /Users/alguien/x", "sin-datos-del-vps"],
    ["un secreto", 'T="$token"', "sin-secretos"],
    ["ssh absoluto", "/usr/bin/ssh d true", "sin-ruta-absoluta-de-herramienta"],
    ["PATH=", 'PATH="/x:$PATH"', "sin-cambiar-el-path"],
    ["sleep", "sleep 30", "sin-sleep"],
    ["segundo plano con &", "true &", "sin-segundo-plano"],
    ["wait", "wait", "sin-segundo-plano"],
  ];
  for (const [nombre, linea, regla] of anadidos) {
    it(`detecta ${nombre} (${regla})`, () => {
      expect(revisar(`${REAL}${linea}\n`)).toContain(regla);
    });
  }

  const cambios: Array<[string, (t: string) => string, string]> = [
    ["ssh sin «--» antes del destino", (t) => cambiar(t, '-- "$CFG_DESTINO" "$remoto"', '"$CFG_DESTINO" "$remoto"'), "ssh-sin-doble-guion-antes-del-destino"],
    ["ssh con StrictHostKeyChecking=no", (t) => cambiar(t, "StrictHostKeyChecking=yes", "StrictHostKeyChecking=no"), "ssh-opcion-fuera-de-lista"],
    ["ssh sin BatchMode=yes", (t) => cambiar(t, "-o BatchMode=yes ", ""), "ssh-sin-opciones-obligatorias"],
    ["ssh sin ServerAliveInterval", (t) => cambiar(t, "-o ServerAliveInterval=30 ", ""), "ssh-sin-opciones-obligatorias"],
    ["ssh -A", (t) => cambiar(t, "ssh -o BatchMode=yes", "ssh -A -o BatchMode=yes"), "ssh-opcion-fuera-de-lista"],
    ["ssh -i", (t) => cambiar(t, "ssh -o BatchMode=yes", 'ssh -i "$k" -o BatchMode=yes'), "ssh-opcion-fuera-de-lista"],
    ["ssh -o ProxyCommand", (t) => cambiar(t, "ssh -o BatchMode=yes", "ssh -o ProxyCommand=x -o BatchMode=yes"), "ssh-opcion-fuera-de-lista"],
    ["shebang distinto", (t) => cambiar(t, "#!/bin/bash\n", "#!/usr/bin/env bash\n"), "sin-shebang-bin-bash"],
    ["sin set -euo pipefail", (t) => cambiar(t, "set -euo pipefail\n", "set -eu\n"), "sin-set-estricto"],
    ["sin umask 077", (t) => cambiar(t, "umask 077\n", ""), "sin-umask-077-antes-de-escribir"],
    ["umask después de la primera escritura", (t) => cambiar(cambiar(t, "umask 077\n", ""), "readonly MAX_LOG_BYTES=1048576", 'mkdir -p "$TMP"\numask 077\nreadonly MAX_LOG_BYTES=1048576'), "sin-umask-077-antes-de-escribir"],
    ["la guarda del seco limpio alterada", (t) => cambiar(t, "if ! evaluar_seco; then", "if ! evaluar_seco && false; then"), "guarda-del-seco-limpio-rota"],
    ["limpiar sin borrar el temporal", (t) => cambiar(t, '[ -z "$TMP" ] || rm -rf "$TMP" || true', '[ -z "$TMP" ] || true'), "limpiar-no-borra-el-temporal"],
    ["la opción de aplicar sin condición", (t) => cambiar(t, `if [ "$fase" = "aplicar" ]; then printf '%s\\n' --aplicar; fi`, `printf '%s\\n' --aplicar`), "aplicar-fuera-de-su-funcion"],
    ["el correo en otra función", (t) => cambiar(t, 'info "idempotente: sin_cambios=$N_SIN_CAMBIOS"', 'info "idempotente: sin_cambios=$N_SIN_CAMBIOS $CFG_EMAIL"'), "correo-fuera-de-lugar"],
  ];
  for (const [nombre, f, regla] of cambios) {
    it(`detecta ${nombre} (${regla})`, () => {
      expect(revisar(f(REAL))).toContain(regla);
    });
  }

  it("no se deja engañar por comentarios: lo que está en un comentario no cuenta como violación", () => {
    expect(revisar(`${REAL}# no usa launchctl ni tg.sh ni sleep ni curl ni importar-series ni cp\n`)).toEqual([]);
  });

  it("funciones() mide: una función de 60 líneas se ve, una de 3 también", () => {
    const larga = `f() {\n${"  true\n".repeat(58)}}\ng() {\n  true\n}\n`;
    expect(funciones(larga)).toEqual([
      { nombre: "f", lineas: 60 },
      { nombre: "g", lineas: 3 },
    ]);
  });
});

// ---------------------------------------------------------------- mutantes del texto real

type Sonda = (ruta: string) => Promise<boolean>;
/** Cada sonda devuelve true si el script que corre cumple lo que el mutante rompe. Con el script real DEBEN dar true; con el mutante, false. */
const SONDAS: Record<string, Sonda> = {
  "no aplica un seco que trae anulados": async (ruta) => {
    const p = preparar({ env: salidas(salidaSeco({ ...CON_CAMBIOS, anulados: 1 }), salidaAplicar(CON_CAMBIOS), salidaSeco(SIN_CAMBIOS)) });
    const r = await correr(p.env, [], ruta);
    return r.status === 3 && ssh(p).length === 1;
  },
  "la cadena remota es la de recalcular-esperados": async (ruta) => {
    const p = preparar({ env: FLUJO_OK });
    await correr(p.env, [], ruta);
    return ssh(p).length === 3 && ssh(p).every((l) => l.at(-1)?.endsWith("scripts/cargar-prod.sh recalcular-esperados") === true);
  },
  "ssh exige la huella del servidor": async (ruta) => {
    const p = preparar({ env: FLUJO_OK });
    await correr(p.env, [], ruta);
    return ssh(p).length === 3 && ssh(p).every((l) => l.includes("StrictHostKeyChecking=yes"));
  },
  "no deja el temporal": async (ruta) => {
    const p = preparar({ env: FLUJO_OK });
    await correr(p.env, [], ruta);
    return readdirSync(p.tmp).length === 0;
  },
  "el stderr remoto no llega al log": async (ruta) => {
    const p = preparar({ env: { ...FLUJO_OK, FALSO_SSH_RC_1: "1", FALSO_SSH_ERR_1: "CANARIO-STDERR-REMOTO" } });
    await correr(p.env, [], ruta);
    return textoLog(p).length > 0 && !textoLog(p).includes("CANARIO");
  },
  "la cabecera del seco no lleva la opción de aplicar": async (ruta) => {
    const p = preparar({ env: FLUJO_OK });
    await correr(p.env, [], ruta);
    return !sobre(p, 1).toString("utf8").includes("--aplicar") && sobre(p, 2).toString("utf8").includes("--aplicar");
  },
};

/** Las seis sondas de la revisión F5b: cada una exige un control de seguridad que, sin su mutante, nadie vigilaba. */
const sondaSalidaDos = async (p: Prueba, ruta: string, extra: Record<string, string> = {}, args: string[] = []) => {
  const r = await correr({ ...p.env, ...extra }, args, ruta);
  return r.status === 2 && ssh(p).length === 0 ? r : null;
};
Object.assign(SONDAS, {
  "una configuración que es un enlace se rechaza como enlace": async (ruta: string) => {
    const p = preparar({ env: FLUJO_OK });
    const enlace = path.join(p.base, "enlace.conf");
    symlinkSync(p.rutaConf, enlace);
    const r = await sondaSalidaDos(p, ruta, { INV_ESPERADOS_CONF: enlace });
    return r !== null && /enlace/.test(r.stderr);
  },
  "la carpeta de la configuración escribible por el grupo se rechaza": async (ruta: string) => {
    const p = preparar({ env: FLUJO_OK });
    chmodSync(p.base, 0o770);
    try {
      return (await sondaSalidaDos(p, ruta)) !== null;
    } finally {
      chmodSync(p.base, 0o700);
    }
  },
  "los conteos con ceros a la izquierda se leen en decimal": async (ruta: string) => {
    const seco = "[esperados] origen=cli nuevos=08 versiones=000009 anulados=0 sin_cambios=0040 provisionales=007 revisar=00 codigo=OK\nEnsayo: no se escribió nada. Con --aplicar se escribirían 17 versiones de esperados.";
    const aplicado = { nuevos: 8, versiones: 9, anulados: 0, sinCambios: 40, provisionales: 7, revisar: 0 };
    const p = preparar({ env: salidas(seco, salidaAplicar(aplicado), salidaSeco(SIN_CAMBIOS)) });
    writeFileSync(p.rutaConf, `${readFileSync(p.rutaConf, "utf8")}INV_ESPERADOS_TOPE_NUEVOS=10\n`);
    const r = await correr(p.env, [], ruta);
    return r.status === 0 && ssh(p).length === 3;
  },
  "al salir no se borra el candado que otra corrida tomó (otro pid)": async (ruta: string) => {
    const p = preparar({ env: FLUJO_OK });
    const dir = path.join(p.base, "primero");
    mkdirSync(dir, { recursive: true });
    const candado = path.join(p.estado, "corrida.candado.d");
    writeFileSync(path.join(dir, "ssh"), `#!/bin/bash\nprintf '%s\\n' 424242 >"${candado}/pid"\nexec "${FALSOS_SERIES}/ssh" "$@"\n`);
    chmodSync(path.join(dir, "ssh"), 0o755);
    const r = await correr({ ...p.env, PATH: `${dir}:${p.env.PATH ?? ""}` }, [], ruta);
    return r.status === 0 && existsSync(candado) && readFileSync(path.join(candado, "pid"), "utf8").trim() === "424242";
  },
  "un destino que empieza por guion se rechaza antes de llamar a ssh": async (ruta: string) => {
    const p = preparar({ env: FLUJO_OK });
    writeFileSync(p.rutaConf, readFileSync(p.rutaConf, "utf8").replace("INV_SSH_DESTINO=vps-ficticio", "INV_SSH_DESTINO=-oProxyCommand"));
    return (await sondaSalidaDos(p, ruta)) !== null;
  },
});

type Mutante = { nombre: string; aplicar: (t: string) => string; regla: string; sonda?: keyof typeof SONDAS };
const MUTANTES: Mutante[] = [
  {
    nombre: "1. quitar la guarda del seco limpio antes de aplicar",
    aplicar: (t) => cambiar(t, "if ! evaluar_seco; then", "if ! evaluar_seco && false; then"),
    regla: "guarda-del-seco-limpio-rota",
    sonda: "no aplica un seco que trae anulados",
  },
  {
    nombre: "2. «recalcular-esperados» por «importar-series» en la cadena remota",
    aplicar: (t) => cambiar(t, 'scripts/cargar-prod.sh recalcular-esperados"', 'scripts/cargar-prod.sh importar-series"'),
    regla: "cargar-prod-solo-recalcular-esperados",
    sonda: "la cadena remota es la de recalcular-esperados",
  },
  {
    nombre: '3. añadir "$@" a la cadena remota',
    aplicar: (t) => cambiar(t, 'scripts/cargar-prod.sh recalcular-esperados"', 'scripts/cargar-prod.sh recalcular-esperados $@"'),
    regla: "cadena-remota-con-parametros",
  },
  {
    nombre: "4. quitar StrictHostKeyChecking=yes",
    aplicar: (t) => cambiar(t, " -o StrictHostKeyChecking=yes", ""),
    regla: "ssh-sin-opciones-obligatorias",
    sonda: "ssh exige la huella del servidor",
  },
  {
    nombre: "5. borrar el rm -rf del temporal en limpiar",
    aplicar: (t) => cambiar(t, '[ -z "$TMP" ] || rm -rf "$TMP" || true', '[ -z "$TMP" ] || true'),
    regla: "limpiar-no-borra-el-temporal",
    sonda: "no deja el temporal",
  },
  {
    nombre: "6. volcar el stderr remoto al log",
    aplicar: (t) => cambiar(t, '    codigo="$(codigo_remoto "$TMP/ssh.err")"\n', '    codigo="$(codigo_remoto "$TMP/ssh.err")"\n    cat "$TMP/ssh.err" >>"$LOG"\n'),
    regla: "volcado-de-lo-remoto",
    sonda: "el stderr remoto no llega al log",
  },
  {
    nombre: "7. la cabecera lleva --aplicar fuera de la fase aplicar",
    aplicar: (t) => cambiar(t, `if [ "$fase" = "aplicar" ]; then printf '%s\\n' --aplicar; fi`, `printf '%s\\n' --aplicar`),
    regla: "aplicar-fuera-de-su-funcion",
    sonda: "la cabecera del seco no lleva la opción de aplicar",
  },
  // ---- F5b (revisión de seguridad M3): un mutante por cada control que estaba sin prueba que lo mate.
  {
    nombre: "8. quitar el rechazo de la configuración que es un enlace (`[ -L \"$archivo\" ]`)",
    aplicar: (t) => cambiar(t, ' || [ -L "$archivo" ]', ""),
    regla: "conf-sin-rechazo-de-enlace",
    sonda: "una configuración que es un enlace se rechaza como enlace",
  },
  {
    nombre: "9. quitar la máscara 022 de la carpeta de la configuración",
    aplicar: (t) => cambiar(t, "[ $((8#$modo & 8#022)) -eq 0 ] || ", "true || "),
    regla: "carpeta-conf-sin-mascara-de-grupo-y-otros",
    sonda: "la carpeta de la configuración escribible por el grupo se rechaza",
  },
  {
    nombre: "10. quitar el prefijo 10# de un conteo (con ceros a la izquierda sería octal)",
    aplicar: (t) => cambiar(t, "N_NUEVOS=$((10#${BASH_REMATCH[1]}))", "N_NUEVOS=$((${BASH_REMATCH[1]}))"),
    regla: "aritmetica-sin-10#",
    sonda: "los conteos con ceros a la izquierda se leen en decimal",
  },
  {
    // Sin sonda de comportamiento: con o sin tope, una salida más larga que 4096 bytes no se acepta (la cola no vacía la rechaza); el tope solo acota lo que se lee en memoria.
    nombre: "11. quitar el tope de bytes de la lectura de la salida remota (head -c)",
    aplicar: (t) => cambiar(t, 'head -c "$MAX_LEIDO" "$TMP/ssh.out"', 'cat "$TMP/ssh.out"'),
    regla: "salida-remota-sin-tope-de-bytes",
  },
  {
    nombre: "12. limpiar borra el candado sin mirar de quién es el pid",
    aplicar: (t) => cambiar(t, 'if [ "$pid" = "$$" ]; then rm -rf "$CANDADO" || true; fi', 'rm -rf "$CANDADO" || true'),
    regla: "limpiar-borra-el-candado-sin-mirar-el-pid",
    sonda: "al salir no se borra el candado que otra corrida tomó (otro pid)",
  },
  {
    nombre: "13. aflojar RE_DESTINO: el primer carácter puede ser un guion (una opción de ssh)",
    aplicar: (t) => cambiar(t, "[A-Za-z0-9_.:][A-Za-z0-9_.:-]*$'", "[A-Za-z0-9_.:-][A-Za-z0-9_.:-]*$'"),
    regla: "destino-ssh-aflojado",
    sonda: "un destino que empieza por guion se rechaza antes de llamar a ssh",
  },
];

describe("esperados-diarios-mac.sh · las sondas de comportamiento aprueban el script real (control de los mutantes)", () => {
  for (const [nombre, sonda] of Object.entries(SONDAS)) {
    it(`sonda «${nombre}»: el script real la cumple`, async () => {
      expect(await sonda(ruta008(ARCHIVO))).toBe(true);
    });
  }
});

describe("esperados-diarios-mac.sh · mutantes del texto real: cada uno MUERE (por una regla estática y, si la hay, por una sonda de comportamiento)", () => {
  for (const m of MUTANTES) {
    it(`mutante ${m.nombre}`, async () => {
      const mutado = m.aplicar(REAL);
      expect(mutado).not.toBe(REAL);
      expect(revisar(mutado), "la regla estática debe detectarlo").toContain(m.regla);
      if (m.sonda !== undefined) {
        const ruta = path.join(carpetaTemporal("mutante"), "mutante.sh");
        writeFileSync(ruta, mutado);
        expect(await SONDAS[m.sonda]!(ruta), `la sonda «${m.sonda}» debe fallar con el mutante`).toBe(false);
      }
    });
  }
});
