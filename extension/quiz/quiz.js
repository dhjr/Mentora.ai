// quiz.js

export function parseGeminiOutput(geminiResponse) {
  try {
    const parsed = JSON.parse(geminiResponse);
    if (parsed?.response && Array.isArray(parsed.response))
      return parsed.response;
    if (Array.isArray(parsed)) return parsed;
    console.warn("Unexpected structure:", parsed);
    return [];
  } catch (e) {
    console.error("Failed to parse Gemini output:", e);
    return [];
  }
}

export function renderQuestions(mcqs, onClose, options = {}) {
  const { loading = false } = options;

  // Remove any previous quiz
  document.getElementById("quiz-overlay")?.remove();

  // Inject CSS once
  if (!document.getElementById("quiz-css")) {
    const link = document.createElement("link");
    link.id = "quiz-css";
    link.rel = "stylesheet";
    link.href = chrome.runtime.getURL("./quiz/quiz.css");
    document.head.appendChild(link);
  }

  // Template literal for the full quiz overlay
  const template = `
    <div id="quiz-overlay">
      <div id="quiz-header">
        <div id="quiz-header-text">
          <div id="quiz-title">
            <span style="font-size: 20px;">🤖</span>
            <span>Mentora Quiz</span>
          </div>
          <div id="quiz-subtitle">Time to recap...</div>
        </div>
        <button id="quiz-close" title="Close">✕</button>
      </div>
      <div id="quiz-body"></div>
      <div id="quiz-footer">
        <div id="quiz-score">Score: 0/${mcqs ? mcqs.length : "?"}</div>
        <div id="quiz-status" style="font-size: 11px; color: #71717a; font-weight: 500;"></div>
      </div>
    </div>
  `;

  document.body.insertAdjacentHTML("beforeend", template);
  const overlay = document.getElementById("quiz-overlay");
  const body = document.getElementById("quiz-body");
  const scoreElem = document.getElementById("quiz-score");
  const statusElem = document.getElementById("quiz-status");

  // Restore position if saved
  try {
    const saved = JSON.parse(localStorage.getItem("quiz_overlay_position"));
    if (saved?.x && saved?.y) {
      overlay.style.left = `${saved.x}px`;
      overlay.style.top = `${saved.y}px`;
      overlay.style.right = "auto";
    }
  } catch {}

  const closeBtn = document.getElementById("quiz-close");
  closeBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
  closeBtn.addEventListener("click", () => {
    overlay.remove();
    if (typeof onClose === "function") onClose();
  });

  // Function to actually render MCQs (called now or later)
  function internalRender(data) {
    if (!data || !Array.isArray(data)) return;
    
    scoreElem.textContent = `Score: 0/${data.length}`;
    let score = 0;
    let questionsAnswered = 0;

    body.innerHTML = data
      .map(
        (q, qIdx) => `
      <div class="q-block" data-qid="${q.id}" style="animation-delay: ${qIdx * 0.1}s">
        <p>${q.question}</p>
        ${q.options
          .map(
            (opt, idx) => `
          <button class="option-btn" data-val="${idx + 1}">
            ${opt}
          </button>
        `
          )
          .join("")}
      </div>
    `
      )
      .join("");

    body.onclick = (ev) => {
      const btn = ev.target.closest(".option-btn");
      if (!btn || btn.disabled) return;

      const qBlock = btn.closest(".q-block");
      const qid = parseInt(qBlock.dataset.qid, 10);
      const question = data.find((q) => q.id === qid);

      if (!question) return;

      const chosenVal = parseInt(btn.dataset.val, 10);
      const correctVal = question.correctAnswer;
      const allBtns = qBlock.querySelectorAll(".option-btn");

      allBtns.forEach((b) => (b.disabled = true));
      questionsAnswered++;
      
      if (chosenVal === correctVal) {
        btn.classList.add("correct");
        score++;
        btn.style.animation = "pulse-green 0.3s ease-out";
      } else {
        btn.classList.add("wrong");
        qBlock
          .querySelector(`.option-btn[data-val="${correctVal}"]`)
          ?.classList.add("correct");
      }

      scoreElem.textContent = `Score: ${score}/${data.length}`;
      scoreElem.style.transform = "scale(1.1)";
      setTimeout(() => scoreElem.style.transform = "scale(1)", 200);

      if (questionsAnswered === data.length) {
        statusElem.textContent = "Resuming in 2s...";
        setTimeout(() => {
          if (document.body.contains(overlay)) {
            overlay.remove();
            if (typeof onClose === "function") onClose();
          }
        }, 2000);
      }
    };
  }

  // Make draggable
  const header = document.getElementById("quiz-header");
  let dragging = false,
    startX,
    startY,
    origX,
    origY;
  const storageKey = "quiz_overlay_position";

  header.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    if (e.target.closest("#quiz-close")) return; // 🔒 prevent drag when clicking close

    dragging = true;
    startX = e.clientX;
    startY = e.clientY;
    const rect = overlay.getBoundingClientRect();
    origX = rect.left;
    origY = rect.top;
    header.setPointerCapture(e.pointerId);
    header.style.cursor = "grabbing";
  });

  header.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    let newX = origX + dx;
    let newY = origY + dy;
    const w = overlay.offsetWidth,
      h = overlay.offsetHeight;
    newX = Math.max(8, Math.min(window.innerWidth - w - 8, newX));
    newY = Math.max(8, Math.min(window.innerHeight - h - 8, newY));
    overlay.style.left = `${newX}px`;
    overlay.style.top = `${newY}px`;
    overlay.style.right = "auto";
  });

  function endDrag(e) {
    if (!dragging) return;
    dragging = false;
    header.releasePointerCapture?.(e.pointerId);
    header.style.cursor = "grab";
    try {
      const left = parseInt(overlay.style.left || 0, 10);
      const top = parseInt(overlay.style.top || 0, 10);
      localStorage.setItem(storageKey, JSON.stringify({ x: left, y: top }));
    } catch {}
  }

  header.addEventListener("pointerup", endDrag);
  header.addEventListener("pointercancel", endDrag);

  if (loading) {
    // Render skeleton placeholders
    body.innerHTML = `
      <div class="q-block">
        <div class="skeleton skeleton-text"></div>
        <div class="skeleton skeleton-btn"></div>
        <div class="skeleton skeleton-btn"></div>
        <div class="skeleton skeleton-btn"></div>
      </div>
      <div class="q-block">
        <div class="skeleton skeleton-text" style="width: 80%"></div>
        <div class="skeleton skeleton-btn"></div>
        <div class="skeleton skeleton-btn"></div>
      </div>
    `;
    
    // Return a way to update later
    return { 
      update: (data) => internalRender(data)
    };
  } else {
    internalRender(mcqs);
    return { update: () => {} };
  }
}
