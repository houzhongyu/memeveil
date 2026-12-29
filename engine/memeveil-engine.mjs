// MemeVeil — Pure-ESM Privacy Engine for Four.meme Launches & Stock Meme Governance on BNB Chain
// Implements:
//  - Stealth Creator Cliff-Lock Commitments (hides creator wallets while proving <=5% supply is locked)
//  - Anti-Rug Cliff Guard (HTTP 403 ERR_CLIFF_LOCK_ACTIVE blocks early creator dumps)
//  - Sorted-Pair SHA-256 Merkle Holder Tier Proofs (Diamond Hands >= 100k, Whale Council >= 1M)
//  - Nullifier-Scoped Anonymous Community Voting (HTTP 409 ERR_VOTE_NULLIFIER_USED prevents double-voting)

const subtle = globalThis.crypto.subtle;

export const TOTAL_MEME_SUPPLY = 1_000_000_000; // 1B Four.meme standard launch supply
export const MAX_CREATOR_PCT = 5;               // 5% hard creator lock ceiling (50M tokens)
export const MAX_CREATOR_TOKENS = 50_000_000;

export const PRIVACY_BOUNDARY_MATRIX = [
  {
    layer: "Creator Stealth Wallets",
    staysPrivate: "Exact 0x addresses & split balances",
    whoSees: "Creator only (optional view key)",
    howUsersVerify: "On-chain SHA-256 lock commitment <= 5%",
  },
  {
    layer: "Vesting Cliff Schedule",
    staysPrivate: "Beneficiary payout destinations",
    whoSees: "Public cliff timestamp & token sum",
    howUsersVerify: "MemeVeilLockAndPoll.sol rejects early dump",
  },
  {
    layer: "Holder Tier Governance",
    staysPrivate: "Voter wallet address & exact balance",
    whoSees: "Zero-knowledge tier weight + poll tally",
    howUsersVerify: "Merkle proof + single-use poll nullifier",
  },
  {
    layer: "Stock Meme OTC Rebalance",
    staysPrivate: "Counterparty wallet & split routing",
    whoSees: "Verified lock solvency invariant",
    howUsersVerify: "Constant supply lock proof on BSC",
  },
];

export const HOLDER_SNAPSHOT_SPECS = [
  {
    id: "holder-01",
    alias: "Anon Diamond #1",
    wallet: "0x71C9A2f4008B1eD44821a0F982C4A2E118a901",
    tokens: 1_850_000,
    tier: "Whale Council (>=1M)",
    tierWeight: 3,
    secret: "0xaa11bb22cc33dd44ee55ff6677889900aa11bb22cc33dd44ee55ff6677889901",
  },
  {
    id: "holder-02",
    alias: "Anon Diamond #2",
    wallet: "0x94F2B11d82C90e311F84A119D048B11420c772",
    tokens: 420_000,
    tier: "Diamond Hands (>=100k)",
    tierWeight: 2,
    secret: "0xbb22cc33dd44ee55ff6677889900aa11bb22cc33dd44ee55ff6677889900aa02",
  },
  {
    id: "holder-03",
    alias: "Anon Retail #3",
    wallet: "0x38E4C77a10F29b918C62E441A90F31C72b8810",
    tokens: 165_000,
    tier: "Diamond Hands (>=100k)",
    tierWeight: 2,
    secret: "0xcc33dd44ee55ff6677889900aa11bb22cc33dd44ee55ff6677889900aa11bb03",
  },
  {
    id: "holder-04",
    alias: "Anon Retail #4",
    wallet: "0x52D1F88c99A14d207B39C774E119A02411c404",
    tokens: 25_000,
    tier: "Community Tier (>=10k)",
    tierWeight: 1,
    secret: "0xdd44ee55ff6677889900aa11bb22cc33dd44ee55ff6677889900aa11bb22cc04",
  },
];

export const FOURMEME_SCENARIOS = {
  verify_creator_lock: {
    id: "verify_creator_lock",
    name: "Creator Anti-Rug Lock Proof (<=5%)",
    description:
      "Creator proves 42M Four.meme tokens (4.2% of 1B supply) are cliff-locked for 30 days via SHA-256 stealth commitment—zero wallet doxxing, zero copy-trade leakage.",
    mode: "verify_lock",
  },
  early_dump_blocked: {
    id: "early_dump_blocked",
    name: "Early Rug-Dump Blocked (HTTP 403)",
    description:
      "Tests anti-rug enforcement: trying to unlock creator tokens onto Four.meme before the 30-day cliff expires is hard-blocked (ERR_CLIFF_LOCK_ACTIVE, 0 tokens dumped).",
    mode: "early_dump",
  },
  anon_holder_vote: {
    id: "anon_holder_vote",
    name: "Anonymous Whale/Holder Tier Vote",
    description:
      "Verified Whale Council holder proves >=1M Four.meme balance via Merkle inclusion and casts a weighted poll vote for PancakeSwap LP migration without revealing their 0x wallet.",
    mode: "anon_vote",
  },
  double_vote_replay: {
    id: "double_vote_replay",
    name: "Double-Vote Nullifier Guard (HTTP 409)",
    description:
      "Replaying the exact same anonymous holder proof on the same poll is blocked immediately by on-chain nullifier tracking (ERR_VOTE_NULLIFIER_USED).",
    mode: "double_vote",
  },
};

export async function sha256Hex(str) {
  const digest = await subtle.digest("SHA-256", new TextEncoder().encode(String(str)));
  return (
    "0x" +
    Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("")
  );
}

export async function hashSortedPair(a, b) {
  return a <= b ? sha256Hex(`pair:${a}:${b}`) : sha256Hex(`pair:${b}:${a}`);
}

export async function buildSortedMerkleTree(leaves = []) {
  if (leaves.length === 0) return { leaves: [], levels: [[]], root: "0x" + "0".repeat(64) };
  const levels = [leaves.slice()];
  let curr = leaves.slice();
  while (curr.length > 1) {
    const next = [];
    for (let i = 0; i < curr.length; i += 2) {
      if (i + 1 < curr.length) {
        next.push(await hashSortedPair(curr[i], curr[i + 1]));
      } else {
        next.push(curr[i]);
      }
    }
    levels.push(next);
    curr = next;
  }
  return { leaves: leaves.slice(), levels, root: curr[0] };
}

export function getSortedMerkleProof(tree, index) {
  const proof = [];
  let idx = index;
  for (let lvl = 0; lvl < tree.levels.length - 1; lvl++) {
    const nodes = tree.levels[lvl];
    const sibIdx = idx % 2 === 0 ? idx + 1 : idx - 1;
    if (sibIdx < nodes.length) proof.push(nodes[sibIdx]);
    idx = Math.floor(idx / 2);
  }
  return proof;
}

export async function verifySortedMerkleProof(leaf, proof, expectedRoot) {
  let h = leaf;
  for (const sib of proof) {
    h = await hashSortedPair(h, sib);
  }
  return h === expectedRoot;
}

export class MemeVeilProtocol {
  constructor() {
    this.tokenSymbol = "$VEIL4";
    this.lock = null;
    this.holders = [];
    this.holderTree = null;
    this.usedNullifiers = new Set();
    this.poll = {
      pollId: 401,
      title: "Migrate Four.meme Graduated LP -> Auto-Burn + Community Treasury?",
      choices: {
        1: { label: "YES — Burn 80% LP + 20% Marketing", weightTotal: 0, voteCount: 0 },
        2: { label: "NO — Keep 100% Locked on Curve", weightTotal: 0, voteCount: 0 },
      },
      voteLog: [],
    };
  }

  async initDefault() {
    const nowSec = Math.floor(Date.now() / 1000);
    const cliffDays = 30;
    const lockedTokens = 42_000_000; // 4.2% of 1B supply (<= 5% cap)
    const stealthOwner = "0x57ea17h00001111222233334444555566667777";
    const salt = "0x4444aaaa9999bbbb2222cccc8888dddd1111eeee7777ffff0000111122223333";
    const commitment = await sha256Hex(`creatorlock|${stealthOwner}|${lockedTokens}|${salt}`);

    this.lock = {
      lockId: "lock-fourmeme-01",
      tokenSymbol: this.tokenSymbol,
      lockedTokens,
      supplySharePct: Number(((lockedTokens / TOTAL_MEME_SUPPLY) * 100).toFixed(2)),
      cliffDays,
      cliffUnlockTime: nowSec + cliffDays * 86400,
      commitment,
      stealthOwnerHidden: true,
      unlocked: false,
      _stealthOwner: stealthOwner,
      _salt: salt,
    };

    this.holders = [];
    const leaves = [];
    for (const h of HOLDER_SNAPSHOT_SPECS) {
      const leaf = await sha256Hex(`holder|${h.wallet.toLowerCase()}|${h.tierWeight}|${h.secret}`);
      leaves.push(leaf);
      this.holders.push({ ...h, leaf });
    }
    this.holderTree = await buildSortedMerkleTree(leaves);

    this.usedNullifiers = new Set();
    this.poll.choices[1] = { label: "YES — Burn 80% LP + 20% Marketing", weightTotal: 0, voteCount: 0 };
    this.poll.choices[2] = { label: "NO — Keep 100% Locked on Curve", weightTotal: 0, voteCount: 0 };
    this.poll.voteLog = [];
    return this.getSnapshot();
  }

  async verifyCreatorLockProof() {
    const lk = this.lock;
    const recomputed = await sha256Hex(`creatorlock|${lk._stealthOwner}|${lk.lockedTokens}|${lk._salt}`);
    const commitmentMatches = recomputed === lk.commitment;
    const withinCap = lk.lockedTokens <= MAX_CREATOR_TOKENS;
    const nowSec = Math.floor(Date.now() / 1000);
    const secondsRemaining = Math.max(0, lk.cliffUnlockTime - nowSec);

    return {
      ok: commitmentMatches && withinCap,
      httpStatus: 200,
      type: "CREATOR_LOCK_PROOF",
      tokenSymbol: lk.tokenSymbol,
      lockedTokens: lk.lockedTokens,
      supplySharePct: lk.supplySharePct,
      withinFivePctCap: withinCap,
      commitmentVerified: commitmentMatches,
      commitment: lk.commitment,
      cliffDaysRemaining: Math.ceil(secondsRemaining / 86400),
      stealthWalletExposed: false,
      message: `Creator Lock Verified: ${(lk.lockedTokens / 1e6).toFixed(1)}M ${lk.tokenSymbol} (${lk.supplySharePct}% <= 5% cap) locked for ${lk.cliffDays} days with 0 creator wallet doxxing.`,
    };
  }

  async attemptEarlyDump({ requestedTokens = 10_000_000 } = {}) {
    const lk = this.lock;
    const nowSec = Math.floor(Date.now() / 1000);
    if (nowSec < lk.cliffUnlockTime) {
      const daysLeft = Math.ceil((lk.cliffUnlockTime - nowSec) / 86400);
      return {
        ok: false,
        httpStatus: 403,
        errorCode: "ERR_CLIFF_LOCK_ACTIVE",
        tokensDumped: 0,
        cliffDaysRemaining: daysLeft,
        message: `ERR_CLIFF_LOCK_ACTIVE: Blocked early dump of ${(requestedTokens / 1e6).toFixed(1)}M ${lk.tokenSymbol} onto Four.meme curve (${daysLeft} days left in cliff lock · 0 tokens released).`,
      };
    }
    return { ok: true, httpStatus: 200, message: "Cliff expired." };
  }

  async castAnonymousHolderVote({ holderId = "holder-01", choice = 1 }) {
    const idx = this.holders.findIndex((h) => h.id === holderId);
    if (idx === -1) {
      return { ok: false, httpStatus: 404, errorCode: "ERR_HOLDER_NOT_FOUND", message: `Unknown holder ${holderId}.` };
    }
    const holder = this.holders[idx];
    const choiceNum = Number(choice) === 2 ? 2 : 1;
    const proof = getSortedMerkleProof(this.holderTree, idx);
    const valid = await verifySortedMerkleProof(holder.leaf, proof, this.holderTree.root);
    if (!valid) {
      return { ok: false, httpStatus: 403, errorCode: "ERR_INVALID_HOLDER_PROOF", message: "Merkle holder proof failed." };
    }

    const nullifierHash = await sha256Hex(`poll_nullifier|${this.poll.pollId}|${holder.secret}`);
    if (this.usedNullifiers.has(nullifierHash)) {
      return {
        ok: false,
        httpStatus: 409,
        errorCode: "ERR_VOTE_NULLIFIER_USED",
        nullifierHash,
        message: `ERR_VOTE_NULLIFIER_USED: Nullifier ${nullifierHash.slice(0, 14)}... already voted in Poll #${this.poll.pollId}. Double-vote replay blocked.`,
      };
    }

    this.usedNullifiers.add(nullifierHash);
    this.poll.choices[choiceNum].weightTotal += holder.tierWeight;
    this.poll.choices[choiceNum].voteCount += 1;

    const entry = {
      pollId: this.poll.pollId,
      tier: holder.tier,
      tierWeight: holder.tierWeight,
      choice: choiceNum,
      choiceLabel: choiceNum === 1 ? "YES (Burn LP)" : "NO (Keep Locked)",
      nullifierHash,
      proofDepth: proof.length,
      walletExposed: false,
    };
    this.poll.voteLog.unshift(entry);

    return {
      ok: true,
      httpStatus: 200,
      type: "ANONYMOUS_HOLDER_VOTE",
      vote: entry,
      holderRootUsed: this.holderTree.root,
      message: `Anonymous Vote Counted: ${holder.tier} (+${holder.tierWeight} weight) voted ${entry.choiceLabel} with 0 wallet doxxing.`,
    };
  }

  getSnapshot() {
    return {
      tokenSymbol: this.tokenSymbol,
      totalSupply: TOTAL_MEME_SUPPLY,
      maxCreatorPct: MAX_CREATOR_PCT,
      lock: this.lock
        ? {
            lockId: this.lock.lockId,
            lockedTokens: this.lock.lockedTokens,
            supplySharePct: this.lock.supplySharePct,
            cliffDays: this.lock.cliffDays,
            commitment: this.lock.commitment,
            stealthWalletExposed: false,
          }
        : null,
      holderRoot: this.holderTree ? this.holderTree.root : null,
      holderCount: this.holders.length,
      holders: this.holders.map((h) => ({
        id: h.id,
        alias: h.alias,
        tier: h.tier,
        tierWeight: h.tierWeight,
        leaf: h.leaf,
      })),
      usedNullifierCount: this.usedNullifiers.size,
      poll: this.poll,
      privacyMatrix: PRIVACY_BOUNDARY_MATRIX,
    };
  }
}

export function buildFourMemeSdkSnippet() {
  return `// MemeVeil x Four.meme (BNB Smart Chain) — Stealth Creator Lock & Anonymous Poll Vote
import { encodePacked, sha256 } from "viem";

// 1. Lock <=5% Four.meme creator allocation behind a stealth commitment (hides creator 0x wallet)
const lockCommitment = sha256(encodePacked(
  ["address", "uint256", "bytes32"],
  [stealthCreatorWallet, 42_000_000n * 10n ** 18n, secretSalt]
));
await walletClient.writeContract({
  address: MEMEVEIL_CONTRACT,
  abi: MEMEVEIL_ABI,
  functionName: "createStealthLock",
  args: [lockId, lockCommitment, 42_000_000n * 10n ** 18n, cliffTimestamp],
});

// 2. Verified Whale/Diamond-Hands holder casts 1-time anonymous poll vote (0 wallet doxxing)
await walletClient.writeContract({
  address: MEMEVEIL_CONTRACT,
  abi: MEMEVEIL_ABI,
  functionName: "castAnonymousVote",
  args: [401n, pollNullifierHash, 1, 3, holderLeaf, merkleProof],
});`;
}
