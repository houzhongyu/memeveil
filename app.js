import {
  FOURMEME_SCENARIOS,
  MemeVeilProtocol,
  buildFourMemeSdkSnippet,
} from "./engine/memeveil-engine.mjs";

const SOLIDITY_PREVIEW = `// SPDX-License-Identifier: MIT — contracts/MemeVeilLockAndPoll.sol
contract MemeVeilLockAndPoll {
    uint256 public immutable maxCreatorSupplyCap; // 5% hard ceiling

    function unlockAfterCliff(bytes32 lockId, address stealthOwner, bytes32 salt) external {
        CreatorLock storage lk = locks[lockId];
        if (block.timestamp < lk.cliffUnlockTime) revert CliffLockStillActive(lk.cliffUnlockTime, uint64(block.timestamp));
        if (sha256(abi.encodePacked(stealthOwner, lk.lockedTokens, salt)) != lk.commitment) revert InvalidStealthPreimage();
        lk.unlocked = true;
    }

    function castAnonymousVote(
        uint256 pollId, bytes32 nullifierHash, uint8 choice, uint8 tierWeight, bytes32 leaf, bytes32[] calldata proof
    ) external {
        if (usedPollNullifiers[nullifierHash]) revert VoteNullifierAlreadyUsed(nullifierHash);
        if (!_verifyMerkle(leaf, proof, holderTierMerkleRoot)) revert InvalidHolderProof();
        usedPollNullifiers[nullifierHash] = true;
        pollTallies[pollId][choice] += tierWeight;
    }
}`;

const state = {
  liveServer: false,
  localProtocol: new MemeVeilProtocol(),
  snapshot: null,
  lastOutcome: null,
  scenarioId: "verify_creator_lock",
  codeTab: "solidity",
};

const el = {
  runtimeBadge: document.getElementById("runtimeBadge"),
  runtimeBadgeText: document.getElementById("runtimeBadgeText"),
  btnResetDemo: document.getElementById("btnResetDemo"),
  scenarioButtons: document.getElementById("scenarioButtons"),
  scenarioDesc: document.getElementById("scenarioDesc"),
  kpiLockPct: document.getElementById("kpiLockPct"),
  kpiDumped: document.getElementById("kpiDumped"),
  kpiYesWeight: document.getElementById("kpiYesWeight"),
  kpiPollSub: document.getElementById("kpiPollSub"),
  kpiNullifiers: document.getElementById("kpiNullifiers"),
  statusBanner: document.getElementById("statusBanner"),
  statusPill: document.getElementById("statusPill"),
  statusMsg: document.getElementById("statusMsg"),
  veilSvg: document.getElementById("veilSvg"),
  selectHolder: document.getElementById("selectHolder"),
  selectChoice: document.getElementById("selectChoice"),
  btnCastVote: document.getElementById("btnCastVote"),
  btnVerifyLock: document.getElementById("btnVerifyLock"),
  btnAttemptDump: document.getElementById("btnAttemptDump"),
  httpBadge: document.getElementById("httpBadge"),
  modeTag: document.getElementById("modeTag"),
  checksGrid: document.getElementById("checksGrid"),
  doxTag: document.getElementById("doxTag"),
  receiptPre: document.getElementById("receiptPre"),
  matrixBody: document.getElementById("matrixBody"),
  votesCountPill: document.getElementById("votesCountPill"),
  voteLogBody: document.getElementById("voteLogBody"),
  tabSolidity: document.getElementById("tabSolidity"),
  tabSdk: document.getElementById("tabSdk"),
  btnCopyCode: document.getElementById("btnCopyCode"),
  codeBlock: document.getElementById("codeBlock"),
  toast: document.getElementById("toast"),
};

let toastTimer = null;
function showToast(msg) {
  el.toast.textContent = msg;
  el.toast.classList.add("is-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove("is-visible"), 2200);
}

function escapeHtml(s) {
  return String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function shortHex(hex, left = 10, right = 6) {
  const s = String(hex || "");
  if (s.length <= left + right + 3) return s;
  return `${s.slice(0, left)}...${s.slice(-right)}`;
}

async function detectServer() {
  try {
    const r = await fetch("/health", { cache: "no-store" });
    if (!r.ok) return;
    const d = await r.json();
    if (d && d.ok && d.service === "memeveil") {
      state.liveServer = true;
      el.runtimeBadge.classList.remove("runtime-sim");
      el.runtimeBadge.classList.add("runtime-live");
      el.runtimeBadgeText.textContent = "LIVE MEMEVEIL NODE";
    }
  } catch {
    state.liveServer = false;
  }
}

async function apiPost(path, body, localFn) {
  if (state.liveServer) {
    const r = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {}),
    });
    const d = await r.json();
    if (d.snapshot) state.snapshot = d.snapshot;
    return { ...d, httpStatus: r.status };
  }
  const out = await localFn();
  state.snapshot = state.localProtocol.getSnapshot();
  return out;
}

function renderVeilSvg(snap, outcome) {
  const isErr = outcome && !outcome.ok;
  const isReplay = outcome?.errorCode === "ERR_VOTE_NULLIFIER_USED";
  const isDumpBlock = outcome?.errorCode === "ERR_CLIFF_LOCK_ACTIVE";
  const isVoteOk = outcome?.ok && outcome.type === "ANONYMOUS_HOLDER_VOTE";
  const accent = isErr ? (isReplay ? "#FBBF24" : "#EF4444") : "#2DD4BF";

  const parts = [];
  parts.push(`<rect x="0" y="0" width="1120" height="268" rx="8" fill="#0B0E13"/>`);
  parts.push(`<text x="160" y="24" text-anchor="middle" fill="#64748B" font-family="JetBrains Mono, monospace" font-size="10.5" font-weight="700" letter-spacing="0.06em">1. PRIVATE STEALTH LAYER</text>`);
  parts.push(`<text x="560" y="24" text-anchor="middle" fill="#64748B" font-family="JetBrains Mono, monospace" font-size="10.5" font-weight="700" letter-spacing="0.06em">2. MEMEVEIL CONTRACT GATE</text>`);
  parts.push(`<text x="952" y="24" text-anchor="middle" fill="#64748B" font-family="JetBrains Mono, monospace" font-size="10.5" font-weight="700" letter-spacing="0.06em">3. PUBLIC FOUR.MEME TRUST</text>`);

  // Box 1: Stealth Layer
  parts.push(`<rect x="18" y="40" width="284" height="186" rx="10" fill="#111720" stroke="#2DD4BF" stroke-width="1.6"/>`);
  parts.push(`<text x="34" y="66" fill="#5EEAD4" font-family="JetBrains Mono, monospace" font-size="12" font-weight="700">Hidden Creator &amp; Holders</text>`);
  parts.push(`<text x="34" y="88" fill="#94A3B8" font-family="Inter, sans-serif" font-size="11.5">Creator Stealth 0x: CONCEALED</text>`);
  parts.push(`<rect x="34" y="102" width="252" height="52" rx="6" fill="#0B0E13" stroke="#232C3A" stroke-width="1"/>`);
  parts.push(`<text x="44" y="122" fill="#94A3B8" font-family="JetBrains Mono, monospace" font-size="10">Lock Commit: ${escapeHtml(shortHex(snap.lock?.commitment, 10, 6))}</text>`);
  parts.push(`<text x="44" y="141" fill="#FCD34D" font-family="JetBrains Mono, monospace" font-size="10">Holder Root: ${escapeHtml(shortHex(snap.holderRoot, 10, 6))}</text>`);
  parts.push(`<text x="34" y="177" fill="#5EEAD4" font-family="Inter, sans-serif" font-size="11.2">Zero copy-trade wallet scraping</text>`);
  parts.push(`<text x="34" y="197" fill="#64748B" font-family="JetBrains Mono, monospace" font-size="10">Zero whale doxxing in DAO polls</text>`);

  // Arrow 1 -> 2
  parts.push(`<path d="M 302 133 L 386 133" fill="none" stroke="#2DD4BF" stroke-width="2.4"/>`);
  parts.push(`<polygon points="386,127 396,133 386,139" fill="#2DD4BF"/>`);

  // Box 2: Gate
  const midFill = isDumpBlock ? "#241216" : isReplay ? "#241D0E" : "#0F2222";
  parts.push(`<rect x="398" y="40" width="324" height="186" rx="10" fill="${midFill}" stroke="${accent}" stroke-width="2"/>`);
  parts.push(`<text x="560" y="66" text-anchor="middle" fill="#F1F5F9" font-family="JetBrains Mono, monospace" font-size="12.5" font-weight="700">MemeVeilLockAndPoll.sol</text>`);
  parts.push(`<text x="416" y="92" fill="#5EEAD4" font-family="Inter, sans-serif" font-size="11.5">1. Supply Lock Cap: ${snap.lock?.supplySharePct}% &lt;= 5.0% PASS</text>`);
  parts.push(`<text x="416" y="114" fill="${isDumpBlock ? "#FCA5A5" : "#5EEAD4"}" font-family="Inter, sans-serif" font-size="11.5">2. 30-Day Cliff Guard: ${
    isDumpBlock ? "ACTIVE (DUMP BLOCKED)" : "ENFORCED ON-CHAIN"
  }</text>`);
  parts.push(`<text x="416" y="136" fill="${isReplay ? "#FDE68A" : "#5EEAD4"}" font-family="Inter, sans-serif" font-size="11.5">3. Poll Nullifier Set: ${
    isReplay ? "REPLAY BLOCKED (409)" : `${snap.usedNullifierCount} CONSUMED`
  }</text>`);
  parts.push(`<rect x="416" y="154" width="288" height="52" rx="7" fill="#0B0E13" stroke="${accent}" stroke-width="1.2"/>`);
  parts.push(`<text x="560" y="176" text-anchor="middle" fill="${accent}" font-family="JetBrains Mono, monospace" font-size="11.5" font-weight="700">${
    isErr ? escapeHtml(outcome.errorCode) : isVoteOk ? "MERKLE VOTE VERIFIED" : "ANTI-RUG LOCK VERIFIED"
  }</text>`);
  parts.push(`<text x="560" y="196" text-anchor="middle" fill="#94A3B8" font-family="JetBrains Mono, monospace" font-size="10">${
    isDumpBlock
      ? "0 creator tokens exited to Four.meme"
      : isReplay
      ? "1 holder = 1 vote strictly enforced"
      : "Retail traders verify without doxxing"
  }</text>`);

  // Arrow 2 -> 3
  parts.push(`<path d="M 722 133 L 798 133" fill="none" stroke="${accent}" stroke-width="2.4" ${isErr ? 'stroke-dasharray="6 5"' : ""}/>`);
  parts.push(`<polygon points="798,127 808,133 798,139" fill="${accent}"/>`);

  // Box 3: Public Verifiability
  parts.push(`<rect x="810" y="40" width="292" height="186" rx="10" fill="#111720" stroke="${accent}" stroke-width="1.7"/>`);
  parts.push(`<text x="826" y="66" fill="${isErr ? "#FDE68A" : "#5EEAD4"}" font-family="JetBrains Mono, monospace" font-size="12" font-weight="700">PUBLIC RETAIL AUDIT</text>`);
  if (isVoteOk) {
    parts.push(`<text x="826" y="98" fill="#5EEAD4" font-family="JetBrains Mono, monospace" font-size="14" font-weight="700">+${outcome.vote.tierWeight} Weight Counted</text>`);
    parts.push(`<text x="826" y="122" fill="#F1F5F9" font-family="Inter, sans-serif" font-size="11.5">${escapeHtml(outcome.vote.tier)}</text>`);
    parts.push(`<text x="826" y="144" fill="#FCD34D" font-family="Inter, sans-serif" font-size="11.5">Choice: ${escapeHtml(outcome.vote.choiceLabel)}</text>`);
    parts.push(`<text x="826" y="172" fill="#94A3B8" font-family="JetBrains Mono, monospace" font-size="10">Nullifier: ${escapeHtml(shortHex(outcome.vote.nullifierHash, 10, 6))}</text>`);
    parts.push(`<text x="826" y="194" fill="#5EEAD4" font-family="JetBrains Mono, monospace" font-size="10">Voter 0x Address: NEVER REVEALED</text>`);
  } else if (isDumpBlock) {
    parts.push(`<text x="826" y="102" fill="#FCA5A5" font-family="JetBrains Mono, monospace" font-size="14" font-weight="700">0 TOKENS DUMPED</text>`);
    parts.push(`<text x="826" y="128" fill="#E2E8F0" font-family="Inter, sans-serif" font-size="11.5">Cliff lock active (${outcome.cliffDaysRemaining} days left)</text>`);
    parts.push(`<text x="826" y="150" fill="#94A3B8" font-family="Inter, sans-serif" font-size="11.5">Four.meme LP stays 100% intact</text>`);
  } else if (isReplay) {
    parts.push(`<text x="826" y="102" fill="#FDE68A" font-family="JetBrains Mono, monospace" font-size="14" font-weight="700">REPLAY REJECTED</text>`);
    parts.push(`<text x="826" y="128" fill="#E2E8F0" font-family="Inter, sans-serif" font-size="11.5">Nullifier already marked spent</text>`);
    parts.push(`<text x="826" y="150" fill="#94A3B8" font-family="Inter, sans-serif" font-size="11.5">Zero duplicate poll inflation</text>`);
  } else {
    parts.push(`<text x="826" y="98" fill="#5EEAD4" font-family="JetBrains Mono, monospace" font-size="14" font-weight="700">42.0M $VEIL4 LOCKED</text>`);
    parts.push(`<text x="826" y="122" fill="#F1F5F9" font-family="Inter, sans-serif" font-size="11.5">4.2% share &lt;= 5.0% anti-rug ceiling</text>`);
    parts.push(`<text x="826" y="144" fill="#FCD34D" font-family="Inter, sans-serif" font-size="11.5">30-day cliff enforced on BNB Chain</text>`);
    parts.push(`<text x="826" y="174" fill="#94A3B8" font-family="JetBrains Mono, monospace" font-size="10">Verified against public SHA-256 commit</text>`);
    parts.push(`<text x="826" y="194" fill="#5EEAD4" font-family="JetBrains Mono, monospace" font-size="10">0% copy-trade wallet leakage</text>`);
  }

  const foot = isDumpBlock
    ? "ANTI-RUG GUARD ACTIVE · EARLY DUMP REJECTED (HTTP 403 ERR_CLIFF_LOCK_ACTIVE)"
    : isReplay
    ? "POLL INTEGRITY GUARD · DOUBLE-VOTE REPLAY REJECTED (HTTP 409 ERR_VOTE_NULLIFIER_USED)"
    : "FOUR.MEME PRIVACY VERIFIED · PRIVATE STEALTH WALLETS · PUBLICLY PROVABLE ANTI-RUG RULES";
  parts.push(`<text x="560" y="254" text-anchor="middle" fill="${accent}" font-family="JetBrains Mono, monospace" font-size="10.5" font-weight="700" letter-spacing="0.05em">${escapeHtml(foot)}</text>`);

  el.veilSvg.innerHTML = parts.join("");
}

function renderTables(snap) {
  el.matrixBody.innerHTML = snap.privacyMatrix
    .map(
      (m) => `
      <tr>
        <td class="cell-main">${escapeHtml(m.layer)}</td>
        <td class="cell-wrap">${escapeHtml(m.staysPrivate)}</td>
        <td class="cell-wrap">${escapeHtml(m.whoSees)}</td>
        <td class="cell-wrap">${escapeHtml(m.howUsersVerify)}</td>
      </tr>`
    )
    .join("");

  const log = snap.poll.voteLog || [];
  el.votesCountPill.textContent = `${log.length} ${log.length === 1 ? "vote" : "votes"}`;
  if (log.length === 0) {
    el.voteLogBody.innerHTML = `<tr><td colspan="5" class="empty-cell">No anonymous votes cast yet — click Cast Anonymous Tier Vote.</td></tr>`;
    return;
  }

  el.voteLogBody.innerHTML = log
    .map(
      (v) => `
      <tr>
        <td class="cell-main">${escapeHtml(v.tier)}</td>
        <td class="mono-nowrap">${escapeHtml(v.choiceLabel)}</td>
        <td><span class="badge-gold">+${v.tierWeight}</span></td>
        <td class="mono-nowrap">${escapeHtml(shortHex(v.nullifierHash, 8, 4))}</td>
        <td><span class="badge-good">Hidden</span></td>
      </tr>`
    )
    .join("");
}

function renderHolderSelect(snap) {
  const prev = el.selectHolder.value;
  el.selectHolder.innerHTML = snap.holders
    .map((h) => `<option value="${escapeHtml(h.id)}">${escapeHtml(h.alias)} — ${escapeHtml(h.tier)} (Weight +${h.tierWeight})</option>`)
    .join("");
  if (prev && snap.holders.some((h) => h.id === prev)) el.selectHolder.value = prev;
}

function renderAll(outcome) {
  const snap = state.snapshot;
  state.lastOutcome = outcome;
  if (!snap) return;

  el.kpiLockPct.textContent = `${snap.lock.supplySharePct}%`;
  el.kpiDumped.textContent = "0";
  el.kpiYesWeight.textContent = String(snap.poll.choices[1].weightTotal);
  el.kpiPollSub.textContent = `YES ${snap.poll.choices[1].weightTotal} vs NO ${snap.poll.choices[2].weightTotal} · 0 doxxed`;
  el.kpiNullifiers.textContent = String(snap.usedNullifierCount);

  const ok = Boolean(outcome?.ok);
  const status = outcome?.httpStatus || (ok ? 200 : 403);
  el.httpBadge.className = `http-pill ${status === 200 ? "http-200" : status === 409 ? "http-409" : "http-403"}`;
  el.httpBadge.textContent = status === 200 ? "HTTP 200 OK" : status === 409 ? "HTTP 409 REPLAY" : "HTTP 403 BLOCKED";
  el.modeTag.textContent = ok ? "STEALTH WALLET HIDDEN" : "GUARDRAIL ENFORCED";

  el.statusBanner.className = `status-banner ${ok ? "is-ok" : status === 409 ? "is-gold" : "is-blocked"}`;
  el.statusPill.textContent = !ok
    ? outcome.errorCode
    : outcome.type === "ANONYMOUS_HOLDER_VOTE"
    ? "ANONYMOUS VOTE COUNTED"
    : "CREATOR LOCK VERIFIED";
  el.statusMsg.textContent = outcome.message;

  el.doxTag.className = ok ? "safe-tag" : "warn-tag";
  el.doxTag.textContent = ok ? "0 Wallets Doxxed" : status === 409 ? "Replay Blocked" : "0 Tokens Dumped";

  el.checksGrid.innerHTML = `
    <span class="check-chip check-pass">Cap &lt;=5%: PASS</span>
    <span class="check-chip ${outcome.errorCode === "ERR_CLIFF_LOCK_ACTIVE" ? "check-fail" : "check-pass"}">Cliff: ${
      outcome.errorCode === "ERR_CLIFF_LOCK_ACTIVE" ? "LOCKED" : "ACTIVE"
    }</span>
    <span class="check-chip ${outcome.errorCode === "ERR_VOTE_NULLIFIER_USED" ? "check-warn" : "check-pass"}">Nullifier: ${
      outcome.errorCode === "ERR_VOTE_NULLIFIER_USED" ? "SPENT" : "OK"
    }</span>`;

  let display;
  if (ok && outcome.type === "ANONYMOUS_HOLDER_VOTE") {
    display = {
      ok: true,
      httpStatus: 200,
      type: outcome.type,
      pollId: outcome.vote.pollId,
      tier: outcome.vote.tier,
      tierWeight: outcome.vote.tierWeight,
      choice: outcome.vote.choiceLabel,
      nullifierHash: shortHex(outcome.vote.nullifierHash, 12, 8),
      holderRootUsed: shortHex(outcome.holderRootUsed, 12, 8),
      walletExposed: false,
    };
  } else if (ok) {
    display = {
      ok: true,
      httpStatus: 200,
      type: outcome.type,
      tokenSymbol: outcome.tokenSymbol,
      lockedTokens: outcome.lockedTokens.toLocaleString(),
      supplySharePct: `${outcome.supplySharePct}% (<= 5% cap)`,
      cliffDaysRemaining: outcome.cliffDaysRemaining,
      commitment: shortHex(outcome.commitment, 12, 8),
      stealthWalletExposed: false,
    };
  } else {
    display = {
      ok: false,
      httpStatus: status,
      errorCode: outcome.errorCode,
      message: outcome.message,
      tokensDumped: outcome.tokensDumped,
      nullifierHash: outcome.nullifierHash ? shortHex(outcome.nullifierHash, 12, 8) : undefined,
    };
  }
  el.receiptPre.textContent = JSON.stringify(display, null, 2);

  renderHolderSelect(snap);
  renderVeilSvg(snap, outcome);
  renderTables(snap);
}

function renderCodeBlock() {
  el.codeBlock.textContent = state.codeTab === "solidity" ? SOLIDITY_PREVIEW : buildFourMemeSdkSnippet();
}

async function runScenario(id) {
  const sc = FOURMEME_SCENARIOS[id];
  if (!sc) return;
  state.scenarioId = id;
  el.scenarioDesc.textContent = sc.description;

  el.scenarioButtons.querySelectorAll(".scenario-btn").forEach((b) => {
    const active = b.dataset.scenario === id;
    b.classList.toggle("is-active", active);
    b.setAttribute("aria-selected", String(active));
  });

  await apiPost("/api/reset", {}, () => state.localProtocol.initDefault());

  if (sc.mode === "verify_lock") {
    const res = await apiPost("/api/verify-lock", {}, () => state.localProtocol.verifyCreatorLockProof());
    renderAll(res);
  } else if (sc.mode === "early_dump") {
    const res = await apiPost("/api/attempt-dump", { requestedTokens: 15_000_000 }, () =>
      state.localProtocol.attemptEarlyDump({ requestedTokens: 15_000_000 })
    );
    renderAll(res);
  } else if (sc.mode === "anon_vote") {
    const res = await apiPost("/api/anonymous-vote", { holderId: "holder-01", choice: 1 }, () =>
      state.localProtocol.castAnonymousHolderVote({ holderId: "holder-01", choice: 1 })
    );
    renderAll(res);
  } else if (sc.mode === "double_vote") {
    await apiPost("/api/anonymous-vote", { holderId: "holder-01", choice: 1 }, () =>
      state.localProtocol.castAnonymousHolderVote({ holderId: "holder-01", choice: 1 })
    );
    const replay = await apiPost("/api/anonymous-vote", { holderId: "holder-01", choice: 2 }, () =>
      state.localProtocol.castAnonymousHolderVote({ holderId: "holder-01", choice: 2 })
    );
    renderAll(replay);
  }
}

el.scenarioButtons.addEventListener("click", (e) => {
  const btn = e.target.closest(".scenario-btn");
  if (!btn) return;
  runScenario(btn.dataset.scenario);
});

el.btnResetDemo.addEventListener("click", async () => {
  await runScenario(state.scenarioId);
  showToast("Reset MemeVeil Four.meme verifier");
});

el.btnCastVote.addEventListener("click", async () => {
  const res = await apiPost(
    "/api/anonymous-vote",
    { holderId: el.selectHolder.value, choice: Number(el.selectChoice.value) },
    () => state.localProtocol.castAnonymousHolderVote({ holderId: el.selectHolder.value, choice: Number(el.selectChoice.value) })
  );
  renderAll(res);
});

el.btnVerifyLock.addEventListener("click", async () => {
  const res = await apiPost("/api/verify-lock", {}, () => state.localProtocol.verifyCreatorLockProof());
  renderAll(res);
});

el.btnAttemptDump.addEventListener("click", async () => {
  const res = await apiPost("/api/attempt-dump", { requestedTokens: 15_000_000 }, () =>
    state.localProtocol.attemptEarlyDump({ requestedTokens: 15_000_000 })
  );
  renderAll(res);
});

el.tabSolidity.addEventListener("click", () => {
  state.codeTab = "solidity";
  el.tabSolidity.classList.add("is-active");
  el.tabSdk.classList.remove("is-active");
  renderCodeBlock();
});

el.tabSdk.addEventListener("click", () => {
  state.codeTab = "sdk";
  el.tabSdk.classList.add("is-active");
  el.tabSolidity.classList.remove("is-active");
  renderCodeBlock();
});

el.btnCopyCode.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(el.codeBlock.textContent);
    showToast("Copied MemeVeil code");
  } catch {
    showToast("Code ready to copy");
  }
});

async function init() {
  renderCodeBlock();
  await detectServer();
  await runScenario("verify_creator_lock");
}

init();
