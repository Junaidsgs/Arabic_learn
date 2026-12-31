(() => {
  'use strict';

  const STORAGE_KEY = 'quranic_arabic_studio_v1';
  const COURSE = window.COURSE_DATA;
  const CONTENT = window.COURSE_CONTENT || { lessons: {}, checkpoints: {} };

  // Flatten ALL 40 lessons' vocabulary with stable unique IDs (compatible with existing L1-5 IDs!)
  const ALL_VOCAB = [];
  for (let lNum = 1; lNum <= 40; lNum++) {
    const lessonObj = CONTENT.lessons[lNum];
    const items = lessonObj?.vocab || [];
    items.forEach((v, idx) => {
      ALL_VOCAB.push({
        id: `l${lNum}_v${idx}`,
        lesson: lNum,
        phase: lNum <= 10 ? 1 : lNum <= 25 ? 2 : 3,
        ...v
      });
    });
  }

  // Ordered sequence of all practice items (L1..L5, CP1, L6..L10, CP2, ..., L40, CP8)
  const PRACTICE_SEQUENCE = [];
  COURSE.lessons.forEach((l) => {
    PRACTICE_SEQUENCE.push({
      key: String(l.id),
      type: 'lesson',
      id: l.id,
      phase: l.phase,
      label: `Lesson ${l.id}: ${l.title}`
    });
    const cp = COURSE.checkpoints.find((c) => c.afterLesson === l.id);
    if (cp) {
      PRACTICE_SEQUENCE.push({
        key: `cp${cp.id}`,
        type: 'checkpoint',
        id: cp.id,
        phase: l.phase,
        label: `★ ${cp.title} (${cp.span})`
      });
    }
  });

  // Build default persistent state (seeded from study_tracker.md & vocab_bank.md)
  function buildDefaultState() {
    const completedLessons = {};
    COURSE.lessons.forEach((l) => {
      if (l.defaultDone) completedLessons[l.id] = true;
    });

    const masteredVocab = {};
    ALL_VOCAB.forEach((v) => {
      if (v.defaultDone) masteredVocab[v.id] = true;
    });

    return {
      theme: 'light',
      arScale: 1,
      completedLessons,
      completedCheckpoints: {},
      checkpointScores: {},
      masteredVocab,
      completedSurahs: {},
      customSurahs: [],
      sessions: COURSE.initialSessions.map((s) => ({ ...s })),
      quizBestScores: {},
      lastPdf: { category: 'study_packs', path: 'study_packs/Lesson_02_Study_Pack.pdf', page: 1 }
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return buildDefaultState();
      const parsed = JSON.parse(raw);
      return { ...buildDefaultState(), ...parsed };
    } catch {
      return buildDefaultState();
    }
  }

  let state = loadState();
  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      console.warn('Could not persist state', e);
    }
  }

  // Ephemeral UI State
  const ui = {
    activeTab: 'roadmap',
    phaseFilter: 'all',
    lessonQuery: '',
    vocabMode: 'cards',
    vocabScope: 'l2', // Default to current lesson (Lesson 2) for snappy study!
    vocabStatus: 'all',
    vocabQuery: '',
    vocabListLimit: 60,
    deckIndex: 0,
    deckFlipped: false,
    deckEnglishFirst: false,
    deckShowTr: true,
    deckOrder: null,
    practiceKey: '2', // Current lesson: Lesson 2
    practiceSub: 'summary',
    revealedExercises: {},
    quizSession: {},
    pdf: {
      doc: null,
      path: null,
      page: 1,
      totalPages: 1,
      zoom: 1,
      rendering: false,
      pendingPage: null
    }
  };

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function hasArabic(str) {
    return /[\u0600-\u06FF]/.test(String(str ?? ''));
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
  }

  function applyThemeAndScale() {
    document.documentElement.setAttribute('data-theme', state.theme || 'light');
    document.documentElement.style.setProperty('--ar-scale', String(state.arScale || 1));
    const metaTheme = $('#metaThemeColor');
    if (metaTheme) metaTheme.setAttribute('content', state.theme === 'dark' ? '#0E1621' : '#162A42');
  }

  function switchTab(tabName) {
    ui.activeTab = tabName;
    $$('.tab-view').forEach((v) => v.classList.toggle('active', v.dataset.tab === tabName));
    $$('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.target === tabName));
    window.scrollTo({ top: 0, behavior: 'instant' });

    if (tabName === 'roadmap') renderRoadmap();
    else if (tabName === 'vocab') renderVocab();
    else if (tabName === 'practice') renderPractice();
    else if (tabName === 'reader') ensureReaderLoaded();
    else if (tabName === 'tracker') renderTracker();
  }

  // =========================================================================
  // TAB 1: HOME / ROADMAP
  // =========================================================================
  function getNextLesson() {
    return COURSE.lessons.find((l) => !state.completedLessons[l.id]) || COURSE.lessons[COURSE.lessons.length - 1];
  }

  function renderHeroDashboard() {
    const total = COURSE.lessons.length;
    const doneCount = COURSE.lessons.filter((l) => state.completedLessons[l.id]).length;
    const pct = Math.round((doneCount / total) * 100);
    const vocabMastered = ALL_VOCAB.filter((v) => state.masteredVocab[v.id]).length;
    const cpDone = COURSE.checkpoints.filter((c) => state.completedCheckpoints[c.id]).length;
    const nextLesson = getNextLesson();

    const r = 32;
    const circ = 2 * Math.PI * r;
    const dashOffset = circ - (pct / 100) * circ;
    const phaseObj = COURSE.phases.find((p) => p.id === nextLesson.phase) || COURSE.phases[0];

    $('#heroDashboard').innerHTML = `
      <div class="hero-card">
        <div class="hero-top">
          <div class="progress-ring-wrap">
            <svg width="78" height="78" viewBox="0 0 78 78">
              <circle cx="39" cy="39" r="${r}" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="6.5"/>
              <circle cx="39" cy="39" r="${r}" fill="none" stroke="#E2B85E" stroke-width="6.5"
                stroke-linecap="round" stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${dashOffset.toFixed(1)}"/>
            </svg>
            <div class="ring-center">
              <span class="ring-pct">${pct}%</span>
              <span class="ring-lbl">${doneCount}/${total}</span>
            </div>
          </div>
          <div class="hero-meta">
            <span class="hero-phase">${esc(phaseObj.name)} • ${esc(phaseObj.subtitle)}</span>
            <div class="hero-stats-row">
              <div class="hero-stat">
                <strong>${vocabMastered}/${ALL_VOCAB.length}</strong>
                <span>Vocab Mastered</span>
              </div>
              <div class="hero-stat">
                <strong>${cpDone}/8</strong>
                <span>Checkpoints</span>
              </div>
            </div>
          </div>
        </div>

        <div class="up-next-box">
          <div class="up-next-info">
            <div class="up-next-kicker">Up Next • Lesson ${nextLesson.id}</div>
            <div class="up-next-title">${esc(nextLesson.title)}</div>
          </div>
          <div class="up-next-btns">
            <button class="btn-gold" data-open-practice="${nextLesson.id}">Study</button>
            <button class="btn-chip" style="background:rgba(255,255,255,0.14);border-color:rgba(255,255,255,0.22);color:#fff" data-open-vocab="l${nextLesson.id}">Cards</button>
            <button class="btn-chip" style="background:rgba(255,255,255,0.14);border-color:rgba(255,255,255,0.22);color:#fff" data-open-pdf="study_packs" data-pdf-path="${esc(nextLesson.studyPack)}" data-pdf-page="1">PDF</button>
          </div>
        </div>
      </div>
    `;
  }

  function renderRoadmap() {
    renderHeroDashboard();
    const nextLesson = getNextLesson();
    const q = ui.lessonQuery.trim().toLowerCase();

    const filtered = COURSE.lessons.filter((l) => {
      const isDone = !!state.completedLessons[l.id];
      if (ui.phaseFilter === 'remaining' && isDone) return false;
      if (ui.phaseFilter === 'done' && !isDone) return false;
      if (['1', '2', '3'].includes(ui.phaseFilter) && String(l.phase) !== ui.phaseFilter) return false;
      if (q) {
        const hay = `lesson ${l.id} ${l.title}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (!filtered.length) {
      $('#roadmapList').innerHTML = `<div class="empty-state">No lessons match this filter.</div>`;
    } else {
      let html = '';
      let lastPhase = null;
      filtered.forEach((l) => {
        if (l.phase !== lastPhase) {
          lastPhase = l.phase;
          const pInfo = COURSE.phases.find((p) => p.id === l.phase);
          html += `
            <div class="phase-divider">
              <h3>${esc(pInfo.name)}: ${esc(pInfo.subtitle)}</h3>
              <span>${esc(pInfo.range)}</span>
            </div>
          `;
        }

        const isDone = !!state.completedLessons[l.id];
        const isNext = l.id === nextLesson.id && !isDone;
        const bestQuiz = state.quizBestScores[`l${l.id}`];
        const summaryPage = l.studyPackSections?.find((s) => s.label === 'Summary')?.page || 5;
        const lVocab = CONTENT.lessons[l.id]?.vocab || [];
        const lVocabDone = lVocab.filter((_, idx) => state.masteredVocab[`l${l.id}_v${idx}`]).length;

        html += `
          <article class="lesson-card ${isDone ? 'done' : ''} ${isNext ? 'up-next' : ''}">
            <div class="lesson-top">
              <button class="check-btn ${isDone ? 'checked' : ''}" data-toggle-lesson="${l.id}" aria-label="Mark Lesson ${l.id} completed">
                ${isDone ? '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
              </button>
              <div class="lesson-body">
                <div class="lesson-head-line">
                  <span class="lesson-num">Lesson ${l.id}</span>
                  ${isNext ? '<span class="tag-next">Up Next</span>' : ''}
                  <span class="badge-soft">${lVocabDone}/${lVocab.length} words</span>
                  ${bestQuiz ? `<span class="tag-interactive">Quiz: ${esc(bestQuiz)}</span>` : ''}
                </div>
                <h4 class="lesson-title">${esc(l.title)}</h4>
                <div class="lesson-actions">
                  <button class="btn-chip gold" data-open-practice="${l.id}">✦ Study</button>
                  <button class="btn-chip" data-open-vocab="l${l.id}">Cards</button>
                  <button class="btn-chip accent" data-open-pdf="study_packs" data-pdf-path="${esc(l.studyPack)}" data-pdf-page="1">Study Pack</button>
                  <button class="btn-chip" data-open-pdf="study_packs" data-pdf-path="${esc(l.studyPack)}" data-pdf-page="${summaryPage}">Summary</button>
                </div>
              </div>
            </div>
          </article>
        `;

        if (!q && ui.phaseFilter !== 'done' && ui.phaseFilter !== 'remaining') {
          const cp = COURSE.checkpoints.find((c) => c.afterLesson === l.id);
          if (cp) {
            const cpDone = !!state.completedCheckpoints[cp.id];
            const cpScore = state.checkpointScores[cp.id] || state.quizBestScores[`cp${cp.id}`] || '';
            html += `
              <div class="checkpoint-card">
                <div class="cp-top">
                  <button class="check-btn ${cpDone ? 'checked' : ''}" data-toggle-cp="${cp.id}" aria-label="Mark Checkpoint ${cp.id} done">
                    ${cpDone ? '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
                  </button>
                  <div class="lesson-body">
                    <div class="cp-title">★ ${esc(cp.title)} (${esc(cp.span)})</div>
                    <div class="cp-sub">50-point Cumulative Review Exam</div>
                  </div>
                  <input type="text" class="cp-score-input" data-cp-score="${cp.id}" value="${esc(cpScore)}" placeholder="__/50" aria-label="Checkpoint ${cp.id} score" />
                </div>
                <div class="lesson-actions" style="margin-left: 37px;">
                  <button class="btn-chip gold" data-open-practice="cp${cp.id}">✦ Interactive Exam</button>
                  <button class="btn-chip accent" data-open-pdf="quizzes" data-pdf-path="${esc(cp.quizPdf)}" data-pdf-page="1">Quiz PDF</button>
                  <button class="btn-chip" data-open-pdf="quizzes" data-pdf-path="${esc(cp.quizPdf)}" data-pdf-page="4">Answer Key</button>
                </div>
              </div>
            `;
          }
        }
      });
      $('#roadmapList').innerHTML = html;
    }
  }

  // =========================================================================
  // TAB 2: VOCABULARY STUDIO & FLASHCARDS (ALL 40 LESSONS — 1,036 WORDS!)
  // =========================================================================
  function populateVocabScopeSelect() {
    const sel = $('#vocabScopeSelect');
    if (sel.options.length > 0) {
      sel.value = ui.vocabScope;
      return;
    }
    const p1Count = ALL_VOCAB.filter((v) => v.phase === 1).length;
    const p2Count = ALL_VOCAB.filter((v) => v.phase === 2).length;
    const p3Count = ALL_VOCAB.filter((v) => v.phase === 3).length;

    let html = `
      <optgroup label="Course & Phases">
        <option value="all">All 40 Lessons (${ALL_VOCAB.length} words)</option>
        <option value="p1">Phase 1: Lessons 1–10 (${p1Count} words)</option>
        <option value="p2">Phase 2: Lessons 11–25 (${p2Count} words)</option>
        <option value="p3">Phase 3: Lessons 26–40 (${p3Count} words)</option>
      </optgroup>
    `;

    COURSE.phases.forEach((p) => {
      const pLessons = COURSE.lessons.filter((l) => l.phase === p.id);
      html += `<optgroup label="${esc(p.name)}: ${esc(p.subtitle)}">`;
      pLessons.forEach((l) => {
        const cnt = (CONTENT.lessons[l.id]?.vocab || []).length;
        html += `<option value="l${l.id}">L${String(l.id).padStart(2, '0')} — ${esc(l.title)} (${cnt})</option>`;
      });
      html += `</optgroup>`;
    });

    sel.innerHTML = html;
    sel.value = ui.vocabScope;
  }

  function getFilteredVocab() {
    const q = ui.vocabQuery.trim().toLowerCase();
    return ALL_VOCAB.filter((v) => {
      if (ui.vocabScope === 'p1' && v.phase !== 1) return false;
      if (ui.vocabScope === 'p2' && v.phase !== 2) return false;
      if (ui.vocabScope === 'p3' && v.phase !== 3) return false;
      if (ui.vocabScope.startsWith('l')) {
        const target = Number(ui.vocabScope.slice(1));
        if (v.lesson !== target) return false;
      }
      const isMastered = !!state.masteredVocab[v.id];
      if (ui.vocabStatus === 'mastered' && !isMastered) return false;
      if (ui.vocabStatus === 'review' && isMastered) return false;
      if (ui.vocabMode === 'list' && q) {
        const hay = `${v.ar} ${v.plural} ${v.root} ${v.tr} ${v.en} ${v.notes} lesson ${v.lesson}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderVocab() {
    populateVocabScopeSelect();
    const masteredTotal = ALL_VOCAB.filter((v) => state.masteredVocab[v.id]).length;
    $('#vocabSubtitle').textContent = `${masteredTotal} / ${ALL_VOCAB.length} total words mastered across 40 lessons`;

    const items = getFilteredVocab();
    $('#flashcardStage').classList.toggle('hidden', ui.vocabMode !== 'cards');
    $('#vocabListStage').classList.toggle('hidden', ui.vocabMode !== 'list');

    if (ui.vocabMode === 'cards') renderFlashcardDeck(items);
    else renderVocabList(items);
  }

  function renderFlashcardDeck(items) {
    const stage = $('#flashcardStage');
    if (!items.length) {
      stage.innerHTML = `<div class="empty-state"><strong>No cards in this filter!</strong><br/>Switch to "All Words" or choose another lesson.</div>`;
      return;
    }

    let deck = items;
    if (ui.deckOrder && ui.deckOrder.length === items.length) {
      const map = new Map(items.map((x) => [x.id, x]));
      const ordered = ui.deckOrder.map((id) => map.get(id)).filter(Boolean);
      if (ordered.length === items.length) deck = ordered;
    }

    if (ui.deckIndex >= deck.length) ui.deckIndex = 0;
    if (ui.deckIndex < 0) ui.deckIndex = deck.length - 1;

    const card = deck[ui.deckIndex];
    const isMastered = !!state.masteredVocab[card.id];
    const pct = Math.round(((ui.deckIndex + 1) / deck.length) * 100);

    const frontContent = ui.deckEnglishFirst
      ? `
        <div class="card-en">${esc(card.en)}</div>
        ${card.notes ? `<div class="card-note">${esc(card.notes)}</div>` : ''}
      `
      : `
        <div class="ar ar-xl">${esc(card.ar)}</div>
        ${ui.deckShowTr ? `<div class="card-tr">${esc(card.tr)}</div>` : ''}
      `;

    const backContent = ui.deckEnglishFirst
      ? `
        <div class="ar ar-xl">${esc(card.ar)}</div>
        <div class="card-tr">${esc(card.tr)}</div>
        ${card.plural && card.plural !== '—' ? `<div class="card-plural-row">Forms / Plural: <span class="ar ar-sm">${esc(card.plural)}</span></div>` : ''}
      `
      : `
        <div class="card-en">${esc(card.en)}</div>
        <div class="card-tr">${esc(card.tr)}</div>
        ${card.plural && card.plural !== '—' ? `<div class="card-plural-row">Forms / Plural: <span class="ar ar-sm">${esc(card.plural)}</span></div>` : ''}
        ${card.notes ? `<div class="card-note">${esc(card.notes)}</div>` : ''}
      `;

    stage.innerHTML = `
      <div class="deck-topbar">
        <span class="badge-soft">Card ${ui.deckIndex + 1} / ${deck.length}</span>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button class="btn-chip ${ui.deckEnglishFirst ? 'accent' : ''}" id="deckDirBtn">${ui.deckEnglishFirst ? 'EN → AR' : 'AR → EN'}</button>
          <button class="btn-chip ${ui.deckShowTr ? 'accent' : ''}" id="deckTrBtn">Translit</button>
          <button class="btn-chip" id="deckShuffleBtn">⇄ Shuffle</button>
        </div>
      </div>

      <div class="deck-progress-bar"><div class="deck-progress-fill" style="width:${pct}%"></div></div>

      <div class="flashcard-scene" id="flashcardScene">
        <div class="flashcard ${ui.deckFlipped ? 'flipped' : ''}" id="activeFlashcard">
          <div class="card-face front">
            <div class="card-meta-top">
              <span>L${card.lesson} • ${esc(card.category)}</span>
              ${card.root && card.root !== '—' ? `<span class="card-root-badge">${esc(card.root)}</span>` : ''}
            </div>
            ${frontContent}
            <span class="tap-hint">${isMastered ? '✓ Mastered • ' : ''}Tap card to flip</span>
          </div>
          <div class="card-face back">
            <div class="card-meta-top">
              <span>L${card.lesson} • Answer</span>
              ${card.root && card.root !== '—' ? `<span class="card-root-badge">Root: ${esc(card.root)}</span>` : ''}
            </div>
            ${backContent}
            <span class="tap-hint">Swipe or tap below to continue</span>
          </div>
        </div>
      </div>

      <div class="deck-actions">
        <button class="btn-review" id="cardReviewBtn">↺ Review Again</button>
        <button class="btn-gotit" id="cardGotItBtn">✓ Got It!</button>
      </div>

      <div class="deck-nav-row">
        <button class="btn-chip" id="cardPrevBtn">◀ Prev</button>
        <span class="muted small">Swipe left = Review • right = Got It</span>
        <button class="btn-chip" id="cardNextBtn">Next ▶</button>
      </div>
    `;

    const cardEl = $('#activeFlashcard');
    cardEl.addEventListener('click', () => {
      ui.deckFlipped = !ui.deckFlipped;
      cardEl.classList.toggle('flipped', ui.deckFlipped);
    });

    let touchStartX = 0;
    let touchStartY = 0;
    const scene = $('#flashcardScene');
    scene.addEventListener('touchstart', (e) => {
      touchStartX = e.changedTouches[0].clientX;
      touchStartY = e.changedTouches[0].clientY;
    }, { passive: true });
    scene.addEventListener('touchend', (e) => {
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.3) {
        if (dx > 0) markCardAndAdvance(card.id, true, deck.length);
        else markCardAndAdvance(card.id, false, deck.length);
      }
    }, { passive: true });

    $('#cardReviewBtn').addEventListener('click', () => markCardAndAdvance(card.id, false, deck.length));
    $('#cardGotItBtn').addEventListener('click', () => markCardAndAdvance(card.id, true, deck.length));
    $('#cardPrevBtn').addEventListener('click', () => {
      ui.deckFlipped = false;
      ui.deckIndex = (ui.deckIndex - 1 + deck.length) % deck.length;
      renderVocab();
    });
    $('#cardNextBtn').addEventListener('click', () => {
      ui.deckFlipped = false;
      ui.deckIndex = (ui.deckIndex + 1) % deck.length;
      renderVocab();
    });
    $('#deckDirBtn').addEventListener('click', () => {
      ui.deckEnglishFirst = !ui.deckEnglishFirst;
      ui.deckFlipped = false;
      renderVocab();
    });
    $('#deckTrBtn').addEventListener('click', () => {
      ui.deckShowTr = !ui.deckShowTr;
      renderVocab();
    });
    $('#deckShuffleBtn').addEventListener('click', () => {
      const ids = items.map((x) => x.id);
      for (let i = ids.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [ids[i], ids[j]] = [ids[j], ids[i]];
      }
      ui.deckOrder = ids;
      ui.deckIndex = 0;
      ui.deckFlipped = false;
      showToast('Deck shuffled');
      renderVocab();
    });
  }

  function markCardAndAdvance(cardId, mastered, totalLen) {
    if (mastered) state.masteredVocab[cardId] = true;
    else delete state.masteredVocab[cardId];
    saveState();
    ui.deckFlipped = false;
    if (ui.vocabStatus === 'all') {
      ui.deckIndex = (ui.deckIndex + 1) % Math.max(1, totalLen);
    }
    showToast(mastered ? 'Marked as mastered ✓' : 'Kept for review');
    renderVocab();
  }

  function renderVocabList(items) {
    const container = $('#vocabListItems');
    if (!items.length) {
      container.innerHTML = `<div class="empty-state">No vocabulary words match your filter.</div>`;
      return;
    }

    const visible = items.slice(0, ui.vocabListLimit);
    let html = visible.map((v) => {
      const done = !!state.masteredVocab[v.id];
      return `
        <div class="vocab-item">
          <button class="check-btn ${done ? 'checked' : ''}" data-toggle-vocab="${v.id}" aria-label="Toggle mastered">
            ${done ? '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
          </button>
          <div class="vocab-item-main">
            <div class="vocab-item-ar-row">
              <span class="vocab-item-en">${esc(v.en)}</span>
              <span class="ar ar-md">${esc(v.ar)}</span>
            </div>
            <div class="vocab-item-meta">
              <strong>L${v.lesson}</strong> • <em>${esc(v.tr)}</em>
              ${v.plural && v.plural !== '—' ? ` • <span class="ar ar-sm">${esc(v.plural)}</span>` : ''}
              ${v.root && v.root !== '—' ? ` • Root: <span class="ar">${esc(v.root)}</span>` : ''}
              ${v.notes ? ` • ${esc(v.notes)}` : ''}
            </div>
          </div>
        </div>
      `;
    }).join('');

    if (items.length > visible.length) {
      const rem = items.length - visible.length;
      html += `
        <div class="load-more-wrap">
          <button class="btn-secondary" id="loadMoreVocabBtn">Show more (${rem} remaining)</button>
        </div>
      `;
    }

    container.innerHTML = html;
    const moreBtn = $('#loadMoreVocabBtn');
    if (moreBtn) {
      moreBtn.addEventListener('click', () => {
        ui.vocabListLimit += 80;
        renderVocab();
      });
    }
  }

  // =========================================================================
  // TAB 3: INTERACTIVE PRACTICE (ALL 40 LESSONS + ALL 8 CHECKPOINTS!)
  // =========================================================================
  function populatePracticeSelect() {
    const sel = $('#practiceSelect');
    if (sel.options.length > 0) {
      sel.value = ui.practiceKey;
      return;
    }

    let html = '';
    COURSE.phases.forEach((p) => {
      const groupItems = PRACTICE_SEQUENCE.filter((item) => item.phase === p.id);
      html += `<optgroup label="${esc(p.name)}: ${esc(p.subtitle)}">`;
      groupItems.forEach((item) => {
        html += `<option value="${esc(item.key)}">${esc(item.label)}</option>`;
      });
      html += `</optgroup>`;
    });
    sel.innerHTML = html;
    sel.value = ui.practiceKey;
  }

  function renderPractice() {
    populatePracticeSelect();
    const seqIdx = PRACTICE_SEQUENCE.findIndex((x) => x.key === ui.practiceKey);
    $('#practicePrevBtn').disabled = seqIdx <= 0;
    $('#practiceNextBtn').disabled = seqIdx < 0 || seqIdx >= PRACTICE_SEQUENCE.length - 1;

    const isCp = ui.practiceKey.startsWith('cp');
    $('#practiceSubModeBar').classList.toggle('hidden', isCp);
    if (!isCp) {
      $$('#practiceSubModeBar .seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.sub === ui.practiceSub));
    }

    if (isCp) {
      const cpNum = Number(ui.practiceKey.slice(2));
      const cpMeta = COURSE.checkpoints.find((c) => c.id === cpNum);
      const cpQuiz = CONTENT.checkpoints[ui.practiceKey];
      renderInteractiveQuiz(ui.practiceKey, cpQuiz, cpMeta?.quizPdf || '', 1);
      return;
    }

    const lessonNum = Number(ui.practiceKey);
    const lessonMeta = COURSE.lessons.find((l) => l.id === lessonNum);
    const lesson = CONTENT.lessons[lessonNum];
    if (!lesson) {
      $('#practiceStage').innerHTML = `<div class="empty-state">Lesson data unavailable.</div>`;
      return;
    }

    if (ui.practiceSub === 'summary') renderCheatSheet(lesson, lessonMeta);
    else if (ui.practiceSub === 'exercises') renderExercises(lesson);
    else {
      const quizPage = lessonMeta?.studyPackSections?.find((s) => s.label === 'Quiz')?.page || 6;
      renderInteractiveQuiz(`l${lessonNum}`, lesson.quiz, lessonMeta?.studyPack || '', quizPage);
    }
  }

  function renderCheatSheet(lesson, lessonMeta) {
    const s = lesson.summary;
    const pdfPath = lessonMeta?.studyPack || `study_packs/Lesson_${String(lesson.lesson).padStart(2, '0')}_Study_Pack.pdf`;

    let html = `
      <div class="card-panel" style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
        <div style="flex:1;min-width:170px;">
          <div class="lesson-num">Lesson ${lesson.lesson} • ${esc(lesson.book_pages)}</div>
          <h3 style="margin:2px 0 0;">${esc(lesson.title)}</h3>
        </div>
        <div style="display:flex;gap:6px;">
          <button class="btn-chip gold" data-open-vocab="l${lesson.lesson}">Cards (${lesson.vocab.length})</button>
          <button class="btn-chip accent" data-open-pdf="study_packs" data-pdf-path="${esc(pdfPath)}" data-pdf-page="1">Full PDF</button>
        </div>
      </div>
    `;

    (s.rules || []).forEach((r, idx) => {
      html += `
        <div class="rule-card">
          <div class="rule-head">
            <span class="rule-num">${idx + 1}</span>
            <h4 class="rule-title">${esc(r.title)}</h4>
          </div>
          <p class="rule-body">${esc(r.summary)}</p>
          ${(r.example_ar || r.example_en) ? `
            <div class="rule-example">
              <span class="muted small">${esc(r.example_en)}</span>
              <span class="ar ar-md">${esc(r.example_ar)}</span>
            </div>
          ` : ''}
        </div>
      `;
    });

    if (s.traps && s.traps.length) {
      html += `
        <div class="trap-box">
          <h3>⚠ Traps to Never Fall Into</h3>
          <ul>${s.traps.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
        </div>
      `;
    }

    if (s.self_check && s.self_check.question) {
      html += `
        <div class="card-panel">
          <div class="panel-head">
            <h3>60-Second Self-Check</h3>
            <button class="btn-chip gold" id="toggleSelfCheckBtn">Reveal Answer</button>
          </div>
          <p class="small" style="margin:0 0 8px;">${esc(s.self_check.question)}</p>
          <div id="selfCheckAnswer" class="ex-reveal-area hidden">
            <div class="ex-answer-en">${esc(s.self_check.answer)}</div>
          </div>
        </div>
      `;
    }

    $('#practiceStage').innerHTML = html;
    const scBtn = $('#toggleSelfCheckBtn');
    if (scBtn) {
      scBtn.addEventListener('click', () => {
        const ans = $('#selfCheckAnswer');
        const showing = !ans.classList.contains('hidden');
        ans.classList.toggle('hidden');
        scBtn.textContent = showing ? 'Reveal Answer' : 'Hide Answer';
      });
    }
  }

  function renderExercises(lesson) {
    const exs = lesson.exercises || [];
    const keyPrefix = `l${lesson.lesson}_ex_`;
    const revealedCount = exs.filter((e) => ui.revealedExercises[keyPrefix + e.num]).length;

    let html = `
      <div class="deck-topbar">
        <span class="badge-soft">${exs.length} Qur'anic Exercises (${revealedCount} revealed)</span>
        <div style="display:flex;gap:6px;">
          <button class="btn-chip" id="revealAllExBtn">Reveal All</button>
          <button class="btn-chip" id="hideAllExBtn">Hide All</button>
        </div>
      </div>
    `;

    exs.forEach((ex) => {
      const k = keyPrefix + ex.num;
      const shown = !!ui.revealedExercises[k];
      html += `
        <div class="exercise-card">
          <div class="ex-top">
            <span class="lesson-num">#${esc(ex.num)}</span>
            ${ex.ref ? `<span class="ex-ref">${esc(ex.ref)}</span>` : ''}
          </div>
          <div class="ex-ar ar ar-lg">${esc(ex.ar)}</div>
          <button class="btn-chip ${shown ? '' : 'accent'}" data-toggle-ex="${esc(k)}">
            ${shown ? 'Hide Translation' : 'Tap to Check Translation'}
          </button>
          <div class="ex-reveal-area ${shown ? '' : 'hidden'}">
            <div class="ex-answer-en">${esc(ex.en)}</div>
            ${ex.tr ? `<div class="ex-answer-tr">${esc(ex.tr)}</div>` : ''}
            ${ex.note ? `<div class="ex-answer-note">Grammar: ${esc(ex.note)}</div>` : ''}
          </div>
        </div>
      `;
    });

    $('#practiceStage').innerHTML = html;

    $('#revealAllExBtn').addEventListener('click', () => {
      exs.forEach((e) => { ui.revealedExercises[keyPrefix + e.num] = true; });
      renderPractice();
    });
    $('#hideAllExBtn').addEventListener('click', () => {
      exs.forEach((e) => { delete ui.revealedExercises[keyPrefix + e.num]; });
      renderPractice();
    });
  }

  function getQuizState(quizKey) {
    if (!ui.quizSession[quizKey]) {
      ui.quizSession[quizKey] = {
        mcqChosen: {},
        revealed: {},
        selfMarks: {}
      };
    }
    return ui.quizSession[quizKey];
  }

  function computeQuizScore(quiz, qState) {
    let earned = 0;
    let graded = 0;
    (quiz.mcq || []).forEach((q) => {
      if (qState.mcqChosen[q.num] !== undefined) {
        graded++;
        if (qState.mcqChosen[q.num] === q.answer_index) earned++;
      }
    });
    Object.values(qState.selfMarks).forEach((val) => {
      graded++;
      if (val === true) earned++;
    });
    const maxPoints =
      (quiz.vocab_recall?.length || 0) +
      (quiz.mcq?.length || 0) +
      (quiz.translations?.length || 0) +
      (quiz.active_recall?.length || 0) +
      (quiz.section5?.length || 0);
    return { earned, graded, maxPoints };
  }

  function renderInteractiveQuiz(quizKey, quiz, pdfPath, pdfPage = 1) {
    if (!quiz) {
      $('#practiceStage').innerHTML = `<div class="empty-state">Quiz unavailable.</div>`;
      return;
    }
    const qState = getQuizState(quizKey);
    const { earned, graded, maxPoints } = computeQuizScore(quiz, qState);
    const isCp = quizKey.startsWith('cp');

    if (graded >= 5) {
      const prev = state.quizBestScores[quizKey];
      const prevNum = prev ? parseInt(prev.split('/')[0], 10) : -1;
      if (earned > prevNum) {
        state.quizBestScores[quizKey] = `${earned}/${maxPoints}`;
        saveState();
      }
    }

    let html = `
      <div class="quiz-score-banner">
        <div>
          <div style="font-size:0.74rem;color:#E8C471;font-weight:700;text-transform:uppercase;">${isCp ? esc(quiz.title) : 'Live Score'}</div>
          <div style="font-size:1.3rem;font-weight:800;">${earned} / ${maxPoints} <span style="font-size:0.8rem;font-weight:500;opacity:0.78;">(${graded} graded)</span></div>
        </div>
        <div style="display:flex;gap:6px;">
          <button class="btn-chip" style="background:rgba(255,255,255,0.14);border-color:rgba(255,255,255,0.2);color:#fff" id="resetQuizBtn">↺ Reset</button>
          <button class="btn-gold" data-open-pdf="${isCp ? 'quizzes' : 'study_packs'}" data-pdf-path="${esc(pdfPath)}" data-pdf-page="${pdfPage}">PDF</button>
        </div>
      </div>
    `;

    // Section 1: Auto-Graded Grammar MCQ
    html += `<div class="quiz-section-title">Grammar Check — Auto-Graded MCQ (${quiz.mcq.length} pts)</div>`;
    quiz.mcq.forEach((q) => {
      const chosen = qState.mcqChosen[q.num];
      const answered = chosen !== undefined;
      html += `
        <div class="mcq-card">
          <div class="mcq-q">#${q.num}. ${esc(q.question)}</div>
          <div class="mcq-options">
            ${q.options.map((opt, idx) => {
              let cls = '';
              if (answered) {
                if (idx === q.answer_index) cls = 'correct';
                else if (idx === chosen) cls = 'wrong';
              }
              return `
                <button class="mcq-opt ${cls}" data-quiz-key="${esc(quizKey)}" data-mcq-num="${q.num}" data-opt-idx="${idx}">
                  <span>${String.fromCharCode(65 + idx)})</span>
                  <span class="${hasArabic(opt) ? 'ar ar-sm' : ''}" style="flex:1;">${esc(opt)}</span>
                  ${answered && idx === q.answer_index ? '<span>✓</span>' : ''}
                  ${answered && idx === chosen && idx !== q.answer_index ? '<span>✗</span>' : ''}
                </button>
              `;
            }).join('')}
          </div>
          ${answered ? `<div class="mcq-explain"><strong>Explanation:</strong> ${esc(q.explanation)}</div>` : ''}
        </div>
      `;
    });

    const renderSelfCard = (itemKey, topLeft, topRight, promptHtml, answerHtml) => {
      const revealed = !!qState.revealed[itemKey];
      const mark = qState.selfMarks[itemKey];
      return `
        <div class="mcq-card">
          <div class="ex-top">
            <span class="lesson-num">${topLeft}</span>
            ${topRight ? `<span class="ex-ref">${topRight}</span>` : ''}
          </div>
          ${promptHtml}
          ${!revealed
            ? `<button class="btn-chip accent" data-quiz-reveal="${esc(quizKey)}|${esc(itemKey)}">Show Answer</button>`
            : `
              <div class="ex-reveal-area">
                ${answerHtml}
                <div class="self-grade-row">
                  <button class="btn-chip ${mark === true ? 'accent' : ''}" style="${mark === true ? 'background:var(--emerald);border-color:var(--emerald);color:#fff' : ''}" data-quiz-mark="${esc(quizKey)}|${esc(itemKey)}|1">✓ Got it (+1)</button>
                  <button class="btn-chip ${mark === false ? 'accent' : ''}" style="${mark === false ? 'background:var(--danger);border-color:var(--danger);color:#fff' : ''}" data-quiz-mark="${esc(quizKey)}|${esc(itemKey)}|0">✗ Missed</button>
                </div>
              </div>
            `
          }
        </div>
      `;
    };

    // Vocabulary Recall
    html += `<div class="quiz-section-title">Vocabulary Recall (${quiz.vocab_recall.length} pts)</div>`;
    quiz.vocab_recall.forEach((v) => {
      html += renderSelfCard(
        `vr_${v.num}`,
        `#${v.num}`,
        v.lesson || 'Vocab',
        `<div class="ex-ar ar ar-lg">${esc(v.ar)}</div>`,
        `<div class="ex-answer-en">${esc(v.answer)}</div>`
      );
    });

    // Quranic Translation
    html += `<div class="quiz-section-title">Qur'anic Translation (${quiz.translations.length} pts)</div>`;
    quiz.translations.forEach((t) => {
      html += renderSelfCard(
        `tr_${t.num}`,
        `#${t.num}`,
        t.ref || '',
        `<div class="ex-ar ar ar-lg">${esc(t.ar)}</div>`,
        `<div class="ex-answer-en">${esc(t.answer)}</div>`
      );
    });

    // Active Recall
    html += `<div class="quiz-section-title">Active Recall: English → Arabic (${quiz.active_recall.length} pts)</div>`;
    quiz.active_recall.forEach((a) => {
      html += renderSelfCard(
        `ar_${a.num}`,
        `#${a.num}`,
        'Produce Arabic',
        `<div class="mcq-q" style="margin:6px 0 10px;">“${esc(a.prompt)}”</div>`,
        `<div class="ar ar-lg" style="text-align:right;">${esc(a.answer_ar)}</div><div class="ex-answer-tr">${esc(a.answer_tr)}</div>`
      );
    });

    // Section 5
    if (quiz.section5 && quiz.section5.length) {
      html += `<div class="quiz-section-title">${esc(quiz.section5_title || 'Section 5')} (${quiz.section5.length} pts)</div>`;
      quiz.section5.forEach((s) => {
        html += renderSelfCard(
          `s5_${s.num}`,
          `#${s.num}`,
          'Challenge',
          `<div class="mcq-q" style="margin:6px 0 10px;">${esc(s.prompt)}</div>`,
          `<div class="ex-answer-en">${esc(s.answer)}</div>`
        );
      });
    }

    $('#practiceStage').innerHTML = html;

    $('#resetQuizBtn').addEventListener('click', () => {
      delete ui.quizSession[quizKey];
      showToast('Quiz reset');
      renderPractice();
    });
  }

  // =========================================================================
  // TAB 4: BUILT-IN MOBILE PDF READER (PDF.js)
  // =========================================================================
  function getDocsForCategory(cat) {
    if (cat === 'study_packs') {
      return COURSE.lessons.map((l) => ({
        path: l.studyPack,
        label: `L${String(l.id).padStart(2, '0')} — ${l.title} (${l.studyPackPages}p)`,
        sections: l.studyPackSections || []
      }));
    }
    if (cat === 'quizzes') {
      return COURSE.checkpoints.map((c) => ({
        path: c.quizPdf,
        label: `${c.title}: ${c.span} (${c.pages}p)`,
        sections: c.sections || []
      }));
    }
    return [];
  }

  function populateReaderDropdown(category, selectedPath) {
    const docs = getDocsForCategory(category);
    const sel = $('#readerDocSelect');
    sel.innerHTML = docs.map((d) => `<option value="${esc(d.path)}">${esc(d.label)}</option>`).join('');
    if (selectedPath && docs.some((d) => d.path === selectedPath)) sel.value = selectedPath;
    else if (docs.length) sel.value = docs[0].path;
    renderReaderSectionJumps(category, sel.value);
    return sel.value;
  }

  function renderReaderSectionJumps(category, path) {
    const docs = getDocsForCategory(category);
    const current = docs.find((d) => d.path === path);
    const container = $('#readerSectionJumps');
    if (!current || !current.sections || !current.sections.length) {
      container.innerHTML = '';
      return;
    }
    container.innerHTML = current.sections.map((s) => `
      <button class="pill ${ui.pdf.page === s.page ? 'active' : ''}" data-pdf-jump="${s.page}">${esc(s.label)} (p.${s.page})</button>
    `).join('');
  }

  function openInReader(category, path, page = 1) {
    state.lastPdf = { category, path, page };
    saveState();
    switchTab('reader');
    $('#readerCategorySelect').value = category;
    const finalPath = populateReaderDropdown(category, path);
    loadPdfDocument(finalPath, page);
  }

  function ensureReaderLoaded() {
    const validCats = ['study_packs', 'quizzes'];
    const rawCat = state.lastPdf?.category;
    const cat = validCats.includes(rawCat) ? rawCat : 'study_packs';
    const rawPath = state.lastPdf?.path || '';
    const path = (rawPath.startsWith('study_packs/') || rawPath.startsWith('quizzes/'))
      ? rawPath
      : 'study_packs/Lesson_02_Study_Pack.pdf';
    const page = state.lastPdf?.page || 1;
    $('#readerCategorySelect').value = cat;
    const finalPath = populateReaderDropdown(cat, path);
    if (ui.pdf.path !== finalPath) loadPdfDocument(finalPath, page);
  }

  async function loadPdfDocument(path, targetPage = 1) {
    const status = $('#pdfStatusMsg');
    const canvas = $('#pdfCanvas');
    $('#pdfOpenNativeBtn').href = path;

    ui.pdf.path = path;
    ui.pdf.page = targetPage;
    ui.pdf.zoom = 1;

    if (!window.pdfjsLib) {
      status.classList.remove('hidden');
      status.innerHTML = `PDF.js could not load (offline?). <br/><br/><a class="btn-primary" href="${esc(path)}" target="_blank">Open PDF Directly ↗</a>`;
      canvas.style.display = 'none';
      return;
    }

    window.pdfjsLib.GlobalWorkerOptions.workerSrc =
      'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';

    status.classList.remove('hidden');
    status.textContent = 'Loading PDF...';
    canvas.style.display = 'none';

    try {
      const pdfDoc = await window.pdfjsLib.getDocument(encodeURI(path)).promise;
      ui.pdf.doc = pdfDoc;
      ui.pdf.totalPages = pdfDoc.numPages;
      ui.pdf.page = Math.max(1, Math.min(targetPage, pdfDoc.numPages));
      status.classList.add('hidden');
      canvas.style.display = 'block';
      renderPdfPage(ui.pdf.page);
    } catch (err) {
      console.error(err);
      status.classList.remove('hidden');
      status.innerHTML = `Could not render PDF inline.<br/><small class="muted">Tip: serve via <code>./serve.sh</code> or GitHub Pages (browsers block PDF fetch on file://).</small><br/><br/><a class="btn-primary" href="${esc(path)}" target="_blank">Open PDF Directly ↗</a>`;
    }
  }

  async function renderPdfPage(num) {
    if (!ui.pdf.doc) return;
    if (ui.pdf.rendering) {
      ui.pdf.pendingPage = num;
      return;
    }
    ui.pdf.rendering = true;
    ui.pdf.page = num;
    $('#pdfPageIndicator').textContent = `${num} / ${ui.pdf.totalPages}`;
    renderReaderSectionJumps($('#readerCategorySelect').value, ui.pdf.path);

    state.lastPdf = { category: $('#readerCategorySelect').value, path: ui.pdf.path, page: num };
    saveState();

    try {
      const page = await ui.pdf.doc.getPage(num);
      const stageWidth = Math.max(300, $('#pdfStage').clientWidth - 22);
      const baseViewport = page.getViewport({ scale: 1 });
      const cssScale = (stageWidth / baseViewport.width) * ui.pdf.zoom;
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const renderViewport = page.getViewport({ scale: cssScale * dpr });

      const canvas = $('#pdfCanvas');
      const ctx = canvas.getContext('2d');
      canvas.width = Math.floor(renderViewport.width);
      canvas.height = Math.floor(renderViewport.height);
      canvas.style.width = `${Math.floor(baseViewport.width * cssScale)}px`;
      canvas.style.height = `${Math.floor(baseViewport.height * cssScale)}px`;

      await page.render({ canvasContext: ctx, viewport: renderViewport }).promise;
    } finally {
      ui.pdf.rendering = false;
      if (ui.pdf.pendingPage !== null) {
        const next = ui.pdf.pendingPage;
        ui.pdf.pendingPage = null;
        renderPdfPage(next);
      }
    }
  }

  // =========================================================================
  // TAB 5: TRACKER (SURAHS, SESSION LOGS, BACKUP / EXPORT)
  // =========================================================================
  function renderTracker() {
    const lessonsDone = COURSE.lessons.filter((l) => state.completedLessons[l.id]).length;
    const vocabDone = ALL_VOCAB.filter((v) => state.masteredVocab[v.id]).length;
    const allSurahs = [...COURSE.surahs, ...(state.customSurahs || [])];
    const surahsDone = allSurahs.filter((s) => state.completedSurahs[s.id]).length;

    $('#trackerStatsSummary').innerHTML = `
      <div class="stat-tile"><strong>${lessonsDone}/40</strong><span>Lessons</span></div>
      <div class="stat-tile"><strong>${vocabDone}/${ALL_VOCAB.length}</strong><span>Vocab</span></div>
      <div class="stat-tile"><strong>${surahsDone}/${allSurahs.length}</strong><span>Surahs</span></div>
    `;

    $('#surahCountBadge').textContent = `${surahsDone} / ${allSurahs.length}`;
    $('#surahList').innerHTML = allSurahs.map((s) => {
      const done = !!state.completedSurahs[s.id];
      return `
        <div class="surah-row" data-toggle-surah="${esc(s.id)}">
          <button class="check-btn ${done ? 'checked' : ''}" type="button" aria-label="Toggle ${esc(s.name)}">
            ${done ? '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>' : ''}
          </button>
          <span class="surah-name">${esc(s.name)}</span>
          ${s.ar ? `<span class="surah-ar">${esc(s.ar)}</span>` : ''}
        </div>
      `;
    }).join('');

    $('#sessionLogList').innerHTML = (state.sessions || []).slice().reverse().map((entry) => `
      <div class="session-item">
        <div class="session-head">
          <span>${esc(entry.date)}</span>
          <span>${entry.score && entry.score !== '—' ? `Score: ${esc(entry.score)}` : ''}</span>
        </div>
        <div class="session-topic">${esc(entry.topic)}</div>
        ${entry.notes ? `<div class="session-notes">${esc(entry.notes)}</div>` : ''}
      </div>
    `).join('');
  }

  function generateTrackerMarkdown() {
    const doneLessons = COURSE.lessons.filter((l) => state.completedLessons[l.id]).length;
    const next = getNextLesson();
    const vocabDone = ALL_VOCAB.filter((v) => state.masteredVocab[v.id]).length;

    let md = `# Quranic Arabic Study Tracker\n\n`;
    md += `- **Lessons Completed:** ${doneLessons} / 40\n`;
    md += `- **Up Next:** Lesson ${next.id} — ${next.title}\n`;
    md += `- **Vocabulary Mastered:** ${vocabDone} / ${ALL_VOCAB.length}\n\n`;
    md += `## Textbook Roadmap\n`;
    COURSE.lessons.forEach((l) => {
      const x = state.completedLessons[l.id] ? 'x' : ' ';
      md += `- [${x}] **Lesson ${l.id}:** ${l.title}\n`;
      const cp = COURSE.checkpoints.find((c) => c.afterLesson === l.id);
      if (cp) {
        const cx = state.completedCheckpoints[cp.id] ? 'x' : ' ';
        const sc = state.checkpointScores[cp.id] || state.quizBestScores[`cp${cp.id}`];
        md += `  - [${cx}] **${cp.title} (${cp.span})**${sc ? ` (Score: ${sc})` : ''}\n`;
      }
    });
    md += `\n## Surah Practice Log\n`;
    [...COURSE.surahs, ...(state.customSurahs || [])].forEach((s) => {
      md += `- [${state.completedSurahs[s.id] ? 'x' : ' '}] ${s.name}\n`;
    });
    md += `\n## Session Log\n| Date | Topic | Score | Notes |\n| :--- | :--- | :---: | :--- |\n`;
    (state.sessions || []).forEach((s) => {
      md += `| ${s.date} | ${s.topic} | ${s.score || '—'} | ${s.notes || ''} |\n`;
    });
    return md;
  }

  const GRAMMAR_GLOSSARY = [
    { term: 'Tanwīn (ـٌ / ـً / ـٍ)', plain: 'The "-n" ending (-un, -an, -in) that means "a / an" (indefinite). Never used together with الـ ("the").' },
    { term: '3-Letter Root (e.g. ك-ت-ب)', plain: 'The 3 core consonants that carry a family of related meanings (كِتَاب book, كَتَبَ wrote, مَكْتُوب written).' },
    { term: '3 Word Endings (Cases)', plain: '-u/-un = subject (who does it), -a/-an = object (what gets done to), -i/-in = after prepositions ("in/to/from") or "of" phrases.' },
    { term: '2-Ending Word (Diptote)', plain: 'A word that never takes tanwīn (-n) and uses -a instead of -i when indefinite (e.g., مَنَافِعُ, أَسْوَدُ).' },
    { term: 'Sound vs. Broken Plural', plain: 'Sound plural adds an ending (-ūna / -ātun). Broken plural changes the vowels inside the word (like mouse → mice: كِتَاب → كُتُب).' },
    { term: '"Of" Phrase (Idafa)', plain: 'Two nouns placed side-by-side to mean "X of Y" (e.g., رَسُولُ اللّٰهِ = Messenger of God). The first noun drops الـ and tanwīn.' },
    { term: 'Sentence Without a Verb (Nominal)', plain: 'Arabic has no present-tense "is/are". Put a definite word + indefinite word together to mean "X is Y" (اللّٰهُ عَزِيزٌ = God is mighty).' },
    { term: 'Past & Present/Future Tense', plain: 'Past ("Perfect") uses endings for who did it (كَتَبْتُ = I wrote). Present/Future ("Imperfect") uses prefixes (أَكْتُبُ = I write / will write).' },
    { term: 'Subjunctive (-a verb)', plain: 'Present verb ending changes from -u to -a (or drops final ن) after words like أَنْ ("to/that"), لَنْ ("will never"), or لِـ ("so that").' },
    { term: 'Shortened Verb (Jussive)', plain: 'Present verb loses its final vowel (or ن) after لَمْ ("did not"), لَا ("don\'t!"), or in "if" sentences.' },
    { term: 'Command (Imperative)', plain: 'Telling someone to do something ("Read!", "Say!"), formed by trimming the present verb.' },
    { term: 'Verb Forms (II–X)', plain: 'Predictable patterns added to a 3-letter root that tweak its meaning (e.g., Form II = make/do intensely, Form X = ask for).' },
    { term: 'Weak Verbs (و / ي / ء)', plain: 'Verbs with و, ي, or ء in their root whose letters stretch or drop slightly (Assimilated = starts with و/ي, Hollow = middle و/ي, Defective = ends with و/ي).' },
    { term: 'Passive Voice', plain: 'Shifts focus to what happened ("was written / is known") by changing verb vowels to u-i (past) or u-a (present).' },
    { term: 'Verbal Noun (Maṣdar)', plain: 'The action as a noun (like "reading", "guidance", "forgiveness").' },
    { term: 'Participle (Doer / Done-to)', plain: 'A noun/adjective from a verb: active = the doer (مُؤْمِن believer), passive = the one acted on (مَكْتُوب written).' },
    { term: 'Waṣla (Connecting Alif)', plain: 'A silent starting "a" that blends smoothly into the previous word when spoken aloud.' }
  ];

  function openGlossary() {
    const body = $('#glossaryBody');
    if (!body.innerHTML) {
      body.innerHTML = GRAMMAR_GLOSSARY.map((g) => `
        <div class="glossary-row">
          <div class="glossary-term">${esc(g.term)}</div>
          <div class="glossary-plain">${esc(g.plain)}</div>
        </div>
      `).join('');
    }
    $('#glossaryModal').classList.remove('hidden');
  }

  function closeGlossary() {
    $('#glossaryModal').classList.add('hidden');
  }

  // =========================================================================
  // GLOBAL EVENT DELEGATION & WIRING
  // =========================================================================
  function bindEvents() {
    $$('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.target));
    });
    $('#brandHomeBtn').addEventListener('click', () => switchTab('roadmap'));

    $('#glossaryBtn').addEventListener('click', openGlossary);
    $('#closeGlossaryBtn').addEventListener('click', closeGlossary);
    $('#glossaryModal').addEventListener('click', (e) => {
      if (e.target === $('#glossaryModal')) closeGlossary();
    });

    $('#themeToggleBtn').addEventListener('click', () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      saveState();
      applyThemeAndScale();
    });

    const scales = [1, 1.15, 1.3, 0.92];
    $('#fontSizeBtn').addEventListener('click', () => {
      const idx = scales.findIndex((s) => Math.abs(s - (state.arScale || 1)) < 0.03);
      state.arScale = scales[(idx + 1) % scales.length];
      saveState();
      applyThemeAndScale();
      showToast(`Arabic size: ${Math.round(state.arScale * 100)}%`);
    });

    // Roadmap filters
    $('#lessonSearch').addEventListener('input', (e) => {
      ui.lessonQuery = e.target.value;
      renderRoadmap();
    });

    $('#phaseFilterRow').addEventListener('click', (e) => {
      const pill = e.target.closest('.pill');
      if (!pill) return;
      ui.phaseFilter = pill.dataset.phase;
      $$('#phaseFilterRow .pill').forEach((p) => p.classList.toggle('active', p === pill));
      renderRoadmap();
    });

    // Vocab controls
    $('#vocabModeToggle').addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      ui.vocabMode = btn.dataset.mode;
      ui.vocabListLimit = 60;
      $$('#vocabModeToggle .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
      renderVocab();
    });

    $('#vocabScopeSelect').addEventListener('change', (e) => {
      ui.vocabScope = e.target.value;
      ui.deckIndex = 0;
      ui.deckFlipped = false;
      ui.deckOrder = null;
      ui.vocabListLimit = 60;
      renderVocab();
    });

    $('#vocabStatusFilter').addEventListener('click', (e) => {
      const pill = e.target.closest('.pill');
      if (!pill) return;
      ui.vocabStatus = pill.dataset.status;
      ui.deckIndex = 0;
      ui.deckFlipped = false;
      ui.deckOrder = null;
      ui.vocabListLimit = 60;
      $$('#vocabStatusFilter .pill').forEach((p) => p.classList.toggle('active', p === pill));
      renderVocab();
    });

    $('#vocabSearch').addEventListener('input', (e) => {
      ui.vocabQuery = e.target.value;
      ui.vocabListLimit = 60;
      renderVocab();
    });

    // Practice picker & prev/next
    $('#practiceSelect').addEventListener('change', (e) => {
      ui.practiceKey = e.target.value;
      renderPractice();
    });

    $('#practicePrevBtn').addEventListener('click', () => {
      const idx = PRACTICE_SEQUENCE.findIndex((x) => x.key === ui.practiceKey);
      if (idx > 0) {
        ui.practiceKey = PRACTICE_SEQUENCE[idx - 1].key;
        renderPractice();
      }
    });

    $('#practiceNextBtn').addEventListener('click', () => {
      const idx = PRACTICE_SEQUENCE.findIndex((x) => x.key === ui.practiceKey);
      if (idx >= 0 && idx < PRACTICE_SEQUENCE.length - 1) {
        ui.practiceKey = PRACTICE_SEQUENCE[idx + 1].key;
        renderPractice();
      }
    });

    $('#practiceSubModeBar').addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      ui.practiceSub = btn.dataset.sub;
      renderPractice();
    });

    // PDF Reader Controls
    $('#readerCategorySelect').addEventListener('change', (e) => {
      const path = populateReaderDropdown(e.target.value);
      loadPdfDocument(path, 1);
    });
    $('#readerDocSelect').addEventListener('change', (e) => {
      renderReaderSectionJumps($('#readerCategorySelect').value, e.target.value);
      loadPdfDocument(e.target.value, 1);
    });
    $('#readerSectionJumps').addEventListener('click', (e) => {
      const pill = e.target.closest('[data-pdf-jump]');
      if (!pill) return;
      renderPdfPage(Number(pill.dataset.pdfJump));
    });
    $('#pdfPrevBtn').addEventListener('click', () => {
      if (ui.pdf.page > 1) renderPdfPage(ui.pdf.page - 1);
    });
    $('#pdfNextBtn').addEventListener('click', () => {
      if (ui.pdf.page < ui.pdf.totalPages) renderPdfPage(ui.pdf.page + 1);
    });
    $('#pdfZoomInBtn').addEventListener('click', () => {
      ui.pdf.zoom = Math.min(2.4, +(ui.pdf.zoom + 0.25).toFixed(2));
      renderPdfPage(ui.pdf.page);
    });
    $('#pdfZoomOutBtn').addEventListener('click', () => {
      ui.pdf.zoom = Math.max(0.6, +(ui.pdf.zoom - 0.25).toFixed(2));
      renderPdfPage(ui.pdf.page);
    });
    $('#pdfZoomFitBtn').addEventListener('click', () => {
      ui.pdf.zoom = 1;
      renderPdfPage(ui.pdf.page);
    });

    // Swipe left/right to turn PDF pages when at fit-width zoom
    let pdfTouchX = 0;
    let pdfTouchY = 0;
    $('#pdfStage').addEventListener('touchstart', (e) => {
      if (e.touches.length === 1) {
        pdfTouchX = e.changedTouches[0].clientX;
        pdfTouchY = e.changedTouches[0].clientY;
      }
    }, { passive: true });
    $('#pdfStage').addEventListener('touchend', (e) => {
      if (ui.pdf.zoom > 1.05 || !ui.pdf.doc) return;
      const dx = e.changedTouches[0].clientX - pdfTouchX;
      const dy = e.changedTouches[0].clientY - pdfTouchY;
      if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        if (dx < 0 && ui.pdf.page < ui.pdf.totalPages) renderPdfPage(ui.pdf.page + 1);
        else if (dx > 0 && ui.pdf.page > 1) renderPdfPage(ui.pdf.page - 1);
      }
    }, { passive: true });

    // Tracker forms & backup
    $('#addSurahForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = $('#newSurahInput');
      const name = input.value.trim();
      if (!name) return;
      state.customSurahs = state.customSurahs || [];
      state.customSurahs.push({ id: `cs_${Date.now()}`, name, ar: '' });
      saveState();
      input.value = '';
      showToast('Surah added');
      renderTracker();
    });

    $('#toggleLogFormBtn').addEventListener('click', () => {
      const form = $('#addSessionForm');
      form.classList.toggle('hidden');
      if (!form.classList.contains('hidden')) {
        $('#sessionDateInput').value = new Date().toISOString().slice(0, 10);
      }
    });
    $('#cancelLogFormBtn').addEventListener('click', () => $('#addSessionForm').classList.add('hidden'));

    $('#addSessionForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const date = $('#sessionDateInput').value;
      const topic = $('#sessionTopicInput').value.trim();
      const score = $('#sessionScoreInput').value.trim() || '—';
      const notes = $('#sessionNotesInput').value.trim();
      if (!topic) return;
      state.sessions.push({ id: `log_${Date.now()}`, date, topic, score, notes });
      saveState();
      $('#sessionTopicInput').value = '';
      $('#sessionScoreInput').value = '';
      $('#sessionNotesInput').value = '';
      $('#addSessionForm').classList.add('hidden');
      showToast('Session logged ✓');
      renderTracker();
    });

    $('#exportJsonBtn').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `quranic-arabic-progress-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Progress exported');
    });

    $('#importJsonInput').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const imported = JSON.parse(reader.result);
          state = { ...buildDefaultState(), ...imported };
          saveState();
          applyThemeAndScale();
          renderTracker();
          showToast('Progress imported ✓');
        } catch {
          showToast('Invalid JSON file');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    $('#copyMarkdownBtn').addEventListener('click', async () => {
      const md = generateTrackerMarkdown();
      try {
        await navigator.clipboard.writeText(md);
        showToast('Copied Markdown tracker ✓');
      } catch {
        const blob = new Blob([md], { type: 'text/markdown' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'study_tracker.md';
        a.click();
        URL.revokeObjectURL(url);
        showToast('Downloaded study_tracker.md');
      }
    });

    $('#resetProgressBtn').addEventListener('click', () => {
      if (!confirm('Reset all local progress back to your initial Lesson 1 baseline?')) return;
      state = buildDefaultState();
      saveState();
      applyThemeAndScale();
      renderTracker();
      showToast('Progress reset');
    });

    // Global delegated clicks inside main content
    $('#mainContent').addEventListener('click', (e) => {
      const lBtn = e.target.closest('[data-toggle-lesson]');
      if (lBtn) {
        const id = Number(lBtn.dataset.toggleLesson);
        if (state.completedLessons[id]) delete state.completedLessons[id];
        else state.completedLessons[id] = true;
        saveState();
        renderRoadmap();
        showToast(state.completedLessons[id] ? `Lesson ${id} completed ✓` : `Lesson ${id} unchecked`);
        return;
      }

      const cpBtn = e.target.closest('[data-toggle-cp]');
      if (cpBtn) {
        const id = Number(cpBtn.dataset.toggleCp);
        if (state.completedCheckpoints[id]) delete state.completedCheckpoints[id];
        else state.completedCheckpoints[id] = true;
        saveState();
        renderRoadmap();
        return;
      }

      const pBtn = e.target.closest('[data-open-practice]');
      if (pBtn) {
        ui.practiceKey = String(pBtn.dataset.openPractice);
        ui.practiceSub = 'summary';
        switchTab('practice');
        return;
      }

      const vocBtn = e.target.closest('[data-open-vocab]');
      if (vocBtn) {
        ui.vocabScope = vocBtn.dataset.openVocab;
        ui.deckIndex = 0;
        ui.deckFlipped = false;
        ui.deckOrder = null;
        ui.vocabMode = 'cards';
        $$('#vocabModeToggle .seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.mode === 'cards'));
        switchTab('vocab');
        return;
      }

      const pdfBtn = e.target.closest('[data-open-pdf]');
      if (pdfBtn) {
        openInReader(
          pdfBtn.dataset.openPdf,
          pdfBtn.dataset.pdfPath,
          Number(pdfBtn.dataset.pdfPage || 1)
        );
        return;
      }

      const vBtn = e.target.closest('[data-toggle-vocab]');
      if (vBtn) {
        const id = vBtn.dataset.toggleVocab;
        if (state.masteredVocab[id]) delete state.masteredVocab[id];
        else state.masteredVocab[id] = true;
        saveState();
        renderVocab();
        return;
      }

      const exBtn = e.target.closest('[data-toggle-ex]');
      if (exBtn) {
        const k = exBtn.dataset.toggleEx;
        ui.revealedExercises[k] = !ui.revealedExercises[k];
        renderPractice();
        return;
      }

      const optBtn = e.target.closest('[data-mcq-num]');
      if (optBtn) {
        const qKey = optBtn.dataset.quizKey;
        const num = Number(optBtn.dataset.mcqNum);
        const idx = Number(optBtn.dataset.optIdx);
        const qState = getQuizState(qKey);
        if (qState.mcqChosen[num] === undefined) {
          qState.mcqChosen[num] = idx;
          renderPractice();
        }
        return;
      }

      const revBtn = e.target.closest('[data-quiz-reveal]');
      if (revBtn) {
        const [qKey, itemKey] = revBtn.dataset.quizReveal.split('|');
        const qState = getQuizState(qKey);
        qState.revealed[itemKey] = true;
        renderPractice();
        return;
      }

      const markBtn = e.target.closest('[data-quiz-mark]');
      if (markBtn) {
        const [qKey, itemKey, val] = markBtn.dataset.quizMark.split('|');
        const qState = getQuizState(qKey);
        qState.selfMarks[itemKey] = val === '1';
        renderPractice();
        return;
      }

      const surahRow = e.target.closest('[data-toggle-surah]');
      if (surahRow) {
        const id = surahRow.dataset.toggleSurah;
        if (state.completedSurahs[id]) delete state.completedSurahs[id];
        else state.completedSurahs[id] = true;
        saveState();
        renderTracker();
      }
    });

    $('#mainContent').addEventListener('change', (e) => {
      const inp = e.target.closest('[data-cp-score]');
      if (!inp) return;
      const id = Number(inp.dataset.cpScore);
      state.checkpointScores[id] = inp.value.trim();
      saveState();
      showToast(`Saved Checkpoint ${id} score`);
    });
  }

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    window.addEventListener('load', () => {
      let reloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!reloaded) {
          reloaded = true;
          window.location.reload();
        }
      });
      navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
        .then((reg) => reg.update().catch(() => {}))
        .catch(() => {});
    });
  }

  applyThemeAndScale();
  bindEvents();
  renderRoadmap();
})();
