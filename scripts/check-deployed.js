// Checks whether the contracts deployed on Sepolia contain the functions the app needs.
// Run:  node scripts/check-deployed.js     (reads SEPOLIA_RPC_URL from .env; it never prints your key)
require("dotenv").config();
const { ethers } = require("ethers");

const RPC = process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";
// The addresses are read from frontend/config.js, so there is only one place to update.
const cfg = require("fs").readFileSync(require("path").join(__dirname, "..", "frontend", "config.js"), "utf8");
const grab = (key) => (cfg.match(new RegExp(key + '\\s*:\\s*"(0x[0-9a-fA-F]{40})"')) || [])[1];
const COIN = grab("marioCoinAddress");
const NFT = grab("marioNFTAddress");
if (!COIN || !NFT) { console.error("Could not find two 0x addresses in frontend/config.js"); process.exit(1); }
console.log("Checking", COIN, "and", NFT);

const CHECKS = [
  [COIN, "MarioCoin", ["claimCoins()", "transferTokens(address,uint256)", "owner()",
    "rewardMission(address,uint256)", "missionRewarded(address,uint256)", "missionReward(uint256)"]],
  [NFT, "MarioCharacters", ["mintCharacter(string)", "setTreasury(address)", "MINT_PRICE()"]]
];

// A function exists in a contract if its 4-byte selector appears in the deployed bytecode.
function report(name, code, signatures) {
  console.log("\n" + name);
  if (!code || code === "0x") { console.log("  ✘ No contract found at this address"); return false; }
  let ok = true;
  for (const sig of signatures) {
    const found = code.toLowerCase().includes(ethers.id(sig).slice(2, 10));
    if (!found) ok = false;
    console.log("  " + (found ? "✔ " : "✘ MISSING ") + sig);
  }
  return ok;
}

module.exports = { report };
if (require.main === module) {
  (async () => {
    const provider = new ethers.JsonRpcProvider(RPC);
    let all = true;
    for (const [addr, name, sigs] of CHECKS) all = report(name, await provider.getCode(addr), sigs) && all;
    console.log(all ? "\nRESULT: deployed contracts are up to date." : "\nRESULT: a deployed contract is missing functions. It needs redeploying.");
  })().catch((e) => console.error("Could not reach Sepolia:", e.shortMessage || e.message));
}