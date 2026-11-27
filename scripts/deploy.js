const hre = require("hardhat");

async function main() {
  const { ethers } = hre;
  const [deployer] = await ethers.getSigners();
  console.log("Deploying with:", deployer.address);

  const MarioCoin = await ethers.getContractFactory("MarioCoin");
  const MarioCharacters = await ethers.getContractFactory("MarioCharacters");

  // Safety check: make sure the wallet can pay for BOTH contracts before sending anything.
  const balance = await ethers.provider.getBalance(deployer.address);
  const gasCoin = await ethers.provider.estimateGas({
    ...(await MarioCoin.getDeployTransaction(deployer.address)), from: deployer.address
  });
  const gasNft = await ethers.provider.estimateGas({
    ...(await MarioCharacters.getDeployTransaction(deployer.address, deployer.address)), from: deployer.address
  });
  const fees = await ethers.provider.getFeeData();
  const gasPrice = fees.maxFeePerGas ?? fees.gasPrice;
  const needed = ((gasCoin + gasNft) * gasPrice * 12n) / 10n; // estimate + 20% safety margin

  console.log("Wallet balance:           ", ethers.formatEther(balance), "ETH");
  console.log("Estimated cost (both):    ", ethers.formatEther(needed), "ETH");
  if (balance < needed) {
    console.error("\nNot enough ETH to deploy both contracts. Nothing was sent.");
    console.error("Add about", ethers.formatEther(needed - balance), "more Sepolia ETH to this wallet and run again.");
    process.exitCode = 1;
    return;
  }

  const coin = await MarioCoin.deploy(deployer.address);
  await coin.waitForDeployment();
  const coinAddress = await coin.getAddress();
  console.log("MarioCoin deployed to:", coinAddress);

  const characters = await MarioCharacters.deploy(coinAddress, deployer.address);
  await characters.waitForDeployment();
  const charactersAddress = await characters.getAddress();
  console.log("MarioCharacters deployed to:", charactersAddress);

  console.log("\nCopy these two lines into frontend/config.js:");
  console.log(`  marioCoinAddress: "${coinAddress}",`);
  console.log(`  marioNFTAddress: "${charactersAddress}"`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});