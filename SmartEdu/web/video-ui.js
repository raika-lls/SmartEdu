/* Student flow: AI creates scenes; the browser renders a playable WebM lesson. */

window.videoStudio = function () {
  const view = document.getElementById('view');
  view.innerHTML = '<h1>Создайте учебное видео по своей теме</h1>' +
    '<p class="lead">Укажите тему и цель урока. SmartEdu подберёт материалы и соберёт готовое видео с разъяснениями.</p>' +
    '<div class="panel"><form id="aiVideoForm">' +
    '<label>Тема видео<input name="topic" maxlength="180" required placeholder="Например: Как связаны клиент и сервер?"></label>' +
    '<div class="split">' +
    '<label>Что нужно понять?<textarea name="goal" maxlength="500" required placeholder="Что студент должен усвоить после видео?"></textarea></label>' +
    '<label>Стиль видео<select name="style"><option>Понятная учебная анимация</option><option>Схемы и инфографика</option><option>Научно-популярный стиль</option><option>Лёгкий мультфильм</option></select></label>' +
    '<label>Язык видео<select name="language"><option value="Русский">Русский</option><option value="Қазақша">Қазақский</option><option value="Русский и казахский">Русский и казахский</option></select></label>' +
    '<label>Учебный источник<select name="source"><option value="all">Все материалы библиотеки</option>' +
    (state.books || []).map(book => '<option value="' + esc(book.id) + '">' + esc(book.title) + '</option>').join('') +
    '</select></label><label>Время на одну сцену<select name="duration"><option value="8">8 секунд · видео около 48 секунд</option><option value="12">12 секунд · видео около 72 секунд</option><option value="16" selected>16 секунд · видео около 96 секунд</option></select></label></div>' +
    '<p class="small">Видео собирается здесь из учебных сцен и найденных источников.</p>' +
    '<p class="error" role="alert"></p><button class="btn" type="submit">Создать видео →</button></form></div>' +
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
    result.innerHTML = '<div class="panel"><h2>Создаю видео</h2><p id="aiVideoStatus" role="status">Ищу учебные источники и готовлю сцены…</p><canvas id="lessonCanvas" width="1280" height="720" style="display:block;width:100%;height:auto;border-radius:12px;background:#102844"></canvas></div>';
    const canvas = document.getElementById('lessonCanvas');
    const stopWaiting = animatePreparation(canvas, values.language);
    let story;
    try { story = await api('video-storyboard', values); } finally { stopWaiting(); }
    const sourceStatus=document.getElementById('aiVideoStatus');
    if(sourceStatus)sourceStatus.textContent='Фрагментов из файлов: '+story.library_matches+' · статей Wikipedia: '+story.web_matches+' · собираю видео…';
    if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) throw Error('Этот браузер не поддерживает запись видео. Откройте проект в актуальном Chrome или Edge.');
    const blob = await renderLessonVideo(canvas, story.scenes, values.duration, message => {
      const status = document.getElementById('aiVideoStatus');
      if (status) status.textContent = message;
    });
    const url = URL.createObjectURL(blob);
    result.innerHTML = '<div class="panel"><h2>Видео готово</h2><video class="generated-video" controls playsinline autoplay src="' + url + '"></video>' +
      '<a class="btn" href="' + url + '" download="smartedu-lesson.webm">Скачать видео ↓</a><p class="small">' +
      (story.mode === 'ai' ? 'Текст подготовлен ИИ' : 'ИИ сейчас недоступен · сцены собраны по найденным источникам') + ' · ' + story.scenes.length + ' сцен · WebM</p><div class="video-sources"></div></div>';
    const sourceBox = result.querySelector('.video-sources');
    const sourceTitle = document.createElement('b');
    sourceTitle.textContent = 'Источники';
    sourceBox.append(sourceTitle);
    if (story.sources && story.sources.length) {
      const list = document.createElement('ul');
      story.sources.forEach(source => {
        const item=document.createElement('li');
        if(source.kind==='web' && /^https:\/\/([a-z]{2})\.wikipedia\.org\//.test(source.url||'')){
          const link=document.createElement('a');link.href=source.url;link.target='_blank';link.rel='noopener noreferrer';link.textContent=source.title+' · Wikipedia';item.append(link);
        }else item.textContent=source.title+(source.page?' · стр. '+source.page:'');
        list.append(item);
      });
      sourceBox.append(list);
    } else {
      const note=document.createElement('p'); note.textContent='Подходящие источники не найдены.'; sourceBox.append(note);
    }
    if(!story.library_matches){
      const note=document.createElement('p');note.textContent='В библиотеке не найден подходящий текст. Выберите конкретный файл. PDF со сканированными страницами без текстового слоя прочитать нельзя.';sourceBox.append(note);
    }
    const video = result.querySelector('video');
    video.muted = true;
    video.play().catch(() => {});
  } catch (error) {
    errorBox.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

function animatePreparation(canvas, language) {
  const ctx = canvas.getContext('2d'), started = performance.now();
  let active = true, frameId = 0;
  const label = language === 'Қазақша' ? 'Сабақ көріністері дайындалып жатыр…' : language === 'Русский и казахский' ? 'Готовим сцены / Сахналарды дайындаймыз…' : 'Готовим сцены урока…';
  const frame = now => {
    if (!active) return;
    const t = (now - started) / 1000, w = canvas.width, h = canvas.height;
    const bg = ctx.createLinearGradient(0,0,w,h); bg.addColorStop(0,'#102844'); bg.addColorStop(1,'#185a72'); ctx.fillStyle=bg; ctx.fillRect(0,0,w,h);
    ctx.fillStyle='#65d6c1'; ctx.font='bold 28px Arial'; ctx.fillText('SMARTEDU',76,90);
    ctx.fillStyle='#fff'; ctx.font='bold 42px Arial'; ctx.fillText(label,76,190);
    ctx.fillStyle='rgba(255,255,255,.2)'; ctx.fillRect(76,360,w-152,8);
    ctx.fillStyle='#65d6c1'; ctx.beginPath(); ctx.arc(76+((t*180)%(w-152)),364,18,0,Math.PI*2); ctx.fill();
    for(let i=0;i<3;i++){ctx.beginPath();ctx.arc(w/2-70+i*70,500,13+(Math.sin(t*4-i)*4),0,Math.PI*2);ctx.fillStyle=i===Math.floor(t*2)%3?'#ffd166':'#dcebf4';ctx.fill();}
    frameId=requestAnimationFrame(frame);
  };
  frameId=requestAnimationFrame(frame);
  return () => { active=false; cancelAnimationFrame(frameId); };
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
        drawLessonFrame(ctx, canvas.width, canvas.height, scene, index, elapsed, Number(secondsPerScene || 12));
        progress('Записываю кадры видео · ' + Math.min(99, Math.round(elapsed / total * 100)) + '%');
        if (elapsed >= total) { recorder.stop(); stream.getTracks().forEach(track => track.stop()); finished.then(resolve, reject); }
        else requestAnimationFrame(frame);
      } catch (error) { if (recorder.state !== 'inactive') recorder.stop(); reject(error); }
    };
    requestAnimationFrame(frame);
  });
}

function drawLessonFrame(ctx, width, height, scene, index, time, sceneDuration) {
  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, '#102844'); gradient.addColorStop(1, '#185a72');
  ctx.fillStyle = gradient; ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = 'rgba(91,210,191,.12)';
  for (let n = 0; n < 7; n++) { const x = ((n * 193 + time * (20 + n * 3)) % (width + 100)) - 50; ctx.beginPath(); ctx.arc(x, 120 + n * 95, 22 + n * 3, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = '#65d6c1'; ctx.font = 'bold 26px Arial'; ctx.fillText('SMARTEDU  ·  ' + String(index + 1).padStart(2,'0'), 76, 82);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 44px Arial'; wrapCanvasText(ctx, scene.title, 76, 175, width - 152, 54, 2);
  ctx.fillStyle = '#dcebf4'; ctx.font = '26px Arial'; wrapCanvasText(ctx, scene.text, 80, 270, width - 160, 34, 8);
  const centers = [width * .22, width * .5, width * .78], y = 555;
  ctx.strokeStyle = 'rgba(210,240,248,.58)'; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(centers[0], y); ctx.lineTo(centers[2], y); ctx.stroke();
  centers.forEach((x, i) => { const active = i === index % centers.length; ctx.beginPath(); ctx.arc(x, y, active ? 29 + Math.sin(time * 4) * 5 : 22, 0, Math.PI * 2); ctx.fillStyle = active ? '#65d6c1' : '#dcebf4'; ctx.fill(); ctx.fillStyle = '#102844'; ctx.font = 'bold 20px Arial'; ctx.textAlign = 'center'; ctx.fillText(String(i + 1), x, y + 7); });
  const packetX = centers[0] + ((time * 150) % (centers[2] - centers[0]));
  ctx.beginPath(); ctx.arc(packetX, y, 12, 0, Math.PI * 2); ctx.fillStyle = '#ffd166'; ctx.fill(); ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(255,255,255,.12)'; ctx.fillRect(76, 635, width - 152, 7);
  ctx.fillStyle = '#65d6c1'; ctx.fillRect(76, 635, (width - 152) * ((index + Math.min(1, (time % sceneDuration) / sceneDuration)) / 6), 7);
  ctx.fillStyle = '#a8bdcc'; ctx.font = '20px Arial'; ctx.fillText(scene.visual, 80, 685);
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
