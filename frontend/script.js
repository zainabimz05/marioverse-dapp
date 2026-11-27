const COIN_ABI = [
  "function balanceOf(address) view returns (uint256)",
  "function claimCoins()",
  "function transferTokens(address,uint256) returns (bool)",
  "function approve(address,uint256) returns (bool)",
  "function allowance(address,address) view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function lastClaimAt(address) view returns (uint256)",
  "function owner() view returns (address)",
  "function missionReward(uint256) pure returns (uint256)",
  "function missionRewarded(address,uint256) view returns (bool)",
  "function rewardMission(address,uint256)"
];
const NFT_ABI = [
  "function MINT_PRICE() view returns (uint256)",
  "function mintCharacter(string)",
  "function nextTokenId() view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function ownerOf(uint256) view returns (address)",
  "function tokenURI(uint256) view returns (string)"
];
let provider, signer, account, coin, nft;

const $ = (id) => document.getElementById(id);
function notify(message, isError = false) {
  const box = $("notice");
  box.textContent = message;
  box.className = "notice show" + (isError ? " error" : "");
  clearTimeout(notify.timer);
  notify.timer = setTimeout(() => box.className = "notice", 4200);
}
function addActivity(message, success = true) {
  const list = $("activity");
  const empty = list.querySelector(".empty-state");
  if (empty) empty.remove();
  const item = document.createElement("div");
  item.className = "activity-item";
  const label = document.createElement("strong");
  label.textContent = success ? "✓ " : "• ";
  item.append(label, document.createTextNode(message));
  list.prepend(item);
}
function checkConfig() {
  const c = window.MARIO_CONFIG;
  return c && ethers.isAddress(c.marioCoinAddress) && ethers.isAddress(c.marioNFTAddress);
}
async function requireWallet() {
  if (!window.ethereum) throw new Error("MetaMask was not found. Please install the MetaMask browser extension.");
  if (!account) await connectWallet();
  if (!account) throw new Error("Please connect your wallet first.");
  return { coin, nft, signer };
}
async function connectWallet() {
  try {
    if (!window.ethereum) throw new Error("Install MetaMask to connect your wallet.");
    if (!checkConfig()) throw new Error("Add your deployed contract addresses in frontend/config.js first.");
    provider = new ethers.BrowserProvider(window.ethereum);
    await provider.send("eth_requestAccounts", []);
    signer = await provider.getSigner();
    account = await signer.getAddress();
    const network = await provider.getNetwork();
    if (Number(network.chainId) !== window.MARIO_CONFIG.chainId) {
      try {
        await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0xaa36a7" }] });
      } catch (switchError) {
        throw new Error("Please switch MetaMask to the Sepolia test network.");
      }
      provider = new ethers.BrowserProvider(window.ethereum);
      signer = await provider.getSigner();
      account = await signer.getAddress();
    }
    coin = new ethers.Contract(window.MARIO_CONFIG.marioCoinAddress, COIN_ABI, signer);
    nft = new ethers.Contract(window.MARIO_CONFIG.marioNFTAddress, NFT_ABI, signer);
    $("connectBtn").textContent = account.slice(0, 6) + "..." + account.slice(-4);
    $("walletAddress").textContent = account.slice(0, 8) + "..." + account.slice(-6);
    $("walletStatus").textContent = "Connected on Sepolia";
    await refreshBalance();
    await initRewards();
    notify("Wallet connected. Welcome to the Mushroom Kingdom!");
  } catch (error) {
    notify(error.shortMessage || error.message || "Wallet connection failed.", true);
  }
}
async function refreshBalance() {
  if (!coin || !account) return;
  const balance = await coin.balanceOf(account);
  $("balance").textContent = Number(ethers.formatUnits(balance, 18)).toLocaleString(undefined, {maximumFractionDigits: 4}) + " MCOIN";
}
async function claimCoins() {
  try {
    await requireWallet();
    const tx = await coin.claimCoins();
    notify("Claim transaction submitted. Please wait for confirmation.");
    await tx.wait();
    await refreshBalance();
    addActivity("Claimed 10 MCOIN · " + tx.hash.slice(0, 12) + "…");
    notify("Success! 10 MCOIN added to your wallet.");
  } catch (error) {
    notify(error.reason || error.shortMessage || error.message || "Claim failed.", true);
  }
}
async function transferCoins() {
  try {
    await requireWallet();
    const recipient = $("recipient").value.trim();
    const amountText = $("amount").value.trim();
    if (!ethers.isAddress(recipient)) throw new Error("Enter a valid recipient wallet address.");
    if (!amountText || Number(amountText) <= 0) throw new Error("Enter an amount greater than zero.");
    const amount = ethers.parseUnits(amountText, 18);
    const tx = await coin.transferTokens(recipient, amount);
    notify("Transfer submitted. Waiting for confirmation…");
    await tx.wait();
    await refreshBalance();
    addActivity("Sent " + amountText + " MCOIN to " + recipient.slice(0, 8) + "… · " + tx.hash.slice(0, 12) + "…");
    $("recipient").value = ""; $("amount").value = "";
    notify("Coins transferred successfully!");
  } catch (error) {
    notify(error.reason || error.shortMessage || error.message || "Transfer failed.", true);
  }
}
async function mintNFT() {
  try {
    await requireWallet();
    const uri = $("metadataUri").value.trim();
    if (!uri || !(uri.startsWith("ipfs://") || uri.startsWith("https://") || uri.startsWith("http://"))) {
      throw new Error("Enter a metadata URI beginning with ipfs://, https://, or http://.");
    }
    const price = await nft.MINT_PRICE();
    const approveTx = await coin.approve(window.MARIO_CONFIG.marioNFTAddress, price);
    notify("Approving 25 MCOIN…");
    await approveTx.wait();
    const mintTx = await nft.mintCharacter(uri);
    notify("Mint transaction submitted. Waiting for confirmation…");
    await mintTx.wait();
    await refreshBalance();
    addActivity("Minted a MarioVerse character NFT · " + mintTx.hash.slice(0, 12) + "…");
    notify("Congratulations! Your character NFT was minted.");
  } catch (error) {
    notify(error.reason || error.shortMessage || error.message || "NFT mint failed.", true);
  }
}
$("connectBtn").addEventListener("click", connectWallet);
$("claimBtn").addEventListener("click", claimCoins);
$("claimHeroBtn").addEventListener("click", claimCoins);
$("transferBtn").addEventListener("click", transferCoins);
$("mintBtn").addEventListener("click", mintNFT);
if (window.ethereum) {
  window.ethereum.on("accountsChanged", () => window.location.reload());
  window.ethereum.on("chainChanged", () => window.location.reload());
}

// The Lost Kingdoms game now lives in game.js

// ---------------- Mission rewards ----------------
// Flow: the game says "kingdom cleared" -> the player requests a reward ->
// the contract OWNER approves it by calling rewardMission() on the blockchain.
// The request list below is only a convenience stored in this browser (localStorage).
// The real protection is on-chain: only the owner can pay, and each kingdom pays each wallet once.
const KINGDOMS = [
  { name: "Forest of Dreams", icon: "🌳", reward: 20 },
  { name: "Lava Fortress", icon: "🌋", reward: 30 },
  { name: "Frozen Kingdom", icon: "❄️", reward: 50 }
]; // rewards match missionReward() in MarioCoin.sol
let rewardedOnChain = [false, false, false];
let isAdmin = false;

function loadJSON(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch (e) { return fallback; }
}
function saveJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage blocked: ignore */ }
}
const getCleared = () => loadJSON("mv_cleared", [false, false, false]);
const getRequests = () => loadJSON("mv_requests", []);
const sameAddr = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

window.addEventListener("lostkingdoms:complete", (e) => {
  const cleared = getCleared();
  cleared[e.detail.world] = true;
  saveJSON("mv_cleared", cleared);
  renderRewards();
  notify("Kingdom cleared! Scroll down to Mission Rewards to claim your MCOIN.");
});

async function initRewards() {
  try {
    rewardedOnChain = await Promise.all([0, 1, 2].map((k) => coin.missionRewarded(account, k)));
    const owner = await coin.owner();
    isAdmin = sameAddr(owner, account);
  } catch (error) {
    isAdmin = false;
    notify("Could not read reward status from the contract.", true);
  }
  $("adminPanel").hidden = !isAdmin;
  renderRewards();
  if (isAdmin) await renderPending();
}

function renderRewards() {
  const cleared = getCleared(), requests = getRequests();
  const box = $("rewardRows");
  box.replaceChildren();
  KINGDOMS.forEach((k, i) => {
    const requested = account && requests.some((r) => r.kingdom === i && sameAddr(r.player, account));
    const row = document.createElement("div");
    row.className = "reward-row";
    const name = document.createElement("strong"); name.textContent = k.icon + " " + k.name;
    const amount = document.createElement("span"); amount.className = "reward-amount"; amount.textContent = k.reward + " MCOIN";
    const status = document.createElement("span"); status.className = "reward-status";
    const btn = document.createElement("button"); btn.className = "btn btn-yellow";
    if (rewardedOnChain[i]) {
      status.textContent = "Rewarded on-chain ✓"; status.classList.add("done"); btn.hidden = true;
    } else if (requested) {
      status.textContent = "Waiting for admin approval…"; status.classList.add("wait"); btn.hidden = true;
    } else if (cleared[i]) {
      status.textContent = "Cleared! Reward ready to request.";
      btn.textContent = account ? "Request " + k.reward + " MCOIN" : "Connect wallet to request";
      btn.addEventListener("click", () => requestReward(i));
    } else {
      status.textContent = "Clear this kingdom in the game to unlock."; btn.hidden = true;
    }
    row.append(name, amount, status, btn);
    box.append(row);
  });
}

async function requestReward(kingdom) {
  try {
    await requireWallet();
    if (rewardedOnChain[kingdom]) throw new Error("This kingdom was already rewarded for your wallet.");
    const requests = getRequests();
    if (!requests.some((r) => r.kingdom === kingdom && sameAddr(r.player, account))) {
      requests.push({ player: account, kingdom });
      saveJSON("mv_requests", requests);
    }
    addActivity("Requested " + KINGDOMS[kingdom].reward + " MCOIN for " + KINGDOMS[kingdom].name, false);
    notify("Reward requested! The game admin will approve it.");
    renderRewards();
  } catch (error) {
    notify(error.reason || error.shortMessage || error.message || "Reward request failed.", true);
  }
}

async function renderPending() {
  const list = $("pendingList");
  list.replaceChildren();
  let requests = getRequests();
  const stillOpen = [];
  for (const r of requests) {
    try { if (await coin.missionRewarded(r.player, r.kingdom)) continue; } catch (e) { /* keep it listed */ }
    stillOpen.push(r);
  }
  if (stillOpen.length !== requests.length) saveJSON("mv_requests", stillOpen);
  if (!stillOpen.length) {
    const p = document.createElement("p"); p.className = "empty-state"; p.textContent = "No pending requests in this browser.";
    list.append(p); return;
  }
  stillOpen.forEach((r) => {
    const item = document.createElement("div"); item.className = "pending-item";
    const text = document.createElement("span");
    text.textContent = KINGDOMS[r.kingdom].name + " · " + KINGDOMS[r.kingdom].reward + " MCOIN → " + r.player;
    const btn = document.createElement("button"); btn.className = "btn btn-green"; btn.textContent = "Approve";
    btn.addEventListener("click", () => approveReward(r.player, r.kingdom));
    item.append(text, btn); list.append(item);
  });
}

async function approveReward(player, kingdom) {
  try {
    await requireWallet();
    if (!isAdmin) throw new Error("Only the contract owner can approve rewards.");
    if (!ethers.isAddress(player)) throw new Error("Enter a valid player wallet address.");
    if (await coin.missionRewarded(player, kingdom)) throw new Error("This player was already rewarded for " + KINGDOMS[kingdom].name + ".");
    const tx = await coin.rewardMission(player, kingdom);
    notify("Reward transaction submitted. Waiting for confirmation…");
    await tx.wait();
    saveJSON("mv_requests", getRequests().filter((r) => !(r.kingdom === kingdom && sameAddr(r.player, player))));
    await refreshBalance();
    addActivity("Rewarded " + KINGDOMS[kingdom].reward + " MCOIN to " + player.slice(0, 8) + "… · " + tx.hash.slice(0, 12) + "…");
    notify("Reward sent! " + KINGDOMS[kingdom].reward + " MCOIN minted to the player.");
    await renderPending();
  } catch (error) {
    notify(error.reason || error.shortMessage || error.message || "Reward failed.", true);
  }
}

$("adminRewardBtn").addEventListener("click", () => approveReward($("adminPlayer").value.trim(), Number($("adminKingdom").value)));
renderRewards();


