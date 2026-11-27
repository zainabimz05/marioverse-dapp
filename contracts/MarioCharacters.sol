// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC721/extensions/ERC721URIStorage.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/**
 * Players spend 25 MCOIN to mint a character NFT.
 * The metadata URI can point to an IPFS JSON metadata file.
 */
contract MarioCharacters is ERC721URIStorage, Ownable {
    using SafeERC20 for IERC20;

    IERC20 public immutable paymentToken;
    address public treasury;
    uint256 public constant MINT_PRICE = 25 * 10 ** 18;
    uint256 public nextTokenId = 1;

    event CharacterMinted(
        address indexed player,
        uint256 indexed tokenId,
        string metadataURI
    );

    constructor(address tokenAddress, address treasuryAddress)
        ERC721("MarioVerse Characters", "MVC")
        Ownable(msg.sender)
    {
        require(tokenAddress != address(0), "Invalid token address");
        require(treasuryAddress != address(0), "Invalid treasury address");
        paymentToken = IERC20(tokenAddress);
        treasury = treasuryAddress;
    }

    function mintCharacter(string calldata metadataURI) external {
        require(bytes(metadataURI).length > 0, "Metadata URI required");

        paymentToken.safeTransferFrom(msg.sender, treasury, MINT_PRICE);

        uint256 tokenId = nextTokenId;
        nextTokenId++;

        _safeMint(msg.sender, tokenId);
        _setTokenURI(tokenId, metadataURI);

        emit CharacterMinted(msg.sender, tokenId, metadataURI);
    }

    function setTreasury(address newTreasury) external onlyOwner {
        require(newTreasury != address(0), "Invalid treasury address");
        treasury = newTreasury;
    }
}
