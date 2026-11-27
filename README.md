# 🍄 MarioVerse — The Lost Kingdoms

A themed blockchain dApp built for the **BSFT 5th Semester (Fall 2026) final project**.

MarioVerse combines an original browser platform game with an **ERC-20 token (MCOIN)** and an **ERC-721 NFT collection**. Players clear three kingdoms, earn MCOIN rewards approved on-chain, send tokens to other wallets, and spend MCOIN to mint collectible character NFTs. Everything runs on the **Ethereum Sepolia testnet** and connects through **MetaMask**.

> Educational student project, inspired by classic platform games. It is not affiliated with or endorsed by Nintendo. All characters, art, music and sound effects in this repository are original and generated in code.

---

## Team

| Name | Roll number |
|---|---|
| Zainab Imtiaz | 24I-5533 |
| Noor ul Huda | 24I-5657 |

BSFT 5th Semester, Fall 2026 · Final project (group of 2)

---

## Deployed contracts (Sepolia, chain ID 11155111)

| Contract | Standard | Address |
|---|---|---|
| **MarioCoin** (MCOIN) | ERC-20 | [`0xa8c1fFC70ad33829D8204846d4dF1ce81119f74E`](https://sepolia.etherscan.io/address/0xa8c1fFC70ad33829D8204846d4dF1ce81119f74E) |
| **MarioCharacters** (MVC) | ERC-721 | [`0x21417Ec8C4BFDf848695650D7b9049ccb9b71192`](https://sepolia.etherscan.io/address/0x21417Ec8C4BFDf848695650D7b9049ccb9b71192) |

- Deployer / contract owner (game admin): [`0x86B0F7aaBa263353337B69a578A044011fbf3C29`](https://sepolia.etherscan.io/address/0x86B0F7aaBa263353337B69a578A044011fbf3C29)
- GitHub repository: [https://github.com/zainabimz05/marioverse-dapp](https://github.com/zainabimz05/marioverse-dapp)
- **Live demo:** [https://marioverse-dapp-frontend.vercel.app/](https://marioverse-dapp-frontend.vercel.app/)

### Transaction proofs

Real transactions from the Sepolia demo run (player wallet `0x461b…6E1F`, admin wallet `0x86B0…3C29`).

| Action | Etherscan link |
|---|---|
| Claim 10 MCOIN | [`0x90568072…8bbd37`](https://sepolia.etherscan.io/tx/0x90568072bbc8848bbb30fa2b2be1571cae790f53346c2341d6a833c75d8bbd37) |
| Admin approves a mission reward | [`0xff55f7d1…c4c37e`](https://sepolia.etherscan.io/tx/0xff55f7d1fd2c905d04e48d3f26ac0e3c2f26aa0e2d33f86cc0a6f9faa2c4c37e) |
| Approve 25 MCOIN spend | [`0xfa5a8ec2…73ff11`](https://sepolia.etherscan.io/tx/0xfa5a8ec20c1f1d8d24bb8f7dd627a4e035a1a38b4d860bc0362a91b9f873ff11) |
| Mint a character NFT | [`0x713292c8…c4181c`](https://sepolia.etherscan.io/tx/0x713292c86bfa3930880fbc1cda2a5a80a506bdad1b0f4291f7c0849410c4181c) |
| Transfer MCOIN | [`0x12f4b2fa…4173ff`](https://sepolia.etherscan.io/tx/0x12f4b2fa5849ef490cfdeef310f04510f899145172587675b60fa119614173ff) |

---

## What it does

### The game: *The Lost Kingdoms*
A platform adventure that runs fully in the browser (HTML canvas, no libraries). Three kingdoms, each harder than the last. In every kingdom the goal is to collect **5 Star Shards**, free **2 caged Glowkins**, and reach the **portal** before time runs out.

| Kingdom | Time | What makes it different |
|---|---|---|
| 🌳 Forest of Dreams | 120 s | Pits, moving platforms, springs, beetles, hopping blobs, flying moths |
| 🌋 Lava Fortress | 110 s | Deadly lava, fire spirits, falling rocks with warning markers, crumbling platforms |
| ❄️ Frozen Kingdom | 125 s | Slippery ice physics, falling icicles, faster enemies, more crumbling platforms |

Also included: stomp attacks, dash, shield and speed power-ups, a checkpoint flag, three lives, dramatic defeat and victory screens, and **synthesised sound effects and music** (Web Audio API, no audio files).

**Controls:** `← →` or `A D` move · `Space` / `↑` jump (hold for higher) · `Shift` dash · `P` pause. Touch buttons appear on phones.

### The blockchain side
- **Connect MetaMask** and automatically switch to Sepolia.
- **Claim 10 MCOIN** once every 24 hours per wallet.
- **Mission rewards:** clear a kingdom, request the reward, and the game admin approves it on-chain (20 / 30 / 50 MCOIN for the three kingdoms, once per kingdom per wallet).
- **Transfer MCOIN** to any wallet.
- **Mint a character NFT** for 25 MCOIN (the app sends the ERC-20 `approve` first, then the mint).

---

## How the pieces fit together

```
 Game (game.js) --"kingdom cleared" event--> Wallet code (script.js)
                                                   |
                       ethers.js + MetaMask (signs transactions)
                                                   |
                         Sepolia testnet: MarioCoin + MarioCharacters
```

1. `game.js` is pure game code. When a kingdom is cleared it fires a browser event, `lostkingdoms:complete`.
2. `script.js` listens for that event, unlocks the reward button, and talks to the contracts through **ethers.js**. MetaMask asks the user to confirm every transaction.
3. `MarioCoin` holds balances and the reward logic. `MarioCharacters` takes 25 MCOIN from the player (via `approve` + `transferFrom`) and mints the NFT.

## Smart contracts

### `MarioCoin.sol` (ERC-20, OpenZeppelin + Ownable)
| Function | Who can call | What it does |
|---|---|---|
| `claimCoins()` | anyone | Mints 10 MCOIN, once per 24 h per wallet |
| `transferTokens(address,uint256)` | anyone | Sends MCOIN to another address |
| `missionReward(uint256)` | anyone (view) | Returns the reward for a kingdom: 20, 30 or 50 MCOIN |
| `rewardMission(address,uint256)` | **owner only** | Mints the reward to a player, once per kingdom per wallet |

Initial supply: 1,000,000 MCOIN to the deployer. Standard ERC-20 functions (`balanceOf`, `approve`, `allowance`, …) are inherited.

### `MarioCharacters.sol` (ERC-721, OpenZeppelin + Ownable)
| Function | Who can call | What it does |
|---|---|---|
| `mintCharacter(string)` | anyone with 25 MCOIN approved | Takes 25 MCOIN, sends it to the treasury, mints an NFT with the given metadata URI |
| `setTreasury(address)` | **owner only** | Changes where the 25 MCOIN payments go |

Standard ERC-721 functions (`ownerOf`, `tokenURI`, `balanceOf`, …) are inherited.

---

## Run it yourself

**Requirements:** Node.js (LTS), npm, the MetaMask browser extension, Sepolia test ETH from a faucet, and a Sepolia RPC URL (for example `https://ethereum-sepolia-rpc.publicnode.com`).

```bash
npm install            # install Hardhat and OpenZeppelin
npm test               # run the 11 contract tests on a local test chain
npm run compile        # compile the contracts
```

**Deploy your own copy** (optional; the contracts above are already deployed):

1. Copy `.env.example` to `.env` and fill in `SEPOLIA_RPC_URL` and `PRIVATE_KEY` (a dedicated test wallet only).
2. Make sure the wallet has about 0.05 Sepolia ETH.
3. Run `npm run deploy:sepolia`.
4. Paste the two printed addresses into `frontend/config.js`.

**Run the website:**

```bash
npm start              # serves the frontend folder, open the printed link
```

Open the link, press **Connect Wallet**, and use a Sepolia account.

### Using the app
1. Connect MetaMask (Sepolia) and press **Claim 10 MCOIN**.
2. Play a kingdom. After clearing it, open **Mission Rewards** and press **Request**.
3. Switch MetaMask to the **owner (admin)** account and reconnect. The admin panel lists requests; press **Approve**. The player's balance increases and the kingdom shows *Rewarded on-chain ✓*.
4. Back on the player account, paste a metadata URL into the NFT box and press **Approve & mint NFT**. Confirm both MetaMask prompts.

Ready-made character metadata is in the `metadata/` folder (Wayfinder, Glowkin, Ember Bat). Paste one of these links into the NFT box:

- `https://raw.githubusercontent.com/zainabimz05/marioverse-dapp/main/metadata/wayfinder.json`
- `https://raw.githubusercontent.com/zainabimz05/marioverse-dapp/main/metadata/glowkin.json`
- `https://raw.githubusercontent.com/zainabimz05/marioverse-dapp/main/metadata/ember-bat.json`

---

## Testing

`npm test` runs 11 automated tests covering: initial supply, 24-hour claim limit, transfers, reward amounts (20/30/50), reward event, blocking non-owners from rewarding themselves, one reward per kingdom per wallet, rejecting unknown kingdoms, NFT mint failing without approval or with too little MCOIN, and a successful mint that moves 25 MCOIN to the treasury.

## Screenshots

| Front page | Game | Wallet connected |
|---|---|---|
| ![MarioVerse front page](screenshots/3.PNG) | ![The Lost Kingdoms game](screenshots/Game.PNG) | ![MetaMask connected on Sepolia](screenshots/Wallet_Connection.PNG) |

## Project structure

```
MarioVerse-dApp/
├── contracts/        MarioCoin.sol, MarioCharacters.sol
├── scripts/          deploy.js, check-deployed.js
├── test/             marioverse.test.js
├── frontend/         index.html, style.css, game.js, script.js, config.js
├── metadata/         NFT metadata JSON + original SVG character art
├── screenshots/      demo screenshots
├── hardhat.config.js
├── .env.example      template (never commit your real .env)
└── README.md
```

## Security and honest limitations

- **Rewards cannot be forged from the browser.** `rewardMission` is `onlyOwner`, so changing the page's JavaScript cannot mint tokens. A mapping prevents paying the same wallet twice for one kingdom.
- **Rewards are admin-approved.** The contract trusts the owner to approve only genuine clears. A production game would verify results on a server and use signed vouchers (EIP-712) instead of manual approval.
- **The request list is a convenience.** It is stored in the browser's localStorage, so the demo works when the player and admin accounts use the same browser. It is not the source of truth; the blockchain is.
- **Daily claims have no Sybil protection.** Anyone can claim from many wallets. Acceptable for a testnet demo.
- **Secrets stay local.** Your private key lives only in `.env`, which `.gitignore` blocks from GitHub. Use a dedicated test wallet with no real funds.
- Testnet only. MCOIN has no monetary value.

## Technology

Solidity 0.8.24 · Hardhat · OpenZeppelin Contracts 5 · ethers.js v6 · MetaMask · Ethereum Sepolia · HTML, CSS, JavaScript (canvas + Web Audio)

## Submission checklist

- [x] Smart contracts written and tested (`npm test`)
- [x] Both contracts deployed to Sepolia (addresses above)
- [x] Full wallet flow tested on Sepolia with two accounts (connect, claim, reward, mint, transfer)
- [x] Transaction proof links added above
- [x] Screenshots added to `screenshots/`
- [x] GitHub URL added above
- [ ] 2–3 minute live demo rehearsed
