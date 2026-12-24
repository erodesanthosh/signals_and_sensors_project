import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const VIRTUAL_ADAPTER_RE =
  /vethernet|wsl|hyper-v|vmware|virtualbox|docker|loopback|tailscale|zerotier|npcap|vpn/i;
const WIFI_RE = /wi-?fi|wlan|wireless/i;
const ETHERNET_RE = /ethernet|lan|en\d+/i;

function getInterfacePriority(name) {
  if (VIRTUAL_ADAPTER_RE.test(name)) return 3;
  if (WIFI_RE.test(name)) return 0;
  if (ETHERNET_RE.test(name)) return 1;
  return 2;
}

export function getActiveNetworkIPs() {
  const interfaces = os.networkInterfaces();
  const candidates = [];

  for (const [name, addrs] of Object.entries(interfaces)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      const isIPv4 = addr.family === "IPv4" || addr.family === 4;
      if (!isIPv4 || addr.internal) continue;
      if (addr.address.startsWith("169.254.")) continue; // Skip APIPA link-local

      candidates.push({
        name,
        address: addr.address,
        priority: getInterfacePriority(name),
        isVirtual: VIRTUAL_ADAPTER_RE.test(name),
      });
    }
  }

  candidates.sort((a, b) => a.priority - b.priority);
  return candidates;
}

function parseArgs(argv) {
  const mode = argv[0] === "start" ? "start" : "dev";
  let port = Number(process.env.PORT) || 3000;

  for (let i = 1; i < argv.length; i++) {
    if ((argv[i] === "-p" || argv[i] === "--port") && argv[i + 1]) {
      const parsed = Number(argv[i + 1]);
      if (Number.isInteger(parsed) && parsed > 0 && parsed < 65536) {
        port = parsed;
      }
      i++;
    }
  }

  return { mode, port };
}

function main() {
  const { mode, port } = parseArgs(process.argv.slice(2));
  const ips = getActiveNetworkIPs();
  const primary = ips.find((ip) => !ip.isVirtual) ?? ips[0] ?? null;

  console.log("");
  console.log("============================================================");
  console.log(` SP22 Network Launcher (${mode.toUpperCase()} mode)`);
  console.log(` Local:   http://localhost:${port}`);

  if (primary) {
    console.log(
      ` Network: http://${primary.address}:${port}   (${primary.name} - dynamic IP)`
    );
    const others = ips.filter((ip) => ip.address !== primary.address);
    for (const extra of others) {
      const tag = extra.isVirtual ? `${extra.name}, virtual` : extra.name;
      console.log(` Alt IP:  http://${extra.address}:${port}   (${tag})`);
    }
  } else {
    console.log(" Network: No active LAN IPv4 detected (localhost only)");
  }

  console.log("============================================================");
  console.log("");

  const rootDir = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    ".."
  );
  const nextBin = path.join(rootDir, "node_modules", "next", "dist", "bin", "next");

  const env = {
    ...process.env,
    NEXT_DYNAMIC_LAN_IPS: ips.map((ip) => ip.address).join(","),
  };

  const child = spawn(
    process.execPath,
    [nextBin, mode, "-H", "0.0.0.0", "-p", String(port)],
    {
      cwd: rootDir,
      stdio: "inherit",
      env,
    }
  );

  const forwardSignal = (sig) => {
    if (!child.killed) {
      child.kill(sig);
    }
  };
  process.on("SIGINT", () => forwardSignal("SIGINT"));
  process.on("SIGTERM", () => forwardSignal("SIGTERM"));

  child.on("exit", (code) => {
    process.exit(code ?? 0);
  });
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
