// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * MarioVerse's in-game currency.
 * Players can claim 10 MCOIN once every 24 hours.
 * The owner (game admin) can also reward a player once per kingdom cleared.
 */
contract MarioCoin is ERC20, Ownable {
    uint256 public constant CLAIM_AMOUNT = 10 * 10 ** 18;
    uint256 public constant CLAIM_COOLDOWN = 1 days;

    uint256 public constant KINGDOM_COUNT = 3;

    mapping(address => uint256) public lastClaimAt;

    // player => kingdom id (0, 1, 2) => has this player already been rewarded?
    mapping(address => mapping(uint256 => bool)) public missionRewarded;

    event MissionRewarded(address indexed player, uint256 indexed kingdomId, uint256 amount);

    constructor(address initialOwner)
        ERC20("MarioVerse Coin", "MCOIN")
        Ownable(initialOwner)
    {
        _mint(initialOwner, 1_000_000 * 10 ** decimals());
    }

    function claimCoins() external {
        require(
            block.timestamp >= lastClaimAt[msg.sender] + CLAIM_COOLDOWN,
            "You can claim once every 24 hours"
        );

        lastClaimAt[msg.sender] = block.timestamp;
        _mint(msg.sender, CLAIM_AMOUNT);
    }

    function transferTokens(address to, uint256 amount)
        external
        returns (bool)
    {
        return transfer(to, amount);
    }

    // Reward for clearing a kingdom: 20, 30 or 50 MCOIN.
    function missionReward(uint256 kingdomId) public pure returns (uint256) {
        require(kingdomId < KINGDOM_COUNT, "Unknown kingdom");
        if (kingdomId == 0) return 20 * 10 ** 18;
        if (kingdomId == 1) return 30 * 10 ** 18;
        return 50 * 10 ** 18;
    }

    // Only the owner can call this, so players cannot reward themselves by
    // editing the game's JavaScript. Each kingdom pays each wallet only once.
    function rewardMission(address player, uint256 kingdomId) external onlyOwner {
        require(player != address(0), "Invalid player address");
        require(!missionRewarded[player][kingdomId], "Mission already rewarded");

        uint256 amount = missionReward(kingdomId);
        missionRewarded[player][kingdomId] = true;
        _mint(player, amount);

        emit MissionRewarded(player, kingdomId, amount);
    }
}