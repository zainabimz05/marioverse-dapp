const { expect } = require("chai");
const { ethers } = require("hardhat");
const E = (n) => ethers.parseUnits(String(n), 18);

describe("MarioVerse", () => {
  let coin, nft, owner, alice, bob;
  beforeEach(async () => {
    [owner, alice, bob] = await ethers.getSigners();
    coin = await (await ethers.getContractFactory("MarioCoin")).deploy(owner.address);
    nft = await (await ethers.getContractFactory("MarioCharacters")).deploy(await coin.getAddress(), owner.address);
  });

  it("gives the deployer 1,000,000 MCOIN", async () => {
    expect(await coin.balanceOf(owner.address)).to.equal(E(1000000));
  });
  it("lets a player claim 10 MCOIN once per 24h", async () => {
    await coin.connect(alice).claimCoins();
    expect(await coin.balanceOf(alice.address)).to.equal(E(10));
    await expect(coin.connect(alice).claimCoins()).to.be.revertedWith("You can claim once every 24 hours");
    await ethers.provider.send("evm_increaseTime", [86401]); await ethers.provider.send("evm_mine");
    await coin.connect(alice).claimCoins();
    expect(await coin.balanceOf(alice.address)).to.equal(E(20));
  });
  it("transfers tokens", async () => {
    await coin.transferTokens(alice.address, E(5));
    expect(await coin.balanceOf(alice.address)).to.equal(E(5));
  });

  describe("mission rewards", () => {
    it("pays 20/30/50 MCOIN for kingdoms 0/1/2", async () => {
      await coin.rewardMission(alice.address, 0);
      await coin.rewardMission(alice.address, 1);
      await coin.rewardMission(alice.address, 2);
      expect(await coin.balanceOf(alice.address)).to.equal(E(100));
    });
    it("emits MissionRewarded", async () => {
      await expect(coin.rewardMission(alice.address, 1)).to.emit(coin, "MissionRewarded").withArgs(alice.address, 1, E(30));
    });
    it("blocks a player from rewarding themselves", async () => {
      await expect(coin.connect(alice).rewardMission(alice.address, 2)).to.be.revertedWithCustomError(coin, "OwnableUnauthorizedAccount");
      expect(await coin.balanceOf(alice.address)).to.equal(0);
    });
    it("pays each kingdom only once per wallet", async () => {
      await coin.rewardMission(alice.address, 0);
      await expect(coin.rewardMission(alice.address, 0)).to.be.revertedWith("Mission already rewarded");
      await coin.rewardMission(bob.address, 0); // a different wallet is fine
    });
    it("rejects unknown kingdoms and the zero address", async () => {
      await expect(coin.rewardMission(alice.address, 3)).to.be.revertedWith("Unknown kingdom");
      await expect(coin.rewardMission(ethers.ZeroAddress, 0)).to.be.revertedWith("Invalid player address");
    });
  });

  describe("NFT minting", () => {
    const uri = "ipfs://example";
    it("fails without approval", async () => {
      await coin.transferTokens(alice.address, E(30));
      await expect(nft.connect(alice).mintCharacter(uri)).to.be.reverted;
    });
    it("mints after approve, takes 25 MCOIN, pays the treasury", async () => {
      await coin.transferTokens(alice.address, E(30));
      await coin.connect(alice).approve(await nft.getAddress(), E(25));
      const before = await coin.balanceOf(owner.address);
      await nft.connect(alice).mintCharacter(uri);
      expect(await nft.ownerOf(1)).to.equal(alice.address);
      expect(await nft.tokenURI(1)).to.equal(uri);
      expect(await coin.balanceOf(alice.address)).to.equal(E(5));
      expect(await coin.balanceOf(owner.address)).to.equal(before + E(25));
    });
    it("fails with too little MCOIN", async () => {
      await coin.transferTokens(alice.address, E(10));
      await coin.connect(alice).approve(await nft.getAddress(), E(25));
      await expect(nft.connect(alice).mintCharacter(uri)).to.be.reverted;
    });
  });
});