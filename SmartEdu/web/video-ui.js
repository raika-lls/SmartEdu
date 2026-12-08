/* Student flow: AI creates scenes; the browser renders a playable WebM lesson. */

window.videoStudio = function () {
  activeVideoJob = '';
  const view = document.getElementById('view');
  view.innerHTML = '<h1>Сұрақтарға жауап беріп, видео жасаңыз</h1>' +
    '<p class="lead">Тақырып пен оқу мақсатын таңдаңыз. ЖИ оқу көріністерін дайындап, платформа дайын видеоны осы бетте көрсетеді.</p>' +
    '<div class="panel"><form id="aiVideoForm">' +
    '<label>Видео тақырыбы<input name="topic" maxlength="180" required placeholder="Мысалы: Клиент пен сервер қалай байланысады?"></label>' +
    '<div class="split"><label>Пән<input name="subject" maxlength="120" value="Желілік бағдарламалау" required></label>' +
    '<label>Кімге арналған?<select name="audience"><option>Мектеп оқушылары</option><option>Бастауыш курс студенттері</option><option>Орта деңгейдегі студенттер</option><option>Жалпы аудитория</option></select></label>' +
    '<label>Нені үйрену керек?<textarea name="goal" maxlength="500" required placeholder="Видео соңында оқушы не түсінуі керек?"></textarea></label>' +
    '<label>Көркемдеу мәнері<select name="style"><option>Түсінікті оқу анимациясы</option><option>Қарапайым сызбалар мен инфографика</option><option>Ғылыми деректі фильм мәнері</option><option>Жеңіл әрі көңілді мультфильм</option></select></label>' +
    '<label>Видео тілі<select name="language"><option>Қазақша</option><option>Орысша</option><option>Ағылшынша</option></select></label>' +
    '<label>Оқу дереккөзі<select name="source"><option value="all">Кітапханадағы материалдар</option>' +
    (state.books || []).map(book => '<option value="' + esc(book.id) + '">' + esc(book.title) + '</option>').join('') +
    '</select></label><label>Ұзақтығы әр көрініс үшін<select name="duration"><option value="4">4 секунд · барлығы 24 секунд</option><option value="6">6 секунд · барлығы 36 секунд</option><option value="8" selected>8 секунд · барлығы 48 секунд</option></select></label></div>' +
    '<p class="small">Дайын оқу видеосы браузерде жасалады. Видео сервисінің қолжетімділігіне тәуелді емес.</p>' +
    '<p class="error" role="alert"></p><button class="btn" type="submit">Сұраныс бойынша видео жасау →</button></form></div>' +
    '<div id="aiVideoResult" aria-live="polite"></div>';
  document.getElementById('aiVideoForm').addEventListener('submit', createRequestedVideo);
};

async function createRequestedVideo(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('[type=submit]');
  const errorBox = form.querySelector('.error');
  button.disabled = true;
  errorBox.textContent = '';
  const values = Object.fromEntries(new FormData(form).entries());
  values.duration = Number(values.duration);
  try {
    const result = document.getElementById('aiVideoResult');
    result.innerHTML = '<div class="panel"><h2>Видео жасалып жатыр</h2><p id="aiVideoStatus" role="status">ЖИ сабақ көріністерін дайындауда…</p><canvas id="lessonCanvas" width="1280" height="720" style="display:none"></canvas></div>';
    const story = await api('video-storyboard', values);
    if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) throw Error('Бұл браузер видео жасауды қолдамайды. Chrome немесе Edge браузерінің соңғы нұсқасын ашыңыз.');
    const canvas = document.getElementById('lessonCanvas');
    const blob = await renderLessonVideo(canvas, story.scenes, values.duration, message => {
      const status = document.getElementById('aiVideoStatus');
      if (status) status.textContent = message;
    });
    const url = URL.createObjectURL(blob);
    result.innerHTML = '<div class="panel"><h2>Оқу видеосы дайын</h2><video class="generated-video" controls playsinline autoplay src="' + url + '"></video>' +
      '<a class="btn" href="' + url + '" download="smartedu-lesson.webm">Видеоны жүктеу ↓</a><p class="small">' +
      (story.mode === 'ai' ? 'ЖИ дайындаған' : 'Дайын оқу үлгісі негізіндегі') + ' көріністер · ' + story.scenes.length + ' көрініс · WebM</p></div>';
  } catch (error) {
    errorBox.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

function renderLessonVideo(canvas, scenes, secondsPerScene, progress) {
  const ctx = canvas.getContext('2d');
  const stream = canvas.captureStream(24);
  const mime = ['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find(type => MediaRecorder.isTypeSupported(type));
  const recorder = new MediaRecorder(stream, mime ? {mimeType:mime} : undefined);
  const chunks = [];
  recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  const finished = new Promise((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, {type: recorder.mimeType || 'video/webm'}));
    recorder.onerror = () => reject(Error('Видео файлын жазу мүмкін болмады.'));
  });
  const total = scenes.length * Number(secondsPerScene || 4);
  const start = performance.now();
  recorder.start(500);
  return new Promise((resolve, reject) => {
    const frame = () => {
      try {
        const elapsed = (performance.now() - start) / 1000;
        const index = Math.min(scenes.length - 1, Math.floor(elapsed / Number(secondsPerScene || 4)));
        const scene = scenes[index];
        drawLessonFrame(ctx, canvas.width, canvas.height, scene, index, elapsed);
        progress('Видео кадрлары жазылуда · ' + Math.min(99, Math.round(elapsed / total * 100)) + '%');
        if (elapsed >= total) { recorder.stop(); stream.getTracks().forEach(track => track.stop()); finished.then(resolve, reject); }
        else requestAnimationFrame(frame);
      } catch (error) { if (recorder.state !== 'inactive') recorder.stop(); reject(error); }
    };
    requestAnimationFrame(frame);
  });
}

function drawLessonFrame(ctx, width, height, scene, index, time) {
  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, '#102844'); gradient.addColorStop(1, '#185a72');
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = 'rgba(91,210,191,.12)';
  for (let n = 0; n < 7; n++) { const x = ((n * 193 + time * (20 + n * 3)) % (width + 100)) - 50; ctx.beginPath(); ctx.arc(x, 120 + n * 95, 22 + n * 3, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = '#65d6c1'; ctx.font = 'bold 26px Arial'; ctx.fillText('SMARTEDU  ·  ' + String(index + 1).padStart(2,'0'), 76, 82);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 48px Arial'; wrapCanvasText(ctx, scene.title, 76, 190, width - 152, 58, 2);
  ctx.fillStyle = '#dcebf4'; ctx.font = '30px Arial'; wrapCanvasText(ctx, scene.text, 80, 350, width - 160, 44, 4);
  ctx.fillStyle = 'rgba(255,255,255,.12)'; ctx.fillRect(76, 590, width - 152, 7);
  ctx.fillStyle = '#65d6c1'; ctx.fillRect(76, 590, (width - 152) * ((index + Math.min(1, (time % 4) / 4)) / 6), 7);
  ctx.fillStyle = '#a8bdcc'; ctx.font = '20px Arial'; ctx.fillText(scene.visual, 80, 650);
}

function wrapCanvasText(ctx, text, x, y, maxWidth, lineHeight, maxLines) {
  const words = String(text || '').split(/\s+/); let line = '', lines = [];
  for (const word of words) { const next = line ? line + ' ' + word : word; if (ctx.measureText(next).width > maxWidth && line) { lines.push(line); line = word; } else line = next; }
  if (line) lines.push(line);
  lines.slice(0, maxLines).forEach((value, i) => ctx.fillText(value, x, y + i * lineHeight, maxWidth));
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
