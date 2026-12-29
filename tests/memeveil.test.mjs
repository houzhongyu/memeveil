import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSortedMerkleTree,
  getSortedMerkleProof,
  verifySortedMerkleProof,
  MemeVeilProtocol,
  buildFourMemeSdkSnippet,
} from "../engine/memeveil-engine.mjs";
import { createMemeVeilServer } from "../server.mjs";

test("Sorted-pair SHA-256 Merkle tree proves valid holder membership and rejects forged leaves", async () => {
  const leaves = ["0x" + "11".repeat(32), "0x" + "22".repeat(32), "0x" + "33".repeat(32), "0x" + "44".repeat(32)];
  const tree = await buildSortedMerkleTree(leaves);
  for (let i = 0; i < leaves.length; i++) {
    const proof = getSortedMerkleProof(tree, i);
    assert.equal(await verifySortedMerkleProof(leaves[i], proof, tree.root), true);
  }
  const badProof = getSortedMerkleProof(tree, 0);
  assert.equal(await verifySortedMerkleProof("0x" + "ff".repeat(32), badProof, tree.root), false);
});

test("Creator lock proof verifies <=5% Four.meme stealth commitment without exposing stealth wallet", async () => {
  const p = new MemeVeilProtocol();
  await p.initDefault();
  const res = await p.verifyCreatorLockProof();
  assert.equal(res.ok, true);
  assert.equal(res.withinFivePctCap, true);
  assert.equal(res.commitmentVerified, true);
  assert.equal(res.stealthWalletExposed, false);
});

test("Early creator rug-dump attempt is hard-blocked with HTTP 403 ERR_CLIFF_LOCK_ACTIVE", async () => {
  const p = new MemeVeilProtocol();
  await p.initDefault();
  const dump = await p.attemptEarlyDump({ requestedTokens: 15_000_000 });
  assert.equal(dump.ok, false);
  assert.equal(dump.httpStatus, 403);
  assert.equal(dump.errorCode, "ERR_CLIFF_LOCK_ACTIVE");
  assert.equal(dump.tokensDumped, 0);
});

test("Anonymous holder vote tallies tier weight without doxxing wallet and blocks double-vote replay (HTTP 409)", async () => {
  const p = new MemeVeilProtocol();
  await p.initDefault();

  const v1 = await p.castAnonymousHolderVote({ holderId: "holder-01", choice: 1 });
  assert.equal(v1.ok, true);
  assert.equal(v1.vote.tierWeight, 3);
  assert.equal(v1.vote.walletExposed, false);

  const replay = await p.castAnonymousHolderVote({ holderId: "holder-01", choice: 2 });
  assert.equal(replay.ok, false);
  assert.equal(replay.httpStatus, 409);
  assert.equal(replay.errorCode, "ERR_VOTE_NULLIFIER_USED");
});

test("Privacy boundary matrix explicitly specifies private data, visibility, and verification rules", async () => {
  const p = new MemeVeilProtocol();
  const snap = await p.initDefault();
  assert.equal(snap.privacyMatrix.length, 4);
  assert.ok(buildFourMemeSdkSnippet().includes("createStealthLock"));
});

test("Live HTTP MemeVeil server exposes /health, /api/verify-lock, /api/attempt-dump (403), and /api/anonymous-vote (200 & 409)", async () => {
  const { server } = await createMemeVeilServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();

  try {
    const h = await fetch(`http://127.0.0.1:${port}/health`).then((r) => r.json());
    assert.equal(h.ok, true);
    assert.equal(h.service, "memeveil");

    const lk = await fetch(`http://127.0.0.1:${port}/api/verify-lock`, { method: "POST" });
    assert.equal(lk.status, 200);

    const dump = await fetch(`http://127.0.0.1:${port}/api/attempt-dump`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ requestedTokens: 10_000_000 }),
    });
    assert.equal(dump.status, 403);

    const v1 = await fetch(`http://127.0.0.1:${port}/api/anonymous-vote`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ holderId: "holder-02", choice: 1 }),
    });
    assert.equal(v1.status, 200);

    const v2 = await fetch(`http://127.0.0.1:${port}/api/anonymous-vote`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ holderId: "holder-02", choice: 1 }),
    });
    assert.equal(v2.status, 409);
  } finally {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
});
