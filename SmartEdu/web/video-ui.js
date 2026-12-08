/* Student flow: answer a few questions, then generate and preview a real video clip. */
let activeVideoJob = '';

window.videoStudio = function () {
  activeVideoJob = '';
  const view = document.getElementById('view');
  view.innerHTML = '<h1>Сұрақтарға жауап беріп, видео жасаңыз</h1>' +
    '<p class="lead">Тақырып пен оқу мақсатын таңдаңыз. Қызмет сұраныс бойынша видеоклип жасап, дайын болғанда осы бетте көрсетеді.</p>' +
    '<div class="panel"><form id="aiVideoForm">' +
    '<label>Видео тақырыбы<input name="topic" maxlength="180" required placeholder="Мысалы: Клиент пен сервер қалай байланысады?"></label>' +
    '<div class="split"><label>Пән<input name="subject" maxlength="120" value="Желілік бағдарламалау" required></label>' +
    '<label>Кімге арналған?<select name="audience"><option>Мектеп оқушылары</option><option>Бастауыш курс студенттері</option><option>Орта деңгейдегі студенттер</option><option>Жалпы аудитория</option></select></label>' +
    '<label>Нені үйрену керек?<textarea name="goal" maxlength="500" required placeholder="Видео соңында оқушы не түсінуі керек?"></textarea></label>' +
    '<label>Көркемдеу мәнері<select name="style"><option>Түсінікті оқу анимациясы</option><option>Қарапайым сызбалар мен инфографика</option><option>Ғылыми деректі фильм мәнері</option><option>Жеңіл әрі көңілді мультфильм</option></select></label>' +
    '<label>Видео тілі<select name="language"><option>Қазақша</option><option>Орысша</option><option>Ағылшынша</option></select></label>' +
    '<label>Оқу дереккөзі<select name="source"><option value="all">Кітапханадағы материалдар</option>' +
    (state.books || []).map(book => '<option value="' + esc(book.id) + '">' + esc(book.title) + '</option>').join('') +
    '</select></label><label>Клип ұзақтығы<select name="duration"><option value="4">4 секунд</option><option value="6">6 секунд</option><option value="8" selected>8 секунд</option></select></label></div>' +
    '<p class="small">Тегін видео-модель қысқа клип жасайды. Нәтиже дайын болғанда видео осы жерде ойнатылады.</p>' +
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
    const job = await api('video-create', values);
    activeVideoJob = job.id;
    const result = document.getElementById('aiVideoResult');
    result.innerHTML = '<div class="panel"><h2>Видео жасалып жатыр</h2><p id="aiVideoStatus" role="status">Модель тапсырманы өңдеуде. Бұл біраз уақыт алуы мүмкін…</p></div>';
    await pollRequestedVideo(job.id);
  } catch (error) {
    errorBox.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

const waitForVideo = ms => new Promise(resolve => setTimeout(resolve, ms));

async function pollRequestedVideo(id) {
  const deadline = Date.now() + 10 * 60 * 1000;
  while (activeVideoJob === id && Date.now() < deadline) {
    await waitForVideo(3000);
    const response = await fetch('/api/video-job/' + encodeURIComponent(id), { credentials: 'same-origin' });
    const job = await response.json();
    if (!response.ok) throw Error(job.error || 'Видео күйін тексеру мүмкін болмады.');
    const status = document.getElementById('aiVideoStatus');
    if (!status) return;
    if (job.status === 'completed' && job.download_url) {
      document.getElementById('aiVideoResult').innerHTML = '<div class="panel"><h2>Видео дайын</h2>' +
        '<video class="generated-video" controls playsinline src="' + job.download_url + '"></video>' +
        '<a class="btn" href="' + job.download_url + '" download="smartedu-video.mp4">Видеоны жүктеу ↓</a></div>';
      return;
    }
    if (['failed', 'cancelled', 'expired'].includes(job.status)) throw Error(job.error || 'Видео жасалмады. Сұранысты өзгертіп, қайта байқап көріңіз.');
    status.textContent = job.progress ? 'Видео жасалып жатыр · ' + Math.round(job.progress) + '%' : 'Видео жасалып жатыр…';
  }
  if (activeVideoJob === id) throw Error('Видео жасауға 10 минуттан көп кетті. Бетті жаңартып, тапсырмалар күйін қайта тексеріңіз.');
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
