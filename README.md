# MemeVeil — Verifiable Stealth Creator Cliff-Locks & Anonymous Holder Proofs for Four.meme

**Built for the BNB Chain Privacy Hackathon — Four.meme Track**

Memecoin and Stock Meme communities on **Four.meme (BNB Chain)** suffer from a classic transparency-vs-privacy trap:

1. **Public creator wallets get copy-traded & hunted**: Holding dev allocations in a public `0x` wallet invites sniper front-running and targeted short-squeezes on every transfer.
2. **Secret burner wallets enable rug-pulls**: Splitting supply across unverified wallets leaves retail traders unable to verify whether insiders dumped early.
3. **Public DAO/listing polls dox whales**: On-chain token-weighted polls expose large holders' exact balances and wallets.

**MemeVeil** solves all three on BNB Chain with a clear privacy boundary:

| Layer | What Stays Private | Who Sees | How Users Verify |
| :--- | :--- | :--- | :--- |
| **Creator Stealth Wallets** | Exact `0x` addresses & split balances | Creator only (optional view key) | On-chain SHA-256 lock commitment `<= 5%` |
| **Vesting Cliff Schedule** | Beneficiary payout destinations | Public cliff timestamp & token sum | `MemeVeilLockAndPoll.sol` rejects early dump (`HTTP 403`) |
| **Holder Tier Governance** | Voter wallet address & exact balance | Zero-knowledge tier weight + poll tally | Sorted Merkle proof + single-use poll nullifier (`HTTP 409`) |
| **Stock Meme OTC Rebalance** | Counterparty wallet & split routing | Verified lock solvency invariant | Constant supply lock proof on BSC |

- **Live Demo (GitHub Pages)**: https://houzhongyu.github.io/memeveil/
- **License**: MIT

---

## Interface Walkthrough

### 1. Verifiable Creator Anti-Rug Cliff-Lock Proof (`4.2% <= 5%`, `0` Wallets Doxxed)
![MemeVeil Creator Cliff Lock Proof](screenshots/01-creator-lock-proof.png)

### 2. Early Creator Rug-Dump Blocked (`HTTP 403 ERR_CLIFF_LOCK_ACTIVE`, `0` Tokens Leaked)
![MemeVeil Early Dump Blocked](screenshots/02-early-dump-blocked.png)

### 3. Privacy Boundary Matrix, Anonymous Holder Tier Poll & `MemeVeilLockAndPoll.sol`
![MemeVeil Privacy Matrix and Solidity](screenshots/03-matrix-poll-solidity.png)

---

## Quick Start (Zero External Dependencies)

Requires **Node.js 20+**.

```bash
# Run automated unit + live HTTP verifier tests (6/6 PASS)
node --test tests/memeveil.test.mjs

# Start local MemeVeil verifier server + workbench UI
PORT=8559 node server.mjs
```
