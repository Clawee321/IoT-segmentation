// Raport planu w wierszu poleceń:
//   npm run report -- <dom> [--networks 0-3] [--no-isolation] [--format md|nft]
// <dom>: dom_rodzinny, kawalerka, mieszkanie_zigbee.
import { HOMES } from "../src/data/homes.ts";
import { markdown, nftables, plan } from "../src/engine/index.ts";
import type { Networks } from "../src/engine/index.ts";

const args = process.argv.slice(2);
const option = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const home = HOMES.find((h) => h.id === args[0]);
if (!home) {
  console.error(`Podaj dom: ${HOMES.map((h) => h.id).join(", ")}`);
  process.exit(1);
}
const networks = Number(option("--networks") ?? home.router.networks);
if (![0, 1, 2, 3].includes(networks)) {
  console.error("--networks: 0, 1, 2 albo 3");
  process.exit(1);
}
const result = plan(home, {
  networks: networks as Networks,
  isolation: args.includes("--no-isolation") ? false : home.router.isolation,
});
process.stdout.write(option("--format") === "nft" ? nftables(result) : markdown(result));
