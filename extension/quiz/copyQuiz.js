// quiz copy.js

export function parseGeminiOutput(geminiResponse) {
  try {
    const parsed = JSON.parse(geminiResponse);
    if (parsed?.response && Array.isArray(parsed.response)) {
      return parsed.response;
    }
    if (Array.isArray(parsed)) return parsed;
    console.warn("Unexpected structure:", parsed);
    return [];
  } catch (e) {
    console.error("Failed to parse Gemini output:", e);
    return [];
  }
}

export function renderQuestions(mcqs) {
  // remove existing
  const old = document.getElementById("quiz-overlay");
  if (old) old.remove();

  // add styles
  const styleId = "quiz-overlay-styles";
  if (!document.getElementById(styleId)) {
    const s = document.createElement("style");
    s.id = styleId;
    s.textContent = `
      #quiz-overlay {
        position: fixed;
        top: 80px;
        right: 24px;
        width: 360px;
        max-height: 70vh;
        background: #fff;
        border-radius: 12px;
        box-shadow: 0 8px 30px rgba(0,0,0,0.25);
        z-index: 2147483647;
        display: flex;
        flex-direction: column;
        overflow: hidden;
        font-family: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial;
        pointer-events: auto;
      }
      #quiz-header {
        cursor: grab;
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 10px 12px;
        background: linear-gradient(180deg,#f7f7f7,#efefef);
        border-bottom: 1px solid rgba(0,0,0,0.06);
        user-select: none;
      }
      #quiz-title { font-size: 14px; font-weight: 600; margin:0; padding:0; }
      #quiz-body {
        padding: 12px;
        overflow: auto;
        -webkit-overflow-scrolling: touch;
      }
      .q-block { margin-bottom: 14px; }
      .q-block p { margin: 0 0 8px 0; font-weight: 600; font-size: 13px; }
      .option-btn {
        display:block;
        width:100%;
        text-align:left;
        margin-bottom:6px;
        padding:8px 10px;
        border-radius:8px;
        border:1px solid rgba(0,0,0,0.06);
        background:#fafafa;
        cursor:pointer;
        font-size:13px;
        transition: background 0.2s, border 0.2s;
      }
      .option-btn.correct { background: #d4edda; border-color: #28a745; }
      .option-btn.wrong { background: #f8d7da; border-color: #dc3545; }
      #quiz-footer {
        padding: 10px;
        border-top: 1px solid rgba(0,0,0,0.06);
        display:flex;
        justify-content:space-between;
        align-items:center;
      }
      #quiz-score { font-size:13px; color:#333; }
      #quiz-close {
        background: transparent;
        border: none;
        cursor:pointer;
        font-size:14px;
        padding:6px;
      }
    `;
    document.head.appendChild(s);
  }

  // overlay
  const overlay = document.createElement("div");
  overlay.id = "quiz-overlay";

  // header
  const header = document.createElement("div");
  header.id = "quiz-header";
  header.innerHTML = `
    <div id="quiz-title">🧠 Auto-Pause Quiz</div>
    <button id="quiz-close" title="Close">✕</button>
  `;
  overlay.appendChild(header);

  // body
  const body = document.createElement("div");
  body.id = "quiz-body";
  overlay.appendChild(body);

  // footer (live score)
  const footer = document.createElement("div");
  footer.id = "quiz-footer";
  footer.innerHTML = `<div id="quiz-score">Score: 0/${mcqs.length}</div>`;
  overlay.appendChild(footer);

  document.body.appendChild(overlay);

  // render questions
  let score = 0;
  mcqs.forEach((q) => {
    const qBlock = document.createElement("div");
    qBlock.className = "q-block";

    const qTitle = document.createElement("p");
    qTitle.textContent = `${q.id}. ${q.question}`;
    qBlock.appendChild(qTitle);

    q.options.forEach((opt, idx) => {
      const btn = document.createElement("button");
      btn.className = "option-btn";
      btn.dataset.qid = q.id;
      btn.dataset.val = idx + 1;
      btn.textContent = opt;

      btn.addEventListener("click", () => {
        const allBtns = qBlock.querySelectorAll(".option-btn");
        allBtns.forEach((b) => (b.disabled = true));

        const chosenVal = parseInt(btn.dataset.val, 10);
        const correctVal = q.correctAnswer;

        if (chosenVal === correctVal) {
          btn.classList.add("correct");
          score++;
        } else {
          btn.classList.add("wrong");
          const correctBtn = qBlock.querySelector(
            `.option-btn[data-val="${correctVal}"]`
          );
          if (correctBtn) correctBtn.classList.add("correct");
        }

        footer.querySelector(
          "#quiz-score"
        ).textContent = `Score: ${score}/${mcqs.length}`;
      });

      qBlock.appendChild(btn);
    });

    body.appendChild(qBlock);
  });

  // close
  const closeBtn = header.querySelector("#quiz-close");
  closeBtn.addEventListener("pointerdown", (ev) => ev.stopPropagation()); // prevent starting drag
  closeBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    overlay.remove();
  });

  // draggable behavior (kept same)
  const storageKey = "quiz_overlay_position";
  let dragging = false,
    startX = 0,
    startY = 0,
    origX = 0,
    origY = 0;

  header.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0) return;
    dragging = true;
    startX = ev.clientX;
    startY = ev.clientY;
    const rect = overlay.getBoundingClientRect();
    origX = rect.left;
    origY = rect.top;
    header.setPointerCapture(ev.pointerId);
    header.style.cursor = "grabbing";
  });

  header.addEventListener("pointermove", (ev) => {
    if (!dragging) return;
    const dx = ev.clientX - startX;
    const dy = ev.clientY - startY;
    let newX = origX + dx;
    let newY = origY + dy;
    const w = overlay.offsetWidth,
      h = overlay.offsetHeight;
    newX = Math.max(8, Math.min(window.innerWidth - w - 8, newX));
    newY = Math.max(8, Math.min(window.innerHeight - h - 8, newY));
    overlay.style.left = newX + "px";
    overlay.style.top = newY + "px";
    overlay.style.right = "auto";
  });

  function endDrag(ev) {
    if (!dragging) return;
    dragging = false;
    header.releasePointerCapture?.(ev.pointerId);
    header.style.cursor = "grab";
    try {
      const left = parseInt(overlay.style.left || 0, 10);
      const top = parseInt(overlay.style.top || 0, 10);
      localStorage.setItem(storageKey, JSON.stringify({ x: left, y: top }));
    } catch {}
  }

  header.addEventListener("pointerup", endDrag);
  header.addEventListener("pointercancel", endDrag);
}
