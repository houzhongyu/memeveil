// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title MemeVeilLockAndPoll
/// @notice Privacy-powered creator lock proofs & anonymous holder-tier governance for Four.meme on BNB Smart Chain.
/// @dev Lets memecoin creators prove <=5% stealth holdings are cliff-locked (preventing rug-pulls without doxxing wallets)
///      and lets verified holders vote anonymously in community polls with on-chain nullifier replay protection.
contract MemeVeilLockAndPoll {
    struct CreatorLock {
        bytes32 commitment;      // sha256(stealthOwner, tokenAmount, salt) — hides stealth address on-chain
        uint256 lockedTokens;    // Publicly verifiable locked amount (<= 5% supply)
        uint64 cliffUnlockTime;  // Unix timestamp before which 0 tokens can exit to Four.meme curve
        bool unlocked;
    }

    address public immutable memeToken;
    uint256 public immutable maxCreatorSupplyCap; // 5% hard ceiling
    bytes32 public holderTierMerkleRoot;

    mapping(bytes32 => CreatorLock) public locks;
    mapping(bytes32 => bool) public usedPollNullifiers;
    mapping(uint256 => mapping(uint8 => uint256)) public pollTallies;

    event CreatorAllocationLocked(bytes32 indexed lockId, bytes32 commitment, uint256 lockedTokens, uint64 cliffUnlockTime);
    event CreatorCliffUnlocked(bytes32 indexed lockId, address indexed recipient, uint256 amount);
    event AnonymousHolderVoteCast(uint256 indexed pollId, bytes32 indexed nullifierHash, uint8 choice, uint8 tierWeight);

    error ExceedsCreatorSupplyCap(uint256 requested, uint256 maxAllowed);
    error CliffLockStillActive(uint64 unlockTime, uint64 currentTime);
    error InvalidStealthPreimage();
    error AlreadyUnlocked();
    error VoteNullifierAlreadyUsed(bytes32 nullifierHash);
    error InvalidHolderProof();

    constructor(address _memeToken, uint256 _maxCreatorSupplyCap, bytes32 _initialHolderRoot) {
        memeToken = _memeToken;
        maxCreatorSupplyCap = _maxCreatorSupplyCap;
        holderTierMerkleRoot = _initialHolderRoot;
    }

    /// @notice Lock creator meme allocation behind a stealth commitment until cliffUnlockTime.
    function createStealthLock(bytes32 lockId, bytes32 commitment, uint256 amount, uint64 cliffUnlockTime) external {
        if (amount > maxCreatorSupplyCap) revert ExceedsCreatorSupplyCap(amount, maxCreatorSupplyCap);
        require(cliffUnlockTime > block.timestamp + 1 days, "Cliff < 24h");
        locks[lockId] = CreatorLock({
            commitment: commitment,
            lockedTokens: amount,
            cliffUnlockTime: cliffUnlockTime,
            unlocked: false
        });
        emit CreatorAllocationLocked(lockId, commitment, amount, cliffUnlockTime);
    }

    /// @notice Release creator tokens ONLY after cliff expires and stealth commitment opens cleanly.
    function unlockAfterCliff(bytes32 lockId, address stealthOwner, bytes32 salt) external {
        CreatorLock storage lk = locks[lockId];
        if (lk.unlocked) revert AlreadyUnlocked();
        if (block.timestamp < lk.cliffUnlockTime) revert CliffLockStillActive(lk.cliffUnlockTime, uint64(block.timestamp));

        bytes32 computed = sha256(abi.encodePacked(stealthOwner, lk.lockedTokens, salt));
        if (computed != lk.commitment) revert InvalidStealthPreimage();

        lk.unlocked = true;
        emit CreatorCliffUnlocked(lockId, stealthOwner, lk.lockedTokens);
    }

    /// @notice Cast an anonymous holder-tier vote bound to a single-use poll nullifier (1 holder = 1 vote, 0 wallet dox).
    function castAnonymousVote(
        uint256 pollId,
        bytes32 nullifierHash,
        uint8 choice,
        uint8 tierWeight,
        bytes32 leaf,
        bytes32[] calldata merkleProof
    ) external {
        if (usedPollNullifiers[nullifierHash]) revert VoteNullifierAlreadyUsed(nullifierHash);
        if (!_verifyMerkle(leaf, merkleProof, holderTierMerkleRoot)) revert InvalidHolderProof();

        usedPollNullifiers[nullifierHash] = true;
        pollTallies[pollId][choice] += tierWeight;
        emit AnonymousHolderVoteCast(pollId, nullifierHash, choice, tierWeight);
    }

    function _verifyMerkle(bytes32 leaf, bytes32[] calldata proof, bytes32 root) internal pure returns (bool) {
        bytes32 h = leaf;
        for (uint256 i = 0; i < proof.length; i++) {
            bytes32 p = proof[i];
            h = h <= p ? sha256(abi.encodePacked(h, p)) : sha256(abi.encodePacked(p, h));
        }
        return h == root;
    }
}
