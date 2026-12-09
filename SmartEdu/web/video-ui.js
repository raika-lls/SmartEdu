/* SmartEdu video studio.
   The server (and AI, if connected) writes six teaching scenes; the browser turns them into a
   cartoon lesson: a teacher and a student talk in a classroom while the whiteboard animates
   the idea. The canvas is recorded to WebM with MediaRecorder. */
'use strict';

const CASTS = {
  aigul: { teacher: { name: 'Айгүл', kind: 'woman', skin: '#f2c7a5', hair: '#3b2418', shirt: '#2f5be7', pants: '#22304f', glasses: true },
           student: { name: 'Арман', kind: 'boy', skin: '#eab993', hair: '#1d1d1f', shirt: '#f08a24', pants: '#3a4a63' } },
  erlan: { teacher: { name: 'Ерлан', kind: 'man', skin: '#e9b98f', hair: '#2a2a2a', shirt: '#2f8f6b', pants: '#2b2f3a', glasses: false, beard: true },
           student: { name: 'Дана', kind: 'girl', skin: '#f4cdb0', hair: '#5a3220', shirt: '#d9467a', pants: '#3c3f73' } },
  robot: { teacher: { name: 'Бит', kind: 'robot', skin: '#cfd8e6', hair: '#7a8aa6', shirt: '#5c6f91', pants: '#44536f' },
           student: { name: 'Арман', kind: 'boy', skin: '#eab993', hair: '#1d1d1f', shirt: '#f08a24', pants: '#3a4a63' } },
};

const LINES = {
  kk: {
    ask: ['Ұстаз, «{t}» туралы айтып бересіз бе?', 'Ал мұның негізгі ойы неде?', 'Неден бастаған дұрыс?', 'Мысалмен көрсетіп беріңізші!', 'Өзімді қалай тексеремін?', 'Сонымен, қорытынды қандай?'],
    hello: 'Сәлем! Бүгін бірге үйренеміз', thanks: 'Рахмет, ұстаз! Енді түсіндім!', bye: 'Келесі сабақта кездескенше!',
    present: 'SmartEdu оқу видеосы', scene: 'Сахна',
  },
  ru: {
    ask: ['Учитель, расскажете про «{t}»?', 'А в чём здесь главная идея?', 'С чего лучше начать?', 'Покажите на примере!', 'Как мне проверить себя?', 'Итак, какой вывод?'],
    hello: 'Привет! Сегодня разберёмся вместе', thanks: 'Спасибо, учитель! Теперь понятно!', bye: 'До встречи на следующем уроке!',
    present: 'Учебное видео SmartEdu', scene: 'Сцена',
  },
};

window.videoStudio = function () {
  const view = document.getElementById('view');
  const defLang = lang() === 'ru' ? 'Русский' : 'Қазақша';
  view.innerHTML = '<h1>Тақырыбыңыз бойынша оқу видеосын жасаңыз</h1>' +
    '<p class="lead">Тақырып пен мақсатты жазыңыз. Ұстаз бен студент кейіпкерлері анимациялық сахнада тақырыпты диалог арқылы түсіндіреді.</p>' +
    '<div class="panel"><form id="aiVideoForm">' +
    '<label>Видео тақырыбы<input name="topic" maxlength="180" required placeholder="Мысалы: Клиент пен сервер қалай байланысады?"></label>' +
    '<div class="split">' +
    '<label>Не түсіну керек?<textarea name="goal" maxlength="500" required placeholder="Видеодан кейін студент нені меңгеруі керек?"></textarea></label>' +
    '<label>Кейіпкерлер<select name="cast"><option value="aigul">Ұстаз Айгүл мен студент Арман</option><option value="erlan">Ұстаз Ерлан мен студент Дана</option><option value="robot">Робот Бит пен студент Арман</option></select></label>' +
    '<label>Видео тілі<select name="language"><option value="Қазақша">Қазақша</option><option value="Русский">Орысша</option><option value="Русский и казахский">Екі тілде</option></select></label>' +
    '<label>Оқу дереккөзі<select name="source"><option value="all">Кітапхананың барлық материалы</option>' +
    (state.books || []).map(book => '<option value="' + esc(book.id) + '">' + esc(book.title) + '</option>').join('') +
    '</select></label><label>Бір сахнаның ұзақтығы<select name="duration"><option value="10">10 секунд · видео шамамен 1 минут</option><option value="14" selected>14 секунд · видео шамамен 1,5 минут</option><option value="18">18 секунд · видео шамамен 2 минут</option></select></label></div>' +
    '<p class="small">Видео осы компьютерде, браузерде жиналады. Дауыс тек көру кезінде естіледі, WebM файлына жазылмайды.</p>' +
    '<p class="error" role="alert"></p><button class="btn" type="submit">Видео жасау →</button></form></div>' +
    '<div id="aiVideoResult" aria-live="polite"></div>';
  view.querySelector('[name=language]').value = defLang;
  document.getElementById('aiVideoForm').addEventListener('submit', createRequestedVideo);
};

async function createRequestedVideo(event) {
  event.preventDefault();
  const form = event.currentTarget, button = form.querySelector('[type=submit]'), errorBox = form.querySelector('.error');
  button.disabled = true; errorBox.textContent = '';
  const values = Object.fromEntries(new FormData(form).entries());
  values.duration = Number(values.duration);
  const cast = CASTS[values.cast] || CASTS.aigul;
  const vlang = values.language === 'Русский' ? 'ru' : values.language === 'Қазақша' ? 'kk' : (lang() === 'ru' ? 'ru' : 'kk');
  try {
    if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) throw Error(tr('Бұл браузер видео жазуды қолдамайды. Жобаны жаңа Chrome немесе Edge браузерінде ашыңыз.'));
    const result = document.getElementById('aiVideoResult');
    result.innerHTML = '<div class="panel"><h2>Видео жасалып жатыр</h2><p id="aiVideoStatus" role="status">Оқу дереккөздерін іздеп, сахналарды дайындап жатырмын…</p><canvas id="lessonCanvas" width="1280" height="720" style="display:block;width:100%;height:auto;border-radius:12px;background:#dfe9f7"></canvas></div>';
    const canvas = document.getElementById('lessonCanvas');
    const stopWaiting = animatePreparation(canvas, cast, vlang);
    let story;
    try { story = await api('video-storyboard', values); } finally { stopWaiting(); }
    const timeline = buildTimeline(story.scenes, values.duration, vlang, values.topic);
    const status = msg => { const el = document.getElementById('aiVideoStatus'); if (el) el.textContent = msg; };
    status((lang() === 'ru' ? 'Фрагментов из файлов: ' : 'Файлдардан үзінді: ') + story.library_matches + ' · Wikipedia: ' + story.web_matches);
    const blob = await renderLessonVideo(canvas, timeline, cast, vlang, pct => status((lang() === 'ru' ? 'Записываю видео · ' : 'Видео жазылып жатыр · ') + pct + '%'));
    const url = URL.createObjectURL(blob);
    result.innerHTML = '<div class="panel"><h2>Видео дайын</h2><video class="generated-video" controls playsinline src="' + url + '"></video>' +
      '<div class="actions"><button type="button" class="btn" id="voicePlay">▶ Дауыспен көру</button><a class="btn secondary" href="' + url + '" download="smartedu-lesson.webm">Видеоны жүктеу ↓</a></div><p class="small">' +
      (story.mode === 'ai' ? 'Мәтінді ЖИ дайындады' : 'ЖИ қазір қолжетімсіз · сахналар табылған дереккөздерден құрылды') + ' · ' + story.scenes.length + ' · WebM</p><div class="video-sources"></div></div>';
    const video = result.querySelector('video');
    attachVoice(video, timeline, vlang);
    result.querySelector('#voicePlay').onclick = () => { video.currentTime = 0; video.muted = false; video.dataset.voice = '1'; video.play().catch(() => {}); };
    renderSources(result.querySelector('.video-sources'), story);
  } catch (error) {
    errorBox.textContent = error.message;
  } finally { button.disabled = false; }
}

function renderSources(box, story) {
  const head = document.createElement('b'); head.textContent = 'Дереккөздер'; box.append(head);
  if (story.sources && story.sources.length) {
    const list = document.createElement('ul');
    story.sources.forEach(source => {
      const item = document.createElement('li');
      if (source.kind === 'web' && /^https:\/\/([a-z]{2})\.wikipedia\.org\//.test(source.url || '')) {
        const a = document.createElement('a'); a.href = source.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = source.title + ' · Wikipedia'; item.append(a);
      } else item.textContent = source.title + (source.page ? ' · ' + source.page + '-бет' : '');
      list.append(item);
    });
    box.append(list);
  } else { const p = document.createElement('p'); p.textContent = 'Сәйкес дереккөз табылмады.'; box.append(p); }
  if (!story.library_matches) { const p = document.createElement('p'); p.textContent = 'Кітапханадан сәйкес мәтін табылмады. Нақты файлды таңдаңыз. Сканерленген PDF беттерін оқу мүмкін емес.'; box.append(p); }
}

/* ---------- Timeline: who says what, and when ---------- */
function splitSentences(text) {
  const parts = String(text || '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?…])\s+/).filter(Boolean);
  const out = [];
  for (const p of parts) {
    if (p.length <= 170) { out.push(p); continue; }
    let cur = '';
    for (const w of p.split(' ')) { if ((cur + ' ' + w).length > 150 && cur) { out.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w; }
    if (cur) out.push(cur);
  }
  // merge very short pieces so bubbles are not jumpy
  const merged = [];
  for (const s of out) { if (merged.length && (merged[merged.length - 1].length + s.length) < 90) merged[merged.length - 1] += ' ' + s; else merged.push(s); }
  return merged.length ? merged : ['…'];
}

function buildTimeline(scenes, perScene, vlang, topic) {
  const L = LINES[vlang], segs = []; let t = 0;
  const INTRO = 4, OUTRO = 4;
  segs.push({ kind: 'intro', start: t, end: t + INTRO, lines: [{ who: 'student', text: L.hello + '!', start: t + 0.8, end: t + INTRO }] }); t += INTRO;
  scenes.forEach((scene, i) => {
    const start = t, end = t + perScene;
    const question = (scene.question && String(scene.question).trim()) || L.ask[i % L.ask.length].replace('{t}', i === 0 ? (topic || scene.title) : scene.title);
    const qDur = Math.min(3.2, Math.max(2.2, question.length / 18));
    const lines = [{ who: 'student', text: question, start: start + 0.3, end: start + 0.3 + qDur }];
    const sentences = splitSentences(scene.text);
    const total = sentences.reduce((a, s) => a + s.length, 0) || 1;
    let s0 = start + 0.5 + qDur; const avail = end - s0 - 0.4;
    sentences.forEach(s => { const d = avail * s.length / total; lines.push({ who: 'teacher', text: s, start: s0, end: s0 + d }); s0 += d; });
    segs.push({ kind: 'scene', index: i, scene, start, end, lines });
    t = end;
  });
  segs.push({ kind: 'outro', start: t, end: t + OUTRO, lines: [{ who: 'student', text: L.thanks, start: t + 0.2, end: t + 2.2 }, { who: 'teacher', text: L.bye, start: t + 2.2, end: t + OUTRO }] });
  t += OUTRO;
  return { segs, total: t, count: scenes.length, topic };
}

/* ---------- Recording ---------- */
function renderLessonVideo(canvas, timeline, cast, vlang, progress) {
  const ctx = canvas.getContext('2d');
  const stream = canvas.captureStream(30);
  const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(type => MediaRecorder.isTypeSupported(type));
  const recorder = new MediaRecorder(stream, Object.assign({ videoBitsPerSecond: 2_500_000 }, mime ? { mimeType: mime } : {}));
  const chunks = [];
  recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  const finished = new Promise((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || 'video/webm' }));
    recorder.onerror = () => reject(Error(tr('Видео файлын жазу мүмкін болмады.')));
  });
  const start = performance.now(); let lastPct = -1;
  recorder.start(500);
  return new Promise((resolve, reject) => {
    const frame = () => {
      try {
        const elapsed = (performance.now() - start) / 1000;
        drawFrame(ctx, canvas.width, canvas.height, timeline, Math.min(elapsed, timeline.total - 0.001), cast, vlang);
        const pct = Math.min(99, Math.round(elapsed / timeline.total * 100)); if (pct !== lastPct) { lastPct = pct; progress(pct); }
        if (elapsed >= timeline.total) { recorder.stop(); stream.getTracks().forEach(tk => tk.stop()); finished.then(resolve, reject); }
        else requestAnimationFrame(frame);
      } catch (error) { if (recorder.state !== 'inactive') recorder.stop(); reject(error); }
    };
    requestAnimationFrame(frame);
  });
}

/* ---------- Voice-over while watching (browser speech) ---------- */
function attachVoice(video, timeline, vlang) {
  if (!('speechSynthesis' in window)) { const b = document.getElementById('voicePlay'); if (b) b.hidden = true; return; }
  const lines = timeline.segs.flatMap(s => s.lines);
  let next = 0;
  const pickVoice = () => {
    const voices = speechSynthesis.getVoices();
    const want = vlang === 'ru' ? ['ru'] : ['kk', 'ru'];
    for (const w of want) { const v = voices.find(x => x.lang.toLowerCase().startsWith(w)); if (v) return v; }
    return null;
  };
  const say = line => {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(line.text);
    const v = pickVoice(); if (v) { u.voice = v; u.lang = v.lang; } else u.lang = vlang === 'ru' ? 'ru-RU' : 'kk-KZ';
    u.pitch = line.who === 'student' ? 1.35 : 0.95; u.rate = Math.min(1.35, Math.max(0.9, line.text.length / ((line.end - line.start) * 14)));
    speechSynthesis.speak(u);
  };
  const sync = () => { next = lines.findIndex(l => l.start >= video.currentTime - 0.05); if (next < 0) next = lines.length; };
  video.addEventListener('seeked', () => { speechSynthesis.cancel(); sync(); });
  video.addEventListener('pause', () => speechSynthesis.cancel());
  video.addEventListener('ended', () => { speechSynthesis.cancel(); video.dataset.voice = ''; });
  video.addEventListener('play', sync);
  video.addEventListener('timeupdate', () => {
    if (video.dataset.voice !== '1' || video.paused) return;
    while (next < lines.length && lines[next].start <= video.currentTime) { say(lines[next]); next++; }
  });
}

/* ---------- Drawing ---------- */
const BOARD = { x: 330, y: 56, w: 620, h: 400 };
const FONT = '"Segoe UI", "Noto Sans", Arial, sans-serif';

function drawFrame(ctx, W, H, tl, t, cast, vlang) {
  const seg = tl.segs.find(s => t >= s.start && t < s.end) || tl.segs[tl.segs.length - 1];
  const local = t - seg.start, dur = seg.end - seg.start, p = Math.min(1, local / dur);
  const line = seg.lines.find(l => t >= l.start && t < l.end) || null;
  drawClassroom(ctx, W, H, t);
  // Whiteboard
  ctx.save();
  roundRect(ctx, BOARD.x - 14, BOARD.y - 14, BOARD.w + 28, BOARD.h + 28, 18); ctx.fillStyle = '#8a6a48'; ctx.fill();
  roundRect(ctx, BOARD.x, BOARD.y, BOARD.w, BOARD.h, 10); ctx.fillStyle = '#fdfdf8'; ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#d24c4c'; ctx.fillRect(BOARD.x + 30, BOARD.y + BOARD.h + 2, 46, 10); ctx.fillStyle = '#2f5be7'; ctx.fillRect(BOARD.x + 86, BOARD.y + BOARD.h + 2, 46, 10);
  const L = LINES[vlang];
  if (seg.kind === 'intro') drawIntroBoard(ctx, tl.topic, L, local);
  else if (seg.kind === 'outro') drawOutroBoard(ctx, tl, L, local);
  else {
    const sc = seg.scene;
    ctx.fillStyle = '#6b7790'; ctx.font = 'bold 16px ' + FONT; ctx.textAlign = 'left';
    ctx.fillText((L.scene + ' ' + (seg.index + 1) + ' / ' + tl.count).toUpperCase(), BOARD.x + 28, BOARD.y + 36);
    ctx.fillStyle = '#1c2a4a'; ctx.font = 'bold 32px ' + FONT;
    const titleLines = wrapText(ctx, sc.title, BOARD.x + 28, BOARD.y + 78, BOARD.w - 56, 38, 2, Math.min(1, local / 1.2));
    const top = BOARD.y + 78 + titleLines * 38;
    drawIllustration(ctx, pickVisual(sc, seg.index), { x: BOARD.x + 30, y: top, w: BOARD.w - 60, h: BOARD.y + BOARD.h - top - 20 }, p, t, sc);
  }
  // Characters
  const tTalk = line && line.who === 'teacher', sTalk = line && line.who === 'student';
  const enter = seg.kind === 'intro' ? easeOut(Math.min(1, local / 1.1)) : 1;
  drawPerson(ctx, cast.teacher, { x: 170 - (1 - enter) * 260, y: 700, s: 1.12, dir: 1, talk: tTalk, t, point: tTalk && seg.kind === 'scene' ? 1 : 0, wave: seg.kind === 'outro' && local > 2.2 });
  drawPerson(ctx, cast.student, { x: 1110 + (1 - enter) * 260, y: 700, s: 0.98, dir: -1, talk: sTalk, t: t + 1.7, point: 0, wave: seg.kind === 'intro' && local > 0.8 && local < 3, raise: sTalk && seg.kind === 'scene' });
  // Speech bubble
  if (line) drawBubble(ctx, line, t, line.who === 'teacher' ? cast.teacher.name : cast.student.name);
  // Progress bar
  ctx.fillStyle = 'rgba(28,42,74,.15)'; ctx.fillRect(0, H - 6, W, 6);
  ctx.fillStyle = '#2f5be7'; ctx.fillRect(0, H - 6, W * (t / tl.total), 6);
  ctx.fillStyle = 'rgba(28,42,74,.55)'; ctx.font = 'bold 18px ' + FONT; ctx.textAlign = 'right'; ctx.fillText('SmartEdu.', W - 24, 34); ctx.textAlign = 'left';
  // Fade between segments
  const fade = Math.max(0, 1 - local / 0.45);
  if (fade > 0 && seg.start > 0) { ctx.fillStyle = 'rgba(255,255,255,' + (fade * 0.85) + ')'; ctx.fillRect(0, 0, W, H); }
}

function drawClassroom(ctx, W, H, t) {
  const wall = ctx.createLinearGradient(0, 0, 0, H); wall.addColorStop(0, '#e6eefb'); wall.addColorStop(1, '#d4e1f4');
  ctx.fillStyle = wall; ctx.fillRect(0, 0, W, H);
  // window with drifting clouds
  ctx.save(); roundRect(ctx, 1010, 70, 220, 170, 10); ctx.fillStyle = '#9fd2f5'; ctx.fill(); ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,.95)';
  for (let i = 0; i < 3; i++) { const cx = 1000 + ((t * (14 + i * 6) + i * 90) % 280), cy = 110 + i * 42; drawCloud(ctx, cx, cy, 16 + i * 3); }
  ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.arc(1195, 100, 18, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 8; roundRect(ctx, 1010, 70, 220, 170, 10); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(1120, 70); ctx.lineTo(1120, 240); ctx.moveTo(1010, 155); ctx.lineTo(1230, 155); ctx.lineWidth = 5; ctx.stroke();
  // plant and shelf on the left
  ctx.fillStyle = '#c98b52'; ctx.fillRect(40, 250, 210, 12);
  [['#2f5be7', 22], ['#f08a24', 18], ['#2fb37f', 26], ['#d9467a', 20]].forEach(([c, w], i) => { ctx.fillStyle = c; ctx.fillRect(60 + i * 32, 250 - (60 + (i % 2) * 14), w, 60 + (i % 2) * 14); });
  ctx.fillStyle = '#7c5a3a'; ctx.beginPath(); ctx.moveTo(195, 250); ctx.lineTo(235, 250); ctx.lineTo(229, 214); ctx.lineTo(201, 214); ctx.fill();
  ctx.fillStyle = '#3f9d5d'; for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + (i - 2) * 0.45 + Math.sin(t * 1.3 + i) * 0.05; ctx.beginPath(); ctx.ellipse(215 + Math.cos(a) * 20, 210 + Math.sin(a) * 22, 8, 20, a + Math.PI / 2, 0, Math.PI * 2); ctx.fill(); }
  // floor
  const floor = ctx.createLinearGradient(0, 600, 0, H); floor.addColorStop(0, '#c9a77f'); floor.addColorStop(1, '#b38d63');
  ctx.fillStyle = floor; ctx.fillRect(0, 600, W, H - 600);
  ctx.strokeStyle = 'rgba(90,60,30,.18)'; ctx.lineWidth = 2; for (let x = -200; x < W; x += 140) { ctx.beginPath(); ctx.moveTo(x, H); ctx.lineTo(x + 120, 600); ctx.stroke(); }
}

function drawCloud(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.arc(x + r, y - r * 0.5, r * 1.1, 0, Math.PI * 2); ctx.arc(x + r * 2.1, y, r * 0.9, 0, Math.PI * 2); ctx.fill(); }

function drawIntroBoard(ctx, topic, L, local) {
  const a = Math.min(1, local / 0.8);
  ctx.globalAlpha = a; ctx.textAlign = 'center';
  ctx.fillStyle = '#2f5be7'; ctx.font = 'bold 20px ' + FONT; ctx.fillText(L.present.toUpperCase(), BOARD.x + BOARD.w / 2, BOARD.y + 90);
  ctx.fillStyle = '#1c2a4a'; ctx.font = 'bold 44px ' + FONT;
  wrapText(ctx, topic, BOARD.x + BOARD.w / 2, BOARD.y + 170, BOARD.w - 80, 52, 3, 1, 'center');
  for (let i = 0; i < 12; i++) { // confetti
    const ang = i / 12 * Math.PI * 2, r = 40 + local * 70;
    ctx.fillStyle = ['#2f5be7', '#f08a24', '#2fb37f', '#d9467a'][i % 4];
    ctx.beginPath(); ctx.arc(BOARD.x + BOARD.w / 2 + Math.cos(ang) * r * 2.4, BOARD.y + 330 + Math.sin(ang) * r * 0.45, 6, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1; ctx.textAlign = 'left';
}

function drawOutroBoard(ctx, tl, L, local) {
  ctx.textAlign = 'center';
  ctx.fillStyle = '#2fb37f'; ctx.font = 'bold 120px ' + FONT;
  const s = 1 + Math.sin(local * 5) * 0.04; ctx.save(); ctx.translate(BOARD.x + BOARD.w / 2, BOARD.y + 200); ctx.scale(s, s); ctx.fillText('✓', 0, 0); ctx.restore();
  ctx.fillStyle = '#1c2a4a'; ctx.font = 'bold 34px ' + FONT;
  wrapText(ctx, tl.topic, BOARD.x + BOARD.w / 2, BOARD.y + 280, BOARD.w - 80, 40, 2, 1, 'center');
  ctx.fillStyle = '#6b7790'; ctx.font = '22px ' + FONT; ctx.fillText('SmartEdu.', BOARD.x + BOARD.w / 2, BOARD.y + 370);
  ctx.textAlign = 'left';
}

function pickVisual(scene, i) {
  const v = ((scene.visual || '') + ' ' + scene.title + ' ' + scene.text).toLowerCase();
  if (/client_server|клиент|сервер|server|client|http|сұрау|запрос/.test(v) && i !== 4 && i !== 5) return i % 2 ? 'client_server' : 'network';
  if (/layers|осі|osi|деңгей|уров|стек|tcp\/ip/.test(v)) return 'layers';
  return ['network', 'idea', 'steps', 'client_server', 'quiz', 'summary'][i % 6];
}

function drawIllustration(ctx, kind, b, p, t, scene) {
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  if (kind === 'client_server') {
    const lx = b.x + 70, rx = b.x + b.w - 70, y = cy + 10;
    laptop(ctx, lx, y, 1); serverRack(ctx, rx, y, t);
    ctx.strokeStyle = '#b8c4dc'; ctx.lineWidth = 4; ctx.setLineDash([10, 10]); ctx.lineDashOffset = -t * 30;
    ctx.beginPath(); ctx.moveTo(lx + 70, y - 22); ctx.lineTo(rx - 60, y - 22); ctx.moveTo(rx - 60, y + 22); ctx.lineTo(lx + 70, y + 22); ctx.stroke(); ctx.setLineDash([]);
    const k = (t * 0.45) % 1, go = k < 0.5, q = go ? k * 2 : (k - 0.5) * 2;
    const px = go ? lx + 70 + (rx - lx - 130) * q : rx - 60 - (rx - lx - 130) * q, py = go ? y - 22 : y + 22;
    envelope(ctx, px, py, go ? '#f08a24' : '#2fb37f');
    ctx.font = 'bold 18px ' + FONT; ctx.textAlign = 'center'; ctx.fillStyle = '#f08a24'; ctx.fillText('REQUEST →', cx, y - 40); ctx.fillStyle = '#2fb37f'; ctx.fillText('← RESPONSE', cx, y + 58);
  } else if (kind === 'network') {
    const nodes = [[0.1, 0.5], [0.32, 0.18], [0.32, 0.82], [0.58, 0.5], [0.85, 0.22], [0.85, 0.78]].map(([x, y]) => [b.x + x * b.w, b.y + y * b.h]);
    const edges = [[0, 1], [0, 2], [1, 3], [2, 3], [3, 4], [3, 5], [1, 4]];
    ctx.strokeStyle = '#b8c4dc'; ctx.lineWidth = 4; edges.forEach(([a, c]) => { ctx.beginPath(); ctx.moveTo(...nodes[a]); ctx.lineTo(...nodes[c]); ctx.stroke(); });
    const path = [0, 1, 3, 5], seg = (t * 0.9) % (path.length - 1), si = Math.floor(seg), f = seg - si;
    const A = nodes[path[si]], B = nodes[path[si + 1]];
    nodes.forEach((n, i) => { const on = path[si] === i || path[si + 1] === i; ctx.fillStyle = on ? '#2f5be7' : '#dbe5fb'; ctx.beginPath(); ctx.arc(n[0], n[1], on ? 24 : 20, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = on ? '#fff' : '#2f5be7'; ctx.font = 'bold 16px ' + FONT; ctx.textAlign = 'center'; ctx.fillText(String(i + 1), n[0], n[1] + 6); });
    ctx.fillStyle = '#ffb703'; ctx.beginPath(); ctx.arc(A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f, 11, 0, Math.PI * 2); ctx.fill();
  } else if (kind === 'layers') {
    const names = ['Application', 'Transport (TCP/UDP)', 'Network (IP)', 'Link'], cols = ['#2f5be7', '#2fb37f', '#f08a24', '#d9467a'];
    names.forEach((n, i) => { const show = Math.min(1, Math.max(0, p * 5 - i)); if (!show) return; const h = b.h / 5, y = b.y + 8 + i * (h + 8);
      ctx.globalAlpha = show; roundRect(ctx, b.x + 60 + (1 - show) * 40, y, b.w - 120, h, 10); ctx.fillStyle = cols[i]; ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = 'bold 20px ' + FONT; ctx.textAlign = 'center'; ctx.fillText(n, cx, y + h / 2 + 7); ctx.globalAlpha = 1; });
  } else if (kind === 'idea') {
    const glow = 0.5 + Math.sin(t * 3) * 0.25;
    ctx.fillStyle = 'rgba(255,209,102,' + glow + ')'; ctx.beginPath(); ctx.arc(cx, cy - 10, 80, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#f0a500'; ctx.lineWidth = 5; for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2 + t * 0.4; ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * 92, cy - 10 + Math.sin(a) * 92); ctx.lineTo(cx + Math.cos(a) * 118, cy - 10 + Math.sin(a) * 118); ctx.stroke(); }
    ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.arc(cx, cy - 20, 50, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#8b95a8'; roundRect(ctx, cx - 24, cy + 26, 48, 34, 6); ctx.fill();
  } else if (kind === 'steps' || kind === 'summary') {
    const items = splitSentences(scene.text).slice(0, 3).map(s => s.split(' ').slice(0, 7).join(' ') + (s.split(' ').length > 7 ? '…' : ''));
    const n = items.length;
    items.forEach((s, i) => { const show = Math.min(1, Math.max(0, p * (n + 1) - i * 1.1)); if (!show) return; const y = b.y + 20 + i * (b.h / n);
      ctx.globalAlpha = show;
      ctx.fillStyle = kind === 'summary' ? '#2fb37f' : '#2f5be7'; ctx.beginPath(); ctx.arc(b.x + 34, y + 18, 20, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = 'bold 20px ' + FONT; ctx.textAlign = 'center'; ctx.fillText(kind === 'summary' ? '✓' : String(i + 1), b.x + 34, y + 25);
      ctx.textAlign = 'left'; ctx.fillStyle = '#1c2a4a'; ctx.font = '22px ' + FONT; wrapText(ctx, s, b.x + 70, y + 26, b.w - 80, 28, 2, 1); ctx.globalAlpha = 1; });
  } else if (kind === 'quiz') {
    ctx.fillStyle = '#2f5be7'; ctx.font = 'bold 130px ' + FONT; ctx.textAlign = 'center';
    ctx.save(); ctx.translate(cx - 120, cy + 40); ctx.rotate(Math.sin(t * 2) * 0.12); ctx.fillText('?', 0, 0); ctx.restore();
    ['A', 'B', 'C'].forEach((o, i) => { const y = b.y + 20 + i * (b.h / 3.2), ok = i === 1 && p > 0.55;
      roundRect(ctx, cx - 10, y, 230, 50, 12); ctx.fillStyle = ok ? '#2fb37f' : '#eef3ff'; ctx.fill();
      ctx.fillStyle = ok ? '#fff' : '#1c2a4a'; ctx.font = 'bold 22px ' + FONT; ctx.textAlign = 'left'; ctx.fillText(o + (ok ? '   ✓' : ''), cx + 10, y + 33); });
  }
  ctx.restore(); ctx.textAlign = 'left';
}

function laptop(ctx, x, y) {
  roundRect(ctx, x - 55, y - 60, 110, 74, 8); ctx.fillStyle = '#1c2a4a'; ctx.fill();
  roundRect(ctx, x - 47, y - 52, 94, 58, 4); ctx.fillStyle = '#7fb3ff'; ctx.fill();
  ctx.fillStyle = '#9aa6bd'; ctx.beginPath(); ctx.moveTo(x - 70, y + 14); ctx.lineTo(x + 70, y + 14); ctx.lineTo(x + 58, y + 26); ctx.lineTo(x - 58, y + 26); ctx.fill();
  ctx.fillStyle = '#1c2a4a'; ctx.font = 'bold 16px ' + FONT; ctx.textAlign = 'center'; ctx.fillText('CLIENT', x, y + 56);
}
function serverRack(ctx, x, y, t) {
  for (let i = 0; i < 3; i++) { roundRect(ctx, x - 48, y - 70 + i * 40, 96, 34, 6); ctx.fillStyle = '#33415f'; ctx.fill();
    ctx.fillStyle = Math.sin(t * 6 + i * 2) > 0 ? '#2fe39a' : '#1b6b4a'; ctx.beginPath(); ctx.arc(x + 32, y - 53 + i * 40, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#6f7d9c'; ctx.fillRect(x - 36, y - 56 + i * 40, 40, 5); }
  ctx.fillStyle = '#1c2a4a'; ctx.font = 'bold 16px ' + FONT; ctx.textAlign = 'center'; ctx.fillText('SERVER', x, y + 76);
}
function envelope(ctx, x, y, color) {
  roundRect(ctx, x - 18, y - 12, 36, 24, 4); ctx.fillStyle = color; ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x - 16, y - 10); ctx.lineTo(x, y + 2); ctx.lineTo(x + 16, y - 10); ctx.stroke();
}

/* A friendly flat-style character. o.dir: 1 faces right, -1 faces left. */
function drawPerson(ctx, c, o) {
  const { x, y, s, dir, talk, t } = o;
  const bob = Math.sin(t * 2.2) * 2 + (talk ? Math.sin(t * 9) * 1.5 : 0);
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,.12)'; ctx.beginPath(); ctx.ellipse(0, 0, 70, 12, 0, 0, Math.PI * 2); ctx.fill();
  ctx.scale(dir, 1);
  const robot = c.kind === 'robot', girl = c.kind === 'girl' || c.kind === 'woman';
  // legs
  ctx.fillStyle = c.pants;
  if (girl && !robot) { ctx.beginPath(); ctx.moveTo(-50, -120); ctx.lineTo(50, -120); ctx.lineTo(62, -50); ctx.lineTo(-62, -50); ctx.fill(); ctx.fillStyle = c.skin; ctx.fillRect(-30, -52, 18, 44); ctx.fillRect(12, -52, 18, 44); }
  else { roundRect(ctx, -38, -120, 32, 112, 12); ctx.fill(); roundRect(ctx, 6, -120, 32, 112, 12); ctx.fill(); }
  ctx.fillStyle = '#2b2b33'; roundRect(ctx, -44, -14, 42, 16, 8); ctx.fill(); roundRect(ctx, 4, -14, 42, 16, 8); ctx.fill();
  ctx.translate(0, bob);
  // back arm
  arm(ctx, c, -46, -232, 0.15 + Math.sin(t * 1.7) * 0.04, robot);
  // torso
  roundRect(ctx, -56, -250, 112, 140, 30); ctx.fillStyle = c.shirt; ctx.fill();
  if (robot) { ctx.fillStyle = '#9fb0cf'; roundRect(ctx, -30, -215, 60, 46, 8); ctx.fill(); ctx.fillStyle = talk && Math.sin(t * 12) > 0 ? '#2fe39a' : '#2f5be7'; ctx.beginPath(); ctx.arc(0, -192, 9, 0, Math.PI * 2); ctx.fill(); }
  else { ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.beginPath(); ctx.moveTo(-18, -250); ctx.lineTo(0, -226); ctx.lineTo(18, -250); ctx.fill(); }
  // front arm: points to the board when explaining, waves or raises a hand when asking
  let ang = -0.15 + Math.sin(t * 1.9) * 0.05;
  if (o.point) ang = -1.25 + Math.sin(t * 2.5) * 0.12;
  if (o.raise) ang = -2.55 + Math.sin(t * 6) * 0.15;
  if (o.wave) ang = -2.3 + Math.sin(t * 10) * 0.3;
  arm(ctx, c, 46, -232, ang, robot, true);
  // neck + head
  ctx.fillStyle = robot ? '#9fb0cf' : c.skin; ctx.fillRect(-12, -268, 24, 22);
  const hy = -310;
  if (robot) {
    ctx.strokeStyle = '#7a8aa6'; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(0, hy - 48); ctx.lineTo(0, hy - 72); ctx.stroke();
    ctx.fillStyle = Math.sin(t * 4) > 0 ? '#ff5d5d' : '#ffb3b3'; ctx.beginPath(); ctx.arc(0, hy - 76, 8, 0, Math.PI * 2); ctx.fill();
    roundRect(ctx, -52, hy - 48, 104, 92, 22); ctx.fillStyle = c.skin; ctx.fill();
    roundRect(ctx, -40, hy - 30, 80, 46, 14); ctx.fillStyle = '#1c2a4a'; ctx.fill();
    const blink = (t % 3.8) < 0.13; ctx.fillStyle = '#5ce1ff';
    if (blink) { ctx.fillRect(-26, hy - 8, 20, 4); ctx.fillRect(10, hy - 8, 20, 4); } else { ctx.beginPath(); ctx.arc(-14, hy - 8, 9, 0, Math.PI * 2); ctx.arc(22, hy - 8, 9, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = '#5ce1ff'; for (let i = 0; i < 5; i++) { const h = talk ? 3 + Math.abs(Math.sin(t * 14 + i)) * 10 : 3; ctx.fillRect(-18 + i * 9, hy + 30 - h / 2, 6, h); }
  } else {
    // hair behind
    ctx.fillStyle = c.hair;
    if (c.kind === 'woman') { ctx.beginPath(); ctx.arc(-6, hy - 52, 22, 0, Math.PI * 2); ctx.fill(); }
    if (c.kind === 'girl') { ctx.save(); ctx.translate(-44, hy - 4); ctx.rotate(0.25 + Math.sin(t * 3) * 0.08); roundRect(ctx, -14, 0, 28, 70, 14); ctx.fill(); ctx.restore(); }
    ctx.fillStyle = c.skin; ctx.beginPath(); ctx.ellipse(0, hy, 46, 50, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(-44, hy + 2, 8, 12, 0, 0, Math.PI * 2); ctx.fill();
    // hair front
    ctx.fillStyle = c.hair; ctx.beginPath();
    if (c.kind === 'boy') { ctx.moveTo(-48, hy - 6); ctx.quadraticCurveTo(-46, hy - 60, 0, hy - 58); ctx.quadraticCurveTo(52, hy - 58, 48, hy - 14); ctx.quadraticCurveTo(20, hy - 34, -10, hy - 30); ctx.quadraticCurveTo(-30, hy - 22, -48, hy - 6); }
    else if (c.kind === 'man') { ctx.moveTo(-47, hy - 4); ctx.quadraticCurveTo(-48, hy - 56, 2, hy - 54); ctx.quadraticCurveTo(48, hy - 52, 47, hy - 10); ctx.lineTo(40, hy - 30); ctx.quadraticCurveTo(0, hy - 40, -40, hy - 26); ctx.closePath(); }
    else { ctx.moveTo(-50, hy + 10); ctx.quadraticCurveTo(-54, hy - 58, 4, hy - 56); ctx.quadraticCurveTo(54, hy - 54, 50, hy - 6); ctx.quadraticCurveTo(26, hy - 30, -6, hy - 34); ctx.quadraticCurveTo(-30, hy - 20, -40, hy + 12); ctx.closePath(); }
    ctx.fill();
    if (c.beard) { ctx.fillStyle = c.hair; ctx.globalAlpha = 0.85; ctx.beginPath(); ctx.moveTo(-40, hy + 6); ctx.quadraticCurveTo(-36, hy + 54, 6, hy + 54); ctx.quadraticCurveTo(44, hy + 50, 42, hy + 6); ctx.quadraticCurveTo(30, hy + 28, 6, hy + 26); ctx.quadraticCurveTo(-20, hy + 28, -40, hy + 6); ctx.fill(); ctx.globalAlpha = 1; }
    // face (shifted toward facing direction)
    const fx = 8, blink = (t % 4.1) < 0.12;
    ctx.fillStyle = '#1c1c22';
    [-14, 22].forEach(ex => { if (blink) ctx.fillRect(fx + ex - 7, hy - 4, 14, 3); else { ctx.beginPath(); ctx.ellipse(fx + ex, hy - 3, 5.5, 7, 0, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(fx + ex + 2, hy - 6, 2, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#1c1c22'; } });
    ctx.strokeStyle = c.hair; ctx.lineWidth = 3.5; const lift = talk ? Math.sin(t * 5) * 2 : 0;
    ctx.beginPath(); ctx.moveTo(fx - 22, hy - 18 - lift); ctx.lineTo(fx - 7, hy - 20 - lift); ctx.moveTo(fx + 15, hy - 20 - lift); ctx.lineTo(fx + 30, hy - 18 - lift); ctx.stroke();
    if (c.glasses) { ctx.strokeStyle = '#1c2a4a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(fx - 14, hy - 3, 12, 0, Math.PI * 2); ctx.moveTo(fx + 34, hy - 3); ctx.arc(fx + 22, hy - 3, 12, 0, Math.PI * 2); ctx.moveTo(fx - 2, hy - 4); ctx.lineTo(fx + 10, hy - 4); ctx.stroke(); }
    ctx.fillStyle = 'rgba(240,120,120,.35)'; ctx.beginPath(); ctx.arc(fx - 22, hy + 14, 8, 0, Math.PI * 2); ctx.arc(fx + 32, hy + 14, 8, 0, Math.PI * 2); ctx.fill();
    if (talk) { const m = 3 + Math.abs(Math.sin(t * 13)) * 9; ctx.fillStyle = '#7a2e2e'; ctx.beginPath(); ctx.ellipse(fx + 4, hy + 24, 10, m, 0, 0, Math.PI * 2); ctx.fill(); }
    else { ctx.strokeStyle = '#7a2e2e'; ctx.lineWidth = 3.5; ctx.beginPath(); ctx.arc(fx + 4, hy + 16, 12, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke(); }
  }
  ctx.restore();
}

function arm(ctx, c, sx, sy, ang, robot, front) {
  ctx.save(); ctx.translate(sx, sy); ctx.rotate(ang);
  ctx.fillStyle = robot ? '#9fb0cf' : c.shirt; roundRect(ctx, -14, -6, 28, 92, 14); ctx.fill();
  if (front && !robot) { ctx.fillStyle = 'rgba(0,0,0,.08)'; roundRect(ctx, -14, 50, 28, 10, 4); ctx.fill(); }
  ctx.fillStyle = robot ? '#cfd8e6' : c.skin; ctx.beginPath(); ctx.arc(0, 96, 15, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawBubble(ctx, line, t, name) {
  const teacherSide = line.who === 'teacher';
  const bx = 300, by = 488, bw = 680, bh = 196;
  const appear = easeOut(Math.min(1, (t - line.start) / 0.25));
  ctx.save(); ctx.globalAlpha = appear;
  ctx.translate(bx + bw / 2, by + bh / 2); ctx.scale(0.92 + 0.08 * appear, 0.92 + 0.08 * appear); ctx.translate(-(bx + bw / 2), -(by + bh / 2));
  ctx.shadowColor = 'rgba(28,42,74,.18)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 6;
  roundRect(ctx, bx, by, bw, bh, 26); ctx.fillStyle = '#fff'; ctx.fill(); ctx.shadowColor = 'transparent';
  ctx.beginPath(); if (teacherSide) { ctx.moveTo(bx + 30, by + 60); ctx.lineTo(bx - 34, by + 30); ctx.lineTo(bx + 30, by + 110); } else { ctx.moveTo(bx + bw - 30, by + 60); ctx.lineTo(bx + bw + 34, by + 30); ctx.lineTo(bx + bw - 30, by + 110); } ctx.fill();
  ctx.fillStyle = teacherSide ? '#2f5be7' : '#f08a24'; ctx.font = 'bold 20px ' + FONT; ctx.fillText(name, bx + 30, by + 38);
  const shown = Math.min(1, (t - line.start) / Math.max(0.6, (line.end - line.start) * 0.55));
  ctx.fillStyle = '#1c2a4a';
  let size = 27; ctx.font = size + 'px ' + FONT;
  while (size > 19 && countLines(ctx, line.text, bw - 60) > 4) { size -= 2; ctx.font = size + 'px ' + FONT; }
  wrapText(ctx, line.text, bx + 30, by + 76, bw - 60, size * 1.3, 5, shown);
  ctx.restore();
}

function animatePreparation(canvas, cast, vlang) {
  const ctx = canvas.getContext('2d'), started = performance.now();
  let active = true, id = 0;
  const label = vlang === 'ru' ? 'Готовим сцены урока…' : 'Сабақ сахналары дайындалып жатыр…';
  const frame = now => {
    if (!active) return;
    const t = (now - started) / 1000;
    drawClassroom(ctx, canvas.width, canvas.height, t);
    roundRect(ctx, BOARD.x, BOARD.y, BOARD.w, BOARD.h, 10); ctx.fillStyle = '#fdfdf8'; ctx.fill();
    ctx.fillStyle = '#1c2a4a'; ctx.font = 'bold 34px ' + FONT; ctx.textAlign = 'center'; ctx.fillText(label, BOARD.x + BOARD.w / 2, BOARD.y + 170);
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(BOARD.x + BOARD.w / 2 - 50 + i * 50, BOARD.y + 250, 12 + Math.sin(t * 5 - i) * 4, 0, Math.PI * 2); ctx.fillStyle = i === Math.floor(t * 2) % 3 ? '#2f5be7' : '#c9d6f2'; ctx.fill(); }
    ctx.textAlign = 'left';
    drawPerson(ctx, cast.teacher, { x: 170, y: 700, s: 1.12, dir: 1, talk: false, t, point: 0 });
    drawPerson(ctx, cast.student, { x: 1110, y: 700, s: 0.98, dir: -1, talk: false, t: t + 1.7, raise: Math.sin(t) > 0.6 });
    id = requestAnimationFrame(frame);
  };
  id = requestAnimationFrame(frame);
  return () => { active = false; cancelAnimationFrame(id); };
}

/* ---------- helpers ---------- */
function easeOut(x) { return 1 - Math.pow(1 - x, 3); }
function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function lineBreak(ctx, text, maxWidth) {
  const words = String(text || '').split(/\s+/); let line = ''; const lines = [];
  for (const w of words) { const next = line ? line + ' ' + w : w; if (ctx.measureText(next).width > maxWidth && line) { lines.push(line); line = w; } else line = next; }
  if (line) lines.push(line); return lines;
}
function countLines(ctx, text, maxWidth) { return lineBreak(ctx, text, maxWidth).length; }
function wrapText(ctx, text, x, y, maxWidth, lineHeight, maxLines, shown = 1, align = 'left') {
  const lines = lineBreak(ctx, text, maxWidth).slice(0, maxLines);
  let budget = Math.round(lines.join(' ').length * shown);
  ctx.textAlign = align;
  lines.forEach((ln, i) => { if (budget <= 0) return; const part = ln.slice(0, budget); budget -= ln.length + 1; ctx.fillText(part, x, y + i * lineHeight, maxWidth); });
  ctx.textAlign = 'left';
  return lines.length;
}

const previousChatView = window.chatView;
window.chatView = function () {
  previousChatView();
  const lead = document.querySelector('#view .lead');
  if (!lead) return;
  const note = document.createElement('p');
  note.className = 'small ai-setup-note';
  note.textContent = state.model_available
    ? 'Модель қосылған: чат оқу материалдарын пайдаланып жауап құрастырады.'
    : 'Модель қосылмаған кезде чат кітапхана ішінен жауап іздейді. OpenRouter кілтін SmartEdu/.env файлына қоссаңыз, чат сұраққа ЖИ жауабын құрастырады.';
  lead.after(note);
};
