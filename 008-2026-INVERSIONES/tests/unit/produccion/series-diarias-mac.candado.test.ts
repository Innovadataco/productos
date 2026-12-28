// Candado estático de scripts/series-diarias-mac.sh (la carga diaria desde el Mac, D-040). El comportamiento lo prueban
// series-diarias-mac.test.ts (con dobles); aquí se revisa el TEXTO del script, para que ningún cambio futuro meta de
// contrabando lo que Jelk no autorizó: launchctl/osascript/Telegram (el aviso es solo el log), source/eval, curl -L o
// cualquier opción de curl fuera de la lista, otro comando de cargar-prod que no sea importar-series, un secreto, un
// reintento o un proceso en paralelo. Cada regla tiene su control negativo: si deja de morder, la prueba se pone en rojo.
import { statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { leer008, ruta008 } from "./falsos";

const ARCHIVO = "scripts/series-diarias-mac.sh";
const MAX_LINEAS_FUNCION = 50;
// Las únicas opciones de curl que el script puede usar (la forma exacta del anexo del DANE). «-q» va PRIMERO: curl no lee ~/.curlrc.
const OPCIONES_CURL = new Set(["-q", "--proto", "--max-redirs", "--connect-timeout", "--max-time", "--max-filesize", "-fsS", "-o", "-w"]);
// Las únicas opciones de ssh (todas con «-o»): sin agente, sin reenvíos, huella del servidor exigida, sin contraseña por teclado.
const OPCIONES_SSH = /^(BatchMode=yes|ConnectTimeout=\d+|ServerAliveInterval=\d+|ServerAliveCountMax=\d+|ForwardAgent=no|ClearAllForwardings=yes|StrictHostKeyChecking=yes)$/;
const OPCIONES_SSH_OBLIGATORIAS = ["BatchMode=yes", "ForwardAgent=no", "ClearAllForwardings=yes", "StrictHostKeyChecking=yes"];
const OTROS_COMANDOS_CARGA =
  /\b(importar-trii|registrar-escision|lote-escision|construir-lotes|importar-plan|registrar-fondo|importar-certificacion|importar-valores-fondo|importar-precios|conciliar-certificacion|corregir-corte-certificacion|registrar-movimiento-fondo|importar-decretos|registrar-rendimientos-fondo|registrar-comision-dividendos|deshacer-comision-dividendos|exportar-hechos-ia|importar-historia|importar-catalogo|recalcular-esperados)\b/;

/** Líneas de código: se unen las continuaciones («\») y se descartan los comentarios y las líneas vacías. */
function codigo(texto: string): Array<{ n: number; t: string }> {
  const salida: Array<{ n: number; t: string }> = [];
  let acumulada = "";
  let desde = 0;
  texto.split("\n").forEach((cruda, i) => {
    if (acumulada === "") desde = i + 1;
    const linea = cruda.trim();
    if (acumulada === "" && (linea === "" || linea.startsWith("#"))) return;
    if (linea.endsWith("\\")) {
      acumulada += `${linea.slice(0, -1).trim()} `;
      return;
    }
    salida.push({ n: desde, t: `${acumulada}${linea}`.trim() });
    acumulada = "";
  });
  return salida;
}

function revisar(texto: string): string[] {
  const reglas = new Set<string>();
  const lineas = codigo(texto);
  const marcar = (regla: string, cond: boolean) => cond && reglas.add(regla);
  for (const { t } of lineas) {
    marcar("sin-launchd", /\blaunchctl\b|\bosascript\b|LaunchAgents|LaunchDaemons/.test(t));
    marcar("sin-telegram", /\btg\.sh\b|telegram/i.test(t));
    marcar("sin-source-ni-eval", /(^|[;&|({]\s*|\s)(source|eval)\s/.test(t) || /^\.\s+\S/.test(t));
    marcar("sin-secretos", /\btoken\b|\bpassw|\bsecret|BEGIN [A-Z ]*PRIVATE|ssh-(rsa|ed25519)|\b\d{6,}:[A-Za-z0-9_-]{20,}|\bghp_/i.test(t));
    marcar("sin-datos-del-vps", /\b\d{1,3}(\.\d{1,3}){3}\b|\bpi-vps\b|\/Users\/|\/root\b/.test(t));
    marcar("sin-ruta-absoluta-de-herramienta", /\/usr\/(local\/)?bin\/(ssh|curl|npx|node)\b|\/opt\/homebrew/.test(t));
    marcar("sin-cambiar-el-path", /(^|[\s;])(export\s+)?PATH=/.test(t));
    marcar("sin-sleep", /(^|[\s;|&(])sleep\s/.test(t));
    marcar("sin-segundo-plano", /(^|[^&>|])&\s*$/.test(t) || /(^|[\s;|&(])(wait|nohup|disown|coproc)\b/.test(t));
    marcar("npx-sin-instalar", /(^|[\s;|&(])npx\s/.test(t) && !/\s--no-install\s/.test(t));
    marcar("banrep-solo-por-red", /exportar-banrep/.test(t) && /--archivo/.test(t));
    marcar("sin-otro-comando-de-carga", OTROS_COMANDOS_CARGA.test(t));
    if (/cargar-prod\.sh/.test(t)) marcar("ssh-solo-importar-series", !/cargar-prod\.sh\s+importar-series\b/.test(t));
    if (/(^|[\s;|&(])curl\s/.test(t)) {
      const fuera = t
        .split(/\s+/)
        .filter((tok) => tok.startsWith("-") && !OPCIONES_CURL.has(tok));
      marcar("curl-opcion-fuera-de-lista", fuera.length > 0);
      marcar("curl-sin-q-primero", !/(^|[\s;|&($`])curl -q\s/.test(t));
      marcar("curl-solo-https-fijo", !/--proto\s+'?=https'?\s/.test(t) || !/https:\/\/www\.dane\.gov\.co\//.test(t));
    }
  }
  const ssh = lineas.filter(({ t }) => /(^|[\s;|&(])ssh\s/.test(t));
  marcar("una-sola-llamada-a-ssh", ssh.length !== 1);
  for (const { t } of ssh) {
    const fichas = t.split(/\s+/);
    const dentro = fichas.slice(fichas.indexOf("ssh") + 1);
    const opciones = dentro.flatMap((f, i) => (dentro[i - 1] === "-o" ? [f] : []));
    marcar("ssh-opcion-fuera-de-lista", opciones.some((o) => !OPCIONES_SSH.test(o)));
    marcar("ssh-opcion-fuera-de-lista", dentro.some((f, i) => f.startsWith("-") && f !== "-o" && f !== "--" && !(dentro[i - 1] === "-o")));
    marcar("ssh-sin-opciones-obligatorias", OPCIONES_SSH_OBLIGATORIAS.some((o) => !opciones.includes(o)));
    marcar("ssh-sin-doble-guion-antes-del-destino", !/\s--\s+"\$\w+"\s/.test(` ${t}`));
  }
  marcar("sin-cargar-prod", !lineas.some(({ t }) => /cargar-prod\.sh\s+importar-series\b/.test(t)));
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

const BUENO = [
  "#!/bin/bash",
  "set -euo pipefail",
  "umask 077",
  'mkdir -p "$estado"',
  'curl -q --proto \'=https\' --max-redirs 0 --connect-timeout 15 --max-time 60 --max-filesize 5242880 -fsS -o "$tmp/anex.xlsx" -w \'%{http_code}\' "https://www.dane.gov.co/files/x.xlsx"',
  'ssh -o BatchMode=yes -o ConnectTimeout=20 -o ForwardAgent=no -o ClearAllForwardings=yes -o StrictHostKeyChecking=yes -- "$destino" "$raiz/repo/008-2026-INVERSIONES/scripts/cargar-prod.sh importar-series" <"$sobre"',
  '(cd "$dir" && npx --no-install tsx scripts/exportar-banrep.ts --serie "$s" --desde "$d") >"$parcial"',
  "",
].join("\n");

describe("series-diarias-mac.sh · candado estático del texto", () => {
  const texto = leer008(ARCHIVO);

  it("el script cumple todas las reglas (ninguna violación)", () => {
    expect(revisar(texto)).toEqual([]);
  });

  it("tiene el bit de ejecución (launchd lo corre por su ruta)", () => {
    expect(statSync(ruta008(ARCHIVO)).mode & 0o111).toBe(0o111);
  });

  it("cada función mide menos de 50 líneas", () => {
    const fs = funciones(texto);
    expect(fs.length).toBeGreaterThan(5);
    for (const f of fs) expect(f.lineas, f.nombre).toBeLessThan(MAX_LINEAS_FUNCION);
  });

  it("el comando remoto es siempre importar-series: es la única mención de cargar-prod y de un comando de carga", () => {
    const menciones = codigo(texto).filter(({ t }) => /cargar-prod\.sh/.test(t));
    expect(menciones.length).toBeGreaterThan(0);
    for (const { t } of menciones) expect(t).toMatch(/cargar-prod\.sh importar-series\b/);
    expect(codigo(texto).filter(({ t }) => OTROS_COMANDOS_CARGA.test(t))).toEqual([]);
  });

  it("no llama a armar-sobre con una cabecera real: solo /dev/null (sin argumentos del dueño)", () => {
    // Las llamadas son las líneas que EMPIEZAN con el script (la comprobación de que existe, «[ -x … ]», no cuenta).
    const llamadasArmar = codigo(texto).filter(({ t }) => /^"[^"]*armar-sobre\.sh"/.test(t));
    expect(llamadasArmar.length).toBeGreaterThan(0);
    for (const { t } of llamadasArmar) expect(t).toMatch(/armar-sobre\.sh"?\s+\/dev\/null\s/);
  });
});

describe("controles del candado de series-diarias-mac.sh (si dejan de morder, el candado no sirve)", () => {
  it("el texto BUENO de referencia pasa limpio", () => {
    expect(revisar(BUENO)).toEqual([]);
  });

  const malos: Array<[string, string, string]> = [
    ["launchctl", 'launchctl kickstart gui/501/com.ejemplo', "sin-launchd"],
    ["osascript", "osascript -e 'display notification \"x\"'", "sin-launchd"],
    ["LaunchAgents", 'cp "$p" "$HOME/Library/LaunchAgents/x.plist"', "sin-launchd"],
    ["tg.sh", '"$HOME/bin/tg.sh" "aviso"', "sin-telegram"],
    ["api.telegram.org", 'curl -fsS "https://api.telegram.org/botX/sendMessage"', "sin-telegram"],
    ["TELEGRAM_BOT_TOKEN", 'echo "$TELEGRAM_BOT_TOKEN"', "sin-telegram"],
    ["source", 'source "$conf"', "sin-source-ni-eval"],
    ["source tras ;", 'true; source "$conf"', "sin-source-ni-eval"],
    ["punto", '. "$conf"', "sin-source-ni-eval"],
    ["eval", 'eval "$linea"', "sin-source-ni-eval"],
    ["curl -L", 'curl -L -fsS -o "$t" "https://www.dane.gov.co/x"', "curl-opcion-fuera-de-lista"],
    ["curl -fsSL", 'curl --proto \'=https\' -fsSL -o "$t" "https://www.dane.gov.co/x"', "curl-opcion-fuera-de-lista"],
    ["curl --location", 'curl --location -o "$t" "https://www.dane.gov.co/x"', "curl-opcion-fuera-de-lista"],
    ["curl -k", 'curl -k -fsS -o "$t" "https://www.dane.gov.co/x"', "curl-opcion-fuera-de-lista"],
    ["curl --insecure", 'curl --insecure -o "$t" "https://www.dane.gov.co/x"', "curl-opcion-fuera-de-lista"],
    ["curl --cookie", 'curl --cookie "a=b" -o "$t" "https://www.dane.gov.co/x"', "curl-opcion-fuera-de-lista"],
    ["curl -A", 'curl -A "Mozilla/5.0" -o "$t" "https://www.dane.gov.co/x"', "curl-opcion-fuera-de-lista"],
    ["curl --user-agent", 'curl --user-agent "x" -o "$t" "https://www.dane.gov.co/x"', "curl-opcion-fuera-de-lista"],
    ["curl --retry", 'curl --retry 5 -o "$t" "https://www.dane.gov.co/x"', "curl-opcion-fuera-de-lista"],
    ["curl con -L en una continuación", 'curl --proto \'=https\' \\\n  -L -fsS -o "$t" "https://www.dane.gov.co/x"', "curl-opcion-fuera-de-lista"],
    ["curl sin --proto", 'curl -fsS -o "$t" "https://www.dane.gov.co/x"', "curl-solo-https-fijo"],
    ["curl a otro host", 'curl --proto \'=https\' -fsS -o "$t" "https://ejemplo.invalid/x"', "curl-solo-https-fijo"],
    ["curl a BanRep", 'curl --proto \'=https\' -fsS -o "$t" "https://suameca.banrep.gov.co/x"', "curl-solo-https-fijo"],
    ["curl sin -q", 'curl --proto \'=https\' -fsS -o "$t" "https://www.dane.gov.co/x"', "curl-sin-q-primero"],
    ["curl con -q que no va primero", 'curl --proto \'=https\' -q -fsS -o "$t" "https://www.dane.gov.co/x"', "curl-sin-q-primero"],
    ["curl -K (lee un archivo de opciones)", 'curl -q -K "$f" --proto \'=https\' -o "$t" "https://www.dane.gov.co/x"', "curl-opcion-fuera-de-lista"],
    ["ssh sin «--» antes del destino", 'ssh -o BatchMode=yes -o ForwardAgent=no -o ClearAllForwardings=yes -o StrictHostKeyChecking=yes "$d" "$r/scripts/cargar-prod.sh importar-series"', "ssh-sin-doble-guion-antes-del-destino"],
    ["ssh StrictHostKeyChecking=no", 'ssh -o BatchMode=yes -o ForwardAgent=no -o ClearAllForwardings=yes -o StrictHostKeyChecking=no -- "$d" "$r/scripts/cargar-prod.sh importar-series"', "ssh-opcion-fuera-de-lista"],
    ["ssh sin StrictHostKeyChecking=yes", 'ssh -o BatchMode=yes -o ForwardAgent=no -o ClearAllForwardings=yes -- "$d" "$r/scripts/cargar-prod.sh importar-series"', "ssh-sin-opciones-obligatorias"],
    ["ssh sin ForwardAgent=no", 'ssh -o BatchMode=yes -o ClearAllForwardings=yes -o StrictHostKeyChecking=yes -- "$d" "$r/scripts/cargar-prod.sh importar-series"', "ssh-sin-opciones-obligatorias"],
    ["ssh sin ClearAllForwardings=yes", 'ssh -o BatchMode=yes -o ForwardAgent=no -o StrictHostKeyChecking=yes -- "$d" "$r/scripts/cargar-prod.sh importar-series"', "ssh-sin-opciones-obligatorias"],
    ["ssh sin BatchMode=yes", 'ssh -o ForwardAgent=no -o ClearAllForwardings=yes -o StrictHostKeyChecking=yes -- "$d" "$r/scripts/cargar-prod.sh importar-series"', "ssh-sin-opciones-obligatorias"],
    ["ssh -A", 'ssh -A -o BatchMode=yes -o ForwardAgent=no -o ClearAllForwardings=yes -o StrictHostKeyChecking=yes -- "$d" "$r/scripts/cargar-prod.sh importar-series"', "ssh-opcion-fuera-de-lista"],
    ["ssh -L", 'ssh -L 5432:localhost:5432 -o BatchMode=yes -o ForwardAgent=no -o ClearAllForwardings=yes -o StrictHostKeyChecking=yes -- "$d" "$r/scripts/cargar-prod.sh importar-series"', "ssh-opcion-fuera-de-lista"],
    ["ssh -o ProxyCommand", 'ssh -o ProxyCommand=x -o BatchMode=yes -o ForwardAgent=no -o ClearAllForwardings=yes -o StrictHostKeyChecking=yes -- "$d" "$r/scripts/cargar-prod.sh importar-series"', "ssh-opcion-fuera-de-lista"],
    ["ssh -i", 'ssh -i "$k" -o BatchMode=yes -o ForwardAgent=no -o ClearAllForwardings=yes -o StrictHostKeyChecking=yes -- "$d" "$r/scripts/cargar-prod.sh importar-series"', "ssh-opcion-fuera-de-lista"],
    ["otro comando de carga", 'ssh d "$r/scripts/cargar-prod.sh importar-trii"', "sin-otro-comando-de-carga"],
    ["cargar-prod sin comando", 'ssh d "$r/scripts/cargar-prod.sh"', "ssh-solo-importar-series"],
    ["cargar-prod con otro comando", 'ssh d "$r/scripts/cargar-prod.sh importar-precios"', "ssh-solo-importar-series"],
    ["lote de carga", 'x=lote-escision', "sin-otro-comando-de-carga"],
    // INV-SPEC-18 F3c: recalcular-esperados entra en la vía B, pero la carga diaria (D-040) sigue siendo solo importar-series.
    ["recalcular-esperados (otro comando de carga)", 'ssh d "$r/scripts/cargar-prod.sh recalcular-esperados"', "sin-otro-comando-de-carga"],
    ["cargar-prod con recalcular-esperados", 'ssh d "$r/scripts/cargar-prod.sh recalcular-esperados"', "ssh-solo-importar-series"],
    ["IPv4", 'destino=192.168.10.20', "sin-datos-del-vps"],
    ["pi-vps", 'ssh pi-vps true', "sin-datos-del-vps"],
    ["ruta del dueño", 'cd /Users/alguien/x', "sin-datos-del-vps"],
    ["token", 'T="$token"', "sin-secretos"],
    ["token de bot", 'X=123456789:AAH_abcdefghijklmnopqrstuvwxyz0123', "sin-secretos"],
    ["clave privada", 'echo "-----BEGIN OPENSSH PRIVATE KEY-----"', "sin-secretos"],
    ["ssh absoluto", "/usr/bin/ssh d true", "sin-ruta-absoluta-de-herramienta"],
    ["curl absoluto", "/usr/bin/curl -fsS x", "sin-ruta-absoluta-de-herramienta"],
    ["homebrew", `${["", "opt", "homebrew", "bin", "node"].join("/")} --version`, "sin-ruta-absoluta-de-herramienta"],
    ["PATH=", `PATH="${["", "opt", "x"].join("/")}:$PATH"`, "sin-cambiar-el-path"],
    ["export PATH", 'export PATH=/x', "sin-cambiar-el-path"],
    ["sleep", "sleep 30", "sin-sleep"],
    ["segundo plano con &", 'npx --no-install tsx scripts/x.ts &', "sin-segundo-plano"],
    ["wait", "wait", "sin-segundo-plano"],
    ["nohup", "nohup tsx x &", "sin-segundo-plano"],
    ["npx sin --no-install", 'npx tsx scripts/exportar-ipc.ts --archivo "$f"', "npx-sin-instalar"],
    ["BanRep con --archivo", 'npx --no-install tsx scripts/exportar-banrep.ts --serie TPM --archivo "$f"', "banrep-solo-por-red"],
    ["un segundo ssh", 'ssh a "$r/scripts/cargar-prod.sh importar-series"\nssh b true', "una-sola-llamada-a-ssh"],
  ];
  for (const [nombre, linea, regla] of malos) {
    it(`detecta ${nombre} (${regla})`, () => {
      const r = revisar(`${BUENO}${linea}\n`);
      expect(r).toContain(regla);
    });
  }

  it("detecta la falta de cada exigencia global (shebang, set -euo pipefail, umask 077 antes de escribir, la llamada a importar-series)", () => {
    expect(revisar(BUENO.replace("#!/bin/bash", "#!/usr/bin/env bash"))).toContain("sin-shebang-bin-bash");
    expect(revisar(BUENO.replace("set -euo pipefail\n", "set -eu\n"))).toContain("sin-set-estricto");
    expect(revisar(BUENO.replace("umask 077\n", ""))).toContain("sin-umask-077-antes-de-escribir");
    expect(revisar(BUENO.replace("umask 077\n", "").replace('mkdir -p "$estado"', "umask 077"))).toEqual([]);
    expect(revisar(BUENO.replace("umask 077\nmkdir -p \"$estado\"\n", 'mkdir -p "$estado"\numask 077\n'))).toContain("sin-umask-077-antes-de-escribir");
    expect(revisar(BUENO.split("\n").filter((l) => !l.startsWith("ssh ")).join("\n"))).toEqual(expect.arrayContaining(["sin-cargar-prod", "una-sola-llamada-a-ssh"]));
  });

  it("no se deja engañar por comentarios: lo que está en un comentario no cuenta como violación", () => {
    expect(revisar(`${BUENO}# no usa launchctl ni tg.sh ni sleep ni curl -L\n`)).toEqual([]);
  });

  it("funciones() mide: una función de 60 líneas se ve, una de 3 también", () => {
    const larga = `f() {\n${"  true\n".repeat(58)}}\ng() {\n  true\n}\n`;
    expect(funciones(larga)).toEqual([
      { nombre: "f", lineas: 60 },
      { nombre: "g", lineas: 3 },
    ]);
  });
});
