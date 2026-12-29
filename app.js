(function () {
  "use strict";

  const STORAGE_KEY = "tve_econ_assistant_history_v1";
  const TOTAL_SCORE = 100;
  const PASS_SCORE = 60;
  const UNIT_ALL_ID = 13;
  const UNIT_ALL_NAME = "全部範圍";
  const OPTION_KEYS = ["A", "B", "C", "D"];

  const ALL_QUESTIONS = Array.isArray(window.QUIZ_QUESTIONS) ? window.QUIZ_QUESTIONS : [];
  const ECON_UNITS = Array.isArray(window.ECON_UNITS) ? window.ECON_UNITS : [];

  const state = {
    view: "home",
    selectedUnitId: UNIT_ALL_ID,
    selectedUnitName: UNIT_ALL_NAME,
    quizQuestions: [], // Each entry: { ...q, points: number }
    userAnswers: {},
    quizStartedAt: null,
    timerInterval: null,
    elapsedSeconds: 0,
    currentResult: null,
    resultFilter: "all",
    viewingHistoryId: null,
    toastTimeout: null,
  };

  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatDuration(totalSec) {
    const sec = Math.max(0, Math.floor(totalSec || 0));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function formatDateTime(isoStr) {
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return isoStr;
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const mi = String(d.getMinutes()).padStart(2, "0");
    return `${yyyy}/${mm}/${dd} ${hh}:${mi}`;
  }

  function getUnitMeta(unitId) {
    if (unitId === UNIT_ALL_ID) {
      return {
        id: UNIT_ALL_ID,
        name: UNIT_ALL_NAME,
        displayTitle: `單元 13：${UNIT_ALL_NAME}（綜合模擬）`,
        quizSize: 12,
        ruleText: "單元 1～12 各抽 1 題共 12 題・前 8 題每題 8 分、後 4 題每題 9 分・總分 100 分",
      };
    }
    const found = ECON_UNITS.find((u) => u.id === unitId);
    const name = found ? found.name : `單元 ${unitId}`;
    return {
      id: unitId,
      name,
      displayTitle: `單元 ${unitId}：${name}`,
      quizSize: 5,
      ruleText: "共 5 題單選題・每題 20 分・總分 100 分",
    };
  }

  function getQuestionsByUnit(unitId) {
    if (unitId === UNIT_ALL_ID) return ALL_QUESTIONS;
    return ALL_QUESTIONS.filter((q) => q.unitId === unitId);
  }

  function shuffleArray(arr) {
    const pool = arr.slice();
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool;
  }

  /**
   * 抽題與配分規則：
   * - 單元 1~12：從該單元隨機抽 5 題，每題 20 分，總分 100 分。
   * - 單元 13（全部範圍）：從單元 1~12 每單元各隨機抽 1 題共 12 題，
   *   前 8 題每題 8 分（64 分），後 4 題每題 9 分（36 分），總分 100 分。
   */
  function drawQuizQuestions(unitId) {
    if (unitId === UNIT_ALL_ID) {
      const picked = [];
      for (const u of ECON_UNITS) {
        const pool = ALL_QUESTIONS.filter((q) => q.unitId === u.id);
        if (pool.length === 0) continue;
        const chosen = pool[Math.floor(Math.random() * pool.length)];
        picked.push(chosen);
      }
      const shuffled = shuffleArray(picked);
      return shuffled.map((q, idx) => ({
        ...q,
        points: idx < 8 ? 8 : 9,
      }));
    }

    const pool = shuffleArray(getQuestionsByUnit(unitId));
    return pool.slice(0, Math.min(5, pool.length)).map((q) => ({
      ...q,
      points: 20,
    }));
  }

  function formatYearSourceTag(year, examQnum, sourceId) {
    const yearPart = year ? `出自 ${year} 學年度第 ${examQnum} 題` : "";
    const bankPart = sourceId ? `題庫第 ${sourceId} 題` : "";
    const inner = [yearPart, bankPart].filter(Boolean).join("・");
    return `<span class="question-source-tag">(${escapeHtml(inner)})</span>`;
  }

  function renderQuestionBodyHtml(orderNum, item) {
    const text = String(item.question || "");
    const sourceTag = formatYearSourceTag(item.year, item.examQnum, item.sourceId || item.id);
    let stemHtml = "";

    // Handle reading-comprehension passage format: 【題組閱讀】...\n【問題】...
    if (text.includes("【題組閱讀】") && text.includes("\n【問題】")) {
      const [passagePart, qPart] = text.split("\n【問題】");
      const cleanPassage = passagePart.replace(/^【題組閱讀】/, "").trim();
      stemHtml = `
        <div class="q-passage">
          <div class="q-passage-label">題組閱讀</div>
          <p>${escapeHtml(cleanPassage)}</p>
        </div>
        <h2 class="question-stem">${orderNum}. ${escapeHtml(qPart.trim())} ${sourceTag}</h2>
      `;
    } else {
      stemHtml = `<h2 class="question-stem">${orderNum}. ${escapeHtml(text)} ${sourceTag}</h2>`;
    }

    const tablePart = item.tableHtml ? item.tableHtml : "";
    const imagePart = item.image
      ? `<div class="q-figure"><img src="${escapeHtml(item.image)}" alt="${escapeHtml(item.year || "")}學年度第${escapeHtml(item.examQnum || "")}題附圖" loading="lazy" /></div>`
      : "";

    return `${stemHtml}${tablePart}${imagePart}`;
  }

  function getScoreTier(score, quizSize) {
    if (score >= 90) {
      return {
        tierClass: "tier-excellent",
        tag: score === TOTAL_SCORE ? "滿分通關" : "優秀達標",
        title: score === TOTAL_SCORE ? `太棒了！滿分 ${TOTAL_SCORE} 分完美過關！` : "表現非常優秀！穩健掌握經濟學核心觀念",
        desc:
          score === TOTAL_SCORE
            ? `本次 ${quizSize} 題全數答對，統測經濟學實力扎實，歡迎挑戰其他單元或全部範圍！`
            : "距離滿分只差一步之遙，複習下方寫錯的題目與正解就能更上一層樓。",
      };
    }
    if (score >= PASS_SCORE) {
      return {
        tierClass: "tier-pass",
        tag: "及格達標",
        title: `恭喜達標！已超過 ${PASS_SCORE} 分及格門檻`,
        desc: "整體表現不錯！建議針對下方寫錯的題目與正確解答加強複習。",
      };
    }
    return {
      tierClass: "tier-retry",
      tag: "繼續加油",
      title: "再加把勁！複習錯題後馬上就會進步",
      desc: "別氣餒，下方已整理好每一題寫錯的題目與正確解答，熟悉觀念後再測驗一次！",
    };
  }

  function loadHistory() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveHistory(list) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch (err) {
      console.error("Failed to save history:", err);
      showToast("本機儲存空間不足，無法寫入歷史紀錄。");
    }
  }

  function addHistoryRecord(record) {
    const history = loadHistory();
    history.unshift(record);
    saveHistory(history);
    updateNavBadge();
    renderHomeHistorySummary();
  }

  function deleteHistoryRecord(recordId) {
    const history = loadHistory().filter((item) => item.id !== recordId);
    saveHistory(history);
    updateNavBadge();
    renderHomeHistorySummary();
    renderHistoryView();
    showToast("已刪除該筆測驗紀錄。");
  }

  function clearAllHistory() {
    saveHistory([]);
    updateNavBadge();
    renderHomeHistorySummary();
    renderHistoryView();
    showToast("已清除所有歷史紀錄。");
  }

  function showToast(message, durationMs = 4000) {
    const el = $("toast");
    el.textContent = message;
    el.hidden = false;
    if (state.toastTimeout) clearTimeout(state.toastTimeout);
    state.toastTimeout = setTimeout(() => {
      el.hidden = true;
    }, durationMs);
  }

  function openModal({ title, body, buttons }) {
    $("modal-title").textContent = title;
    $("modal-body").textContent = body;
    const actionsEl = $("modal-actions");
    actionsEl.innerHTML = "";
    buttons.forEach((btnCfg) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `btn ${btnCfg.className || "btn-outline"}`;
      btn.textContent = btnCfg.label;
      btn.addEventListener("click", () => {
        closeModal();
        if (typeof btnCfg.onClick === "function") btnCfg.onClick();
      });
      actionsEl.appendChild(btn);
    });
    $("modal-backdrop").hidden = false;
  }

  function closeModal() {
    $("modal-backdrop").hidden = true;
  }

  function setView(viewName) {
    state.view = viewName;
    document.querySelectorAll(".view").forEach((sec) => {
      sec.classList.toggle("active", sec.id === `view-${viewName}`);
    });

    const activeNav =
      viewName === "quiz" || viewName === "result"
        ? "units"
        : viewName === "history-detail"
          ? "history"
          : viewName;

    document.querySelectorAll(".nav-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.nav === activeNav);
    });

    window.scrollTo({ top: 0, behavior: "instant" });
  }

  function hasActiveQuizProgress() {
    return state.view === "quiz" && Object.keys(state.userAnswers).length > 0;
  }

  function confirmLeaveQuiz(onConfirm) {
    if (!hasActiveQuizProgress()) {
      stopTimer();
      onConfirm();
      return;
    }
    openModal({
      title: "確定要離開目前測驗嗎？",
      body: "目前牛刀小試尚未送出，離開後本次作答進度將不會儲存至歷史紀錄。",
      buttons: [
        { label: "繼續作答", className: "btn-outline" },
        {
          label: "確定離開",
          className: "btn-danger",
          onClick: () => {
            stopTimer();
            onConfirm();
          },
        },
      ],
    });
  }

  function startTimer() {
    stopTimer();
    state.elapsedSeconds = 0;
    $("quiz-timer").textContent = "00:00";
    state.timerInterval = setInterval(() => {
      state.elapsedSeconds += 1;
      $("quiz-timer").textContent = formatDuration(state.elapsedSeconds);
    }, 1000);
  }

  function stopTimer() {
    if (state.timerInterval) {
      clearInterval(state.timerInterval);
      state.timerInterval = null;
    }
  }

  function renderUnitsView() {
    const allBannerWrap = $("unit-all-banner-wrap");
    const gridEl = $("unit-cards-grid");

    allBannerWrap.innerHTML = `
      <article class="unit-all-banner" data-start-unit="${UNIT_ALL_ID}" tabindex="0" role="button" aria-label="開始單元 13 全部範圍測驗">
        <div class="unit-all-left">
          <div class="unit-all-badges">
            <span class="unit-num-pill pill-featured">單元 13</span>
            <span class="unit-rule-pill">綜合全真模擬・12 題・滿分 100 分</span>
          </div>
          <h2>13. 全部範圍（單元 1～12 各隨機出 1 題）</h2>
          <p>
            涵蓋完整 12 大單元、收錄共 ${ALL_QUESTIONS.length} 題歷屆試題。每次從前 12 個單元各抽出 1 題（共 12 題），<strong>前 8 題每題 8 分（64 分）、後 4 題每題 9 分（36 分）</strong>，合計 100 分。
          </p>
        </div>
        <div class="unit-all-right">
          <button type="button" class="btn btn-primary btn-lg" data-start-unit="${UNIT_ALL_ID}">
            立即挑戰全部範圍 →
          </button>
        </div>
      </article>
    `;

    gridEl.innerHTML = ECON_UNITS.map((u) => {
      const count = getQuestionsByUnit(u.id).length;
      return `
        <article class="unit-card" data-start-unit="${u.id}" tabindex="0" role="button" aria-label="開始單元 ${u.id} ${escapeHtml(u.name)}測驗">
          <div class="unit-card-top">
            <span class="unit-num-pill">單元 ${u.id}</span>
            <span class="unit-count-badge">收錄 ${count} 題</span>
          </div>
          <h3 class="unit-card-title">${u.id}. ${escapeHtml(u.name)}</h3>
          <div class="unit-card-footer">
            <span class="unit-scoring-note">每次 5 題・每題 20 分・滿分 100 分</span>
            <span class="unit-start-link">開始測驗 →</span>
          </div>
        </article>
      `;
    }).join("");

    // Bind click & keyboard events
    const triggerUnit = (el) => {
      const uid = Number(el.dataset.startUnit);
      if (uid >= 1 && uid <= 13) startQuizForUnit(uid);
    };

    allBannerWrap.querySelectorAll("[data-start-unit]").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        triggerUnit(el);
      });
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          triggerUnit(el);
        }
      });
    });

    gridEl.querySelectorAll(".unit-card").forEach((card) => {
      card.addEventListener("click", () => triggerUnit(card));
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          triggerUnit(card);
        }
      });
    });
  }

  function openUnitsView() {
    renderUnitsView();
    setView("units");
  }

  function startQuizForUnit(unitId) {
    const meta = getUnitMeta(unitId);
    const drawn = drawQuizQuestions(unitId);
    if (drawn.length === 0) {
      showToast("此單元題庫載入異常，請重新整理頁面。");
      return;
    }

    state.selectedUnitId = meta.id;
    state.selectedUnitName = meta.name;
    state.quizQuestions = drawn;
    state.userAnswers = {};
    state.quizStartedAt = new Date().toISOString();

    $("quiz-title").textContent = `牛刀小試｜${meta.displayTitle}`;
    $("quiz-subheading").textContent = meta.ruleText;

    renderQuizView();
    setView("quiz");
    startTimer();
  }

  function renderQuizView() {
    const formEl = $("quiz-form");
    const pillsEl = $("quiz-question-pills");
    const totalCount = state.quizQuestions.length;
    formEl.innerHTML = "";
    pillsEl.innerHTML = "";

    state.quizQuestions.forEach((q, idx) => {
      const pill = document.createElement("button");
      pill.type = "button";
      pill.className = "q-pill";
      pill.id = `q-pill-${idx}`;
      pill.textContent = String(idx + 1);
      pill.title = `跳至第 ${idx + 1} 題（${q.points} 分）`;
      pill.addEventListener("click", () => {
        const card = $(`q-card-${idx}`);
        if (card) card.scrollIntoView({ behavior: "smooth", block: "start" });
      });
      pillsEl.appendChild(pill);

      const card = document.createElement("article");
      card.className = "question-card";
      card.id = `q-card-${idx}`;

      const optionsHtml = OPTION_KEYS.map((key) => {
        const optText = q.options[key] || "";
        return `
          <label class="option-label" data-qidx="${idx}" data-opt="${key}">
            <input type="radio" name="q_${idx}" value="${key}" />
            <span class="option-key">${key}</span>
            <span class="option-text">${escapeHtml(optText)}</span>
          </label>
        `;
      }).join("");

      const unitBadgeHtml =
        state.selectedUnitId === UNIT_ALL_ID
          ? `<span class="question-unit-badge">單元 ${q.unitId}：${escapeHtml(q.unitName)}</span>`
          : "";

      card.innerHTML = `
        <div class="question-card-header">
          <div class="q-header-left">
            <span class="q-num-badge">第 ${idx + 1} 題 / 共 ${totalCount} 題</span>
            ${unitBadgeHtml}
          </div>
          <span class="q-points">${q.points} 分</span>
        </div>
        ${renderQuestionBodyHtml(idx + 1, q)}
        <div class="options-grid">
          ${optionsHtml}
        </div>
      `;

      card.querySelectorAll(".option-label").forEach((label) => {
        label.addEventListener("click", () => {
          selectOption(idx, label.dataset.opt);
        });
      });

      formEl.appendChild(card);
    });

    updateQuizProgress();
  }

  function selectOption(qIdx, optKey) {
    state.userAnswers[qIdx] = optKey;
    const card = $(`q-card-${qIdx}`);
    if (card) {
      card.classList.add("answered");
      card.classList.remove("unanswered-highlight");
      card.querySelectorAll(".option-label").forEach((lbl) => {
        const isSelected = lbl.dataset.opt === optKey;
        lbl.classList.toggle("selected", isSelected);
        const radio = lbl.querySelector('input[type="radio"]');
        if (radio) radio.checked = isSelected;
      });
    }
    const pill = $(`q-pill-${qIdx}`);
    if (pill) pill.classList.add("answered");
    updateQuizProgress();
  }

  function updateQuizProgress() {
    const totalCount = state.quizQuestions.length;
    const answeredCount = Object.keys(state.userAnswers).length;
    const pct = totalCount > 0 ? Math.round((answeredCount / totalCount) * 100) : 0;
    $("quiz-progress-text").textContent = `已作答 ${answeredCount} / ${totalCount} 題`;
    $("quiz-progress-fill").style.width = `${pct}%`;

    const hintEl = $("quiz-submit-hint");
    if (answeredCount === totalCount && totalCount > 0) {
      hintEl.textContent = `全部 ${totalCount} 題皆已作答完成，可以送出測驗查看成績！`;
      hintEl.classList.add("ready");
    } else {
      hintEl.textContent = `還有 ${totalCount - answeredCount} 題尚未作答`;
      hintEl.classList.remove("ready");
    }
  }

  function handleSubmitQuizClick() {
    const unansweredIndices = [];
    for (let i = 0; i < state.quizQuestions.length; i++) {
      if (!state.userAnswers[i]) unansweredIndices.push(i);
    }

    if (unansweredIndices.length > 0) {
      unansweredIndices.forEach((idx) => {
        const card = $(`q-card-${idx}`);
        if (card) card.classList.add("unanswered-highlight");
      });
      const displayNums = unansweredIndices.map((i) => `第 ${i + 1} 題`).join("、");
      openModal({
        title: `還有 ${unansweredIndices.length} 題尚未作答`,
        body: `未作答題目：${displayNums}。未作答的題目將以 0 分計算，確定要直接送出，或先回到未答題目繼續作答？`,
        buttons: [
          {
            label: "前往未答題目",
            className: "btn-primary",
            onClick: () => {
              const firstCard = $(`q-card-${unansweredIndices[0]}`);
              if (firstCard) firstCard.scrollIntoView({ behavior: "smooth", block: "start" });
            },
          },
          {
            label: "直接送出評分",
            className: "btn-outline",
            onClick: () => finalizeQuizSubmission(),
          },
        ],
      });
      return;
    }

    finalizeQuizSubmission();
  }

  function finalizeQuizSubmission() {
    stopTimer();

    const items = state.quizQuestions.map((q, idx) => {
      const userAnswer = state.userAnswers[idx] || null;
      const isCorrect = userAnswer === q.answer;
      return {
        order: idx + 1,
        sourceId: q.id,
        year: q.year,
        examQnum: q.examQnum,
        unitId: q.unitId,
        unitName: q.unitName,
        points: q.points,
        earnedPoints: isCorrect ? q.points : 0,
        question: q.question,
        options: { ...q.options },
        image: q.image || null,
        tableHtml: q.tableHtml || null,
        correctAnswer: q.answer,
        userAnswer,
        isCorrect,
      };
    });

    const correctCount = items.filter((it) => it.isCorrect).length;
    const wrongCount = items.length - correctCount;
    const score = items.reduce((sum, it) => sum + it.earnedPoints, 0);
    const totalScore = items.reduce((sum, it) => sum + it.points, 0);

    const existingHistory = loadHistory();
    const attemptNumber =
      existingHistory.length > 0
        ? Math.max(...existingHistory.map((h) => h.attemptNumber || 0)) + 1
        : 1;

    const meta = getUnitMeta(state.selectedUnitId);
    const record = {
      id: `quiz_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      attemptNumber,
      unitId: meta.id,
      unitName: meta.name,
      unitDisplayTitle: meta.displayTitle,
      quizSize: items.length,
      timestamp: new Date().toISOString(),
      durationSeconds: state.elapsedSeconds,
      score,
      totalScore,
      correctCount,
      wrongCount,
      items,
    };

    addHistoryRecord(record);
    state.currentResult = record;
    state.resultFilter = "all";
    renderResultView(record);
    setView("result");
    showToast(
      `測驗完成！${meta.displayTitle} 得分 ${score} 分（答對 ${correctCount} 題、答錯 ${wrongCount} 題），已自動存入歷史紀錄。`,
      5200
    );
  }

  function renderScoreBanner(containerEl, record, isHistoryDetail) {
    const qSize = record.quizSize || (record.items ? record.items.length : 5);
    const tier = getScoreTier(record.score, qSize);
    const headingTag = isHistoryDetail ? "h2" : "h1";
    const headingId = isHistoryDetail ? "history-detail-title" : "result-title";
    const unitLabel = record.unitDisplayTitle || `單元 ${record.unitId}：${record.unitName}`;
    const subtitlePrefix = isHistoryDetail
      ? `第 ${record.attemptNumber} 次測驗・${unitLabel}（${formatDateTime(record.timestamp)}）`
      : `${unitLabel}・測驗結果已自動儲存至歷史紀錄`;

    containerEl.className = `score-banner ${tier.tierClass}`;
    containerEl.innerHTML = `
      <div class="score-main">
        <span class="score-pill-tag">${escapeHtml(tier.tag)}・${escapeHtml(subtitlePrefix)}</span>
        <${headingTag} id="${headingId}">${escapeHtml(tier.title)}</${headingTag}>
        <p class="score-desc">${escapeHtml(tier.desc)}</p>
        <div class="score-metrics">
          <span class="score-metric-chip">測驗單元：${escapeHtml(record.unitName || "")}</span>
          <span class="score-metric-chip">答對：${record.correctCount} / ${qSize} 題（+${record.score} 分）</span>
          <span class="score-metric-chip">答錯：${record.wrongCount} 題</span>
          <span class="score-metric-chip">用時：${formatDuration(record.durationSeconds)}</span>
        </div>
      </div>
      <div class="score-dial" aria-label="本次得分 ${record.score} 分，滿分 ${record.totalScore} 分">
        <span class="score-dial-num">${record.score}</span>
        <span class="score-dial-unit">/ ${record.totalScore} 分</span>
      </div>
    `;
  }

  function buildReviewCardHtml(item, compactWrongMode = false) {
    const pts = item.points || 20;
    const statusBadge = item.isCorrect
      ? `<span class="status-badge correct">✓ 答對（+${pts} 分）</span>`
      : `<span class="status-badge wrong">✕ 答錯（0 / ${pts} 分）</span>`;

    const unitTag = item.unitName
      ? `<span class="question-unit-badge">單元 ${item.unitId}：${escapeHtml(item.unitName)}</span>`
      : "";

    const userAnsText = item.userAnswer
      ? `(${item.userAnswer}) ${escapeHtml(item.options[item.userAnswer] || "")}`
      : "未作答";
    const correctAnsText = `(${item.correctAnswer}) ${escapeHtml(item.options[item.correctAnswer] || "")}`;

    if (compactWrongMode) {
      return `
        <article class="review-card is-wrong">
          <div class="review-card-top">
            <div class="q-header-left">
              <span class="q-num-badge">第 ${item.order} 題（${pts} 分）</span>
              ${unitTag}
            </div>
            ${statusBadge}
          </div>
          ${renderQuestionBodyHtml(item.order, item)}
          <div class="answer-summary-box">
            <div>你的答案：<span class="ans-user-wrong">${userAnsText}</span></div>
            <div>正確解答：<span class="ans-correct">${correctAnsText}</span></div>
          </div>
        </article>
      `;
    }

    const optsHtml = OPTION_KEYS.map((key) => {
      const isCorrectOpt = key === item.correctAnswer;
      const isUserOpt = key === item.userAnswer;
      let cls = "review-opt";
      let tagHtml = "";

      if (isCorrectOpt) {
        cls += " opt-correct";
        tagHtml = isUserOpt
          ? `<span class="opt-tag tag-correct">你的答案・正確</span>`
          : `<span class="opt-tag tag-correct">正確解答</span>`;
      } else if (isUserOpt && !item.isCorrect) {
        cls += " opt-user-wrong";
        tagHtml = `<span class="opt-tag tag-wrong">你的選擇</span>`;
      }

      return `
        <div class="${cls}">
          <div class="review-opt-left">
            <strong>(${key})</strong>
            <span>${escapeHtml(item.options[key] || "")}</span>
          </div>
          ${tagHtml}
        </div>
      `;
    }).join("");

    return `
      <article class="review-card ${item.isCorrect ? "is-correct" : "is-wrong"}">
        <div class="review-card-top">
          <div class="q-header-left">
            <span class="q-num-badge">第 ${item.order} 題（${pts} 分）</span>
            ${unitTag}
          </div>
          ${statusBadge}
        </div>
        ${renderQuestionBodyHtml(item.order, item)}
        <div class="review-options">
          ${optsHtml}
        </div>
        ${
          !item.isCorrect
            ? `<div class="answer-summary-box">
                 <div>你的答案：<span class="ans-user-wrong">${userAnsText}</span></div>
                 <div>正確解答：<span class="ans-correct">${correctAnsText}</span></div>
               </div>`
            : ""
        }
      </article>
    `;
  }

  function renderWrongSection(listEl, badgeEl, record) {
    const wrongItems = record.items.filter((it) => !it.isCorrect);
    const qSize = record.items.length;
    badgeEl.textContent = `${wrongItems.length} 題`;
    badgeEl.classList.toggle("perfect", wrongItems.length === 0);

    if (wrongItems.length === 0) {
      listEl.innerHTML = `
        <div class="perfect-card">
          <strong>太厲害了！本次測驗全數答對，沒有任何錯題！</strong>
          <span>你已經順利掌握「${escapeHtml(record.unitName || "")}」這 ${qSize} 道歷屆考題重點。</span>
        </div>
      `;
      return;
    }

    listEl.innerHTML = wrongItems.map((it) => buildReviewCardHtml(it, true)).join("");
  }

  function renderResultView(record) {
    const qSize = record.items.length;
    $("all-answers-title").textContent = `本次測驗全部題目與解答（共 ${qSize} 題）`;
    $("filter-all").textContent = `全部 ${qSize} 題`;
    renderScoreBanner($("result-score-banner"), record, false);
    renderWrongSection($("result-wrong-list"), $("result-wrong-badge"), record);
    renderResultAllList(record, state.resultFilter);
    updateFilterTabButtons();
  }

  function renderResultAllList(record, filter) {
    const listEl = $("result-all-list");
    let filtered = record.items;
    if (filter === "wrong") filtered = record.items.filter((it) => !it.isCorrect);
    if (filter === "correct") filtered = record.items.filter((it) => it.isCorrect);

    if (filtered.length === 0) {
      listEl.innerHTML = `
        <div class="empty-state" style="padding: 28px 20px;">
          <p style="margin: 0;">此篩選分類下沒有題目。</p>
        </div>
      `;
      return;
    }

    listEl.innerHTML = filtered.map((it) => buildReviewCardHtml(it, false)).join("");
  }

  function updateFilterTabButtons() {
    document.querySelectorAll(".filter-tab").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.filter === state.resultFilter);
    });
  }

  function updateNavBadge() {
    $("nav-history-count").textContent = String(loadHistory().length);
  }

  function renderHomeHistorySummary() {
    const history = loadHistory();
    const container = $("home-history-summary");
    if (history.length === 0) {
      container.innerHTML = `
        <p class="empty-mini-note">目前尚未有測驗紀錄。<br />完成第一次「牛刀小試」後將自動顯示學習統計！</p>
      `;
      return;
    }
    const avg = Math.round(history.reduce((sum, h) => sum + h.score, 0) / history.length);
    const best = Math.max(...history.map((h) => h.score));
    container.innerHTML = `
      <div class="mini-stats-row">
        <div class="mini-stat">
          <strong>${history.length}</strong>
          <span>測驗次數</span>
        </div>
        <div class="mini-stat">
          <strong>${avg} 分</strong>
          <span>平均分數</span>
        </div>
        <div class="mini-stat">
          <strong>${best} 分</strong>
          <span>最高分數</span>
        </div>
      </div>
    `;
  }

  function renderHistoryView() {
    const history = loadHistory();
    const statsGrid = $("history-stats-grid");
    const listEl = $("history-list");
    const clearBtn = $("btn-clear-history");

    if (history.length === 0) {
      statsGrid.hidden = true;
      clearBtn.hidden = true;
      listEl.innerHTML = `
        <div class="empty-state">
          <h3>目前還沒有歷史測驗紀錄</h3>
          <p>選擇任意單元開始「牛刀小試」，送出後系統就會自動幫你記下分數與錯題！</p>
          <button type="button" class="btn btn-primary btn-lg" id="btn-empty-start-quiz">立即開始牛刀小試</button>
        </div>
      `;
      const emptyBtn = $("btn-empty-start-quiz");
      if (emptyBtn) emptyBtn.addEventListener("click", openUnitsView);
      return;
    }

    const totalAttempts = history.length;
    const avgScore = Math.round(history.reduce((sum, h) => sum + h.score, 0) / totalAttempts);
    const bestScore = Math.max(...history.map((h) => h.score));
    const totalAnswered = history.reduce((sum, h) => sum + (h.items ? h.items.length : 0), 0);

    statsGrid.hidden = false;
    clearBtn.hidden = false;
    statsGrid.innerHTML = `
      <div class="stat-card">
        <span class="stat-label">累計測驗次數</span>
        <span class="stat-value accent">${totalAttempts} 次</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">平均分數</span>
        <span class="stat-value">${avgScore} 分</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">最高分數</span>
        <span class="stat-value">${bestScore} 分</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">累計練習題數</span>
        <span class="stat-value">${totalAnswered} 題</span>
      </div>
    `;

    listEl.innerHTML = history
      .map((rec) => {
        const qSize = rec.quizSize || (rec.items ? rec.items.length : 5);
        const tier = getScoreTier(rec.score, qSize);
        const unitTitle = rec.unitDisplayTitle || `單元 ${rec.unitId}：${rec.unitName || ""}`;
        return `
          <article class="history-item">
            <div class="history-item-left">
              <div class="history-score-circle ${tier.tierClass}">
                <strong>${rec.score}</strong>
                <span>分</span>
              </div>
              <div class="history-info">
                <h3>第 ${rec.attemptNumber} 次｜${escapeHtml(unitTitle)}</h3>
                <div class="history-meta">
                  <span>測驗時間：${escapeHtml(formatDateTime(rec.timestamp))}</span>
                  <span>答對 ${rec.correctCount} / ${qSize} 題・答錯 ${rec.wrongCount} 題</span>
                  <span>用時 ${formatDuration(rec.durationSeconds)}</span>
                </div>
              </div>
            </div>
            <div class="history-actions">
              <button type="button" class="btn btn-primary btn-sm" data-view-id="${escapeHtml(rec.id)}">查看題目與錯題</button>
              <button type="button" class="btn btn-ghost btn-sm" data-delete-id="${escapeHtml(rec.id)}" aria-label="刪除此筆紀錄">刪除</button>
            </div>
          </article>
        `;
      })
      .join("");

    listEl.querySelectorAll("[data-view-id]").forEach((btn) => {
      btn.addEventListener("click", () => openHistoryDetail(btn.dataset.viewId));
    });

    listEl.querySelectorAll("[data-delete-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const recId = btn.dataset.deleteId;
        openModal({
          title: "確定要刪除這筆紀錄嗎？",
          body: "刪除後將無法復原此筆測驗明細。",
          buttons: [
            { label: "取消", className: "btn-outline" },
            {
              label: "確定刪除",
              className: "btn-danger",
              onClick: () => deleteHistoryRecord(recId),
            },
          ],
        });
      });
    });
  }

  function openHistoryDetail(recordId) {
    const record = loadHistory().find((item) => item.id === recordId);
    if (!record) {
      showToast("找不到該筆測驗紀錄。");
      return;
    }
    state.viewingHistoryId = recordId;
    const qSize = record.items.length;
    const unitTitle = record.unitDisplayTitle || `單元 ${record.unitId}：${record.unitName || ""}`;
    $("history-detail-meta").textContent = `第 ${record.attemptNumber} 次測驗・${unitTitle}・${formatDateTime(record.timestamp)}`;
    $("history-all-title").textContent = `該次全部 ${qSize} 題作答與解答`;
    renderScoreBanner($("history-detail-banner"), record, true);
    renderWrongSection($("history-detail-wrong-list"), $("history-detail-wrong-badge"), record);
    $("history-detail-all-list").innerHTML = record.items.map((it) => buildReviewCardHtml(it, false)).join("");
    setView("history-detail");
  }

  function bindEvents() {
    $("btn-brand-home").addEventListener("click", () => {
      confirmLeaveQuiz(() => {
        renderHomeHistorySummary();
        setView("home");
      });
    });

    $("nav-home").addEventListener("click", () => {
      confirmLeaveQuiz(() => {
        renderHomeHistorySummary();
        setView("home");
      });
    });

    $("nav-quiz").addEventListener("click", () => {
      if (state.view === "units") return;
      confirmLeaveQuiz(() => {
        openUnitsView();
      });
    });

    $("nav-history").addEventListener("click", () => {
      confirmLeaveQuiz(() => {
        renderHistoryView();
        setView("history");
      });
    });

    $("btn-start-quiz-home").addEventListener("click", openUnitsView);
    $("btn-open-history-home").addEventListener("click", () => {
      renderHistoryView();
      setView("history");
    });

    $("btn-units-back-home").addEventListener("click", () => {
      renderHomeHistorySummary();
      setView("home");
    });

    $("btn-quit-quiz").addEventListener("click", () => {
      confirmLeaveQuiz(() => {
        openUnitsView();
      });
    });

    $("btn-submit-quiz").addEventListener("click", handleSubmitQuizClick);

    document.querySelectorAll(".filter-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!state.currentResult) return;
        state.resultFilter = btn.dataset.filter;
        updateFilterTabButtons();
        renderResultAllList(state.currentResult, state.resultFilter);
      });
    });

    $("btn-retry-quiz").addEventListener("click", () => {
      startQuizForUnit(state.selectedUnitId);
    });

    $("btn-switch-unit").addEventListener("click", openUnitsView);

    $("btn-leave-result").addEventListener("click", () => {
      renderHomeHistorySummary();
      setView("home");
    });

    $("btn-history-new-quiz").addEventListener("click", openUnitsView);

    $("btn-clear-history").addEventListener("click", () => {
      openModal({
        title: "確定要清除全部歷史紀錄嗎？",
        body: "此操作將會移除本機保存的所有歷次測驗成績與錯題紀錄，且無法復原。",
        buttons: [
          { label: "取消", className: "btn-outline" },
          {
            label: "全部清除",
            className: "btn-danger",
            onClick: clearAllHistory,
          },
        ],
      });
    });

    $("btn-back-to-history").addEventListener("click", () => {
      renderHistoryView();
      setView("history");
    });

    $("btn-detail-back").addEventListener("click", () => {
      renderHistoryView();
      setView("history");
    });

    $("btn-detail-retry").addEventListener("click", () => {
      const rec = loadHistory().find((item) => item.id === state.viewingHistoryId);
      const targetUnit = rec && rec.unitId ? rec.unitId : UNIT_ALL_ID;
      startQuizForUnit(targetUnit);
    });

    $("modal-backdrop").addEventListener("click", (e) => {
      if (e.target === $("modal-backdrop")) closeModal();
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !$("modal-backdrop").hidden) closeModal();
    });
  }

  function init() {
    $("home-total-questions").textContent = `${ALL_QUESTIONS.length} 題`;
    updateNavBadge();
    renderHomeHistorySummary();
    bindEvents();
  }

  init();
})();
