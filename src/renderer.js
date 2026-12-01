'use strict';
const $ = (id) => document.getElementById(id);
let sounds = [];
let settings = { overlap: true, fadeIn: false, fadeOut: false, background: true };
const FADE = 600; // ms
const players = new Map(); // id -> HTMLAudioElement currently playing

// ---------- rendering ----------
function render() {
  $('empty').hidden = sounds.length > 0;
  $('grid').hidden = sounds.length === 0;
  $('grid').replaceChildren(...sounds.map(tile));
}

function tile(s) {
  const li = $('tileTpl').content.firstElementChild.cloneNode(true);
  li.dataset.id = s.id;
  li.classList.toggle('missing', !s.url);
  li.classList.toggle('playing', players.has(s.id));
  li.querySelector('.tile-name').textContent = s.name;
  const key = li.querySelector('.tile-key');
  key.textContent = pretty(s.hotkey);
  key.classList.toggle('bad', Boolean(s.hotkey) && !s.hotkeyOk);
  if (s.hotkey && !s.hotkeyOk) key.title = 'Works only while SoundBoard is in front (the system refused it as a global shortcut)';
  const play = li.querySelector('.tile-play');
  play.title = s.url ? 'Click to play · click again to stop' : 'The sound file is missing. Use "Replace MP3".';
  play.addEventListener('click', () => toggle(s.id));
  li.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); act(b.dataset.act, s, li); }));

  // drag to reorder
  li.draggable = true;
  li.addEventListener('dragstart', (e) => { li.classList.add('dragging'); e.dataTransfer.setData('text/plain', s.id); });
  li.addEventListener('dragend', () => li.classList.remove('dragging'));
  li.addEventListener('dragover', (e) => { e.preventDefault(); li.classList.add('drop-before'); });
  li.addEventListener('dragleave', () => li.classList.remove('drop-before'));
  li.addEventListener('drop', async (e) => {
    e.preventDefault(); li.classList.remove('drop-before');
    const id = e.dataTransfer.getData('text/plain');
    if (id && id !== s.id) { sounds = await sb.move(id, sounds.findIndex((x) => x.id === s.id)); render(); }
  });
  return li;
}

const pretty = (a) => (a || '').replace(/CommandOrControl|Control/g, 'Ctrl').replace(/\+/g, ' + ');

// ---------- playback ----------
// smooth volume ramp; resolves when done (or immediately if replaced by a newer ramp)
function ramp(a, to, ms) {
  return new Promise((done) => {
    const from = a.volume, t0 = performance.now(), token = (a._ramp = {});
    (function step(now) {
      if (a._ramp !== token) return done();
      const k = Math.min(1, (now - t0) / ms);
      a.volume = Math.max(0, Math.min(1, from + (to - from) * k));
      k < 1 ? requestAnimationFrame(step) : done();
    })(t0);
  });
}

function toggle(id) {
  if (players.has(id)) return stop(id);
  const s = sounds.find((x) => x.id === id);
  if (!s || !s.url) return toast(`"${s ? s.name : 'Sound'}" has no file. Use Replace MP3.`, true);
  if (!settings.overlap) stopAll(); // one sound at a time
  const a = new Audio(s.url);
  players.set(id, a);
  const el = () => document.querySelector(`.tile[data-id="${id}"]`);
  el()?.classList.add('playing');
  const bar = () => el()?.querySelector('.tile-progress i');
  a.addEventListener('timeupdate', () => {
    const b = bar(); if (b && a.duration) b.style.width = (a.currentTime / a.duration) * 100 + '%';
    // fade out as the sound reaches its end
    if (settings.fadeOut && a.duration && !a._ending && a.duration - a.currentTime <= FADE / 1000 && a.duration > (FADE / 1000) * 2) {
      a._ending = true; ramp(a, 0, (a.duration - a.currentTime) * 1000);
    }
  });
  a.addEventListener('ended', () => finish(id, a));
  a.addEventListener('error', () => { finish(id, a); toast(`Could not play "${s.name}".`, true); });
  if (settings.fadeIn) a.volume = 0;
  a.play().then(() => { if (settings.fadeIn) ramp(a, 1, FADE); }).catch(() => finish(id, a));
}

// stop by the user: fade out first if that is switched on
function stop(id) {
  const a = players.get(id);
  if (!a) return finish(id, null);
  players.delete(id); // so a new click can start it again right away
  clearTile(id);
  if (settings.fadeOut && !a.paused) ramp(a, 0, FADE).then(() => { a.pause(); a.src = ''; });
  else { a.pause(); a.src = ''; }
}
function finish(id, a) {
  if (a && players.get(id) !== a) return; // an older copy of this sound
  if (a) { a.pause(); a.src = ''; }
  players.delete(id);
  clearTile(id);
}
function clearTile(id) {
  const t = document.querySelector(`.tile[data-id="${id}"]`);
  if (t) { t.classList.remove('playing'); const b = t.querySelector('.tile-progress i'); if (b) b.style.width = '0'; }
}
const stopAll = () => [...players.keys()].forEach(stop);

// ---------- tile actions ----------
async function act(what, s, li) {
  if (what === 'hotkey') return askHotkey(s);
  if (what === 'replace') { stop(s.id); sounds = await sb.replace(s.id); return render(); }
  if (what === 'remove') {
    if (!confirm(`Remove "${s.name}"?`)) return;
    stop(s.id); sounds = await sb.remove(s.id); return render();
  }
  if (what === 'rename') {
    const name = li.querySelector('.tile-name');
    const input = document.createElement('input');
    input.className = 'rename-input'; input.value = s.name; input.maxLength = 60;
    name.replaceWith(input); input.focus(); input.select();
    let done = false;
    const finish = async (save) => {
      if (done) return; done = true;
      if (save && input.value.trim()) sounds = await sb.rename(s.id, input.value);
      render();
    };
    input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); });
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('click', (e) => e.stopPropagation());
  }
}

// ---------- hotkey capture ----------
let keyTarget = null, keyAccel = '';
const KEYMAP = { ' ': 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Escape: 'Esc', '+': 'Plus' };
function toAccel(e) {
  if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return '';
  let key = e.code.startsWith('Key') ? e.code.slice(3)
    : e.code.startsWith('Digit') ? e.code.slice(5)
    : e.code.startsWith('Numpad') ? 'num' + e.code.slice(6).toLowerCase().replace('add', 'add').replace('subtract', 'sub').replace('multiply', 'mult').replace('divide', 'div').replace('decimal', 'dec')
    : KEYMAP[e.key] || (e.key.length === 1 ? e.key.toUpperCase() : e.key);
  const mods = [];
  if (e.ctrlKey) mods.push('Ctrl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (e.metaKey) mods.push('Super');
  const fn = /^F\d{1,2}$/.test(key) || key.startsWith('num') || ['Insert', 'Home', 'End', 'PageUp', 'PageDown', 'Pause'].includes(key);
  return [...mods, key].join('+');
}

async function askHotkey(s) {
  keyTarget = s; keyAccel = '';
  $('keyFor').textContent = s.name;
  $('keyPreview').textContent = s.hotkey ? pretty(s.hotkey) : 'Waiting for keys…';
  $('keyPreview').classList.toggle('set', false);
  $('keySave').disabled = true;
  await sb.pauseHotkeys();
  $('keyDlg').showModal();
}
$('keyDlg').addEventListener('keydown', (e) => {
  if (e.target.closest('button') && (e.key === 'Enter' || e.key === ' ') && !e.ctrlKey && !e.altKey) return;
  if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey) return; // let Esc close
  e.preventDefault();
  const a = toAccel(e);
  if (a === '') return;
  keyAccel = a;
  const single = !a.includes('+') && !/^F\d{1,2}$/.test(a);
  $('keyHint').classList.toggle('warn', single && settings.background);
  $('keyHint').textContent = single && settings.background
    ? `"${a}" alone will play this sound every time you type ${a} in any program while background hotkeys are on.`
    : 'Any key works, alone or with Ctrl, Alt or Shift.';
  $('keyPreview').textContent = pretty(a);
  $('keyPreview').classList.add('set');
  $('keySave').disabled = false;
});
async function closeKey(accel) {
  const dlg = $('keyDlg');
  if (dlg.open) dlg.close();
  if (accel !== undefined && keyTarget) {
    const r = await sb.setHotkey(keyTarget.id, accel);
    sounds = r.board;
    if (!r.ok) toast(r.error, true); else if (r.warn) toast(r.warn);
  } else sounds = await sb.resumeHotkeys();
  keyTarget = null;
  render();
}
$('keySave').onclick = () => closeKey(keyAccel);
$('keyClear').onclick = () => closeKey('');
$('keyCancel').onclick = () => closeKey();
$('keyDlg').addEventListener('cancel', (e) => { e.preventDefault(); closeKey(); });

// ---------- misc ----------
let toastTimer;
function toast(msg, error) {
  const t = $('toast'); t.textContent = msg; t.classList.toggle('error', !!error); t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 4000);
}
const add = async () => { sounds = await sb.add(); render(); };
$('add').onclick = add;
$('addEmpty').onclick = add;
$('stopAll').onclick = stopAll;
document.addEventListener('keydown', (e) => {
  if ($('keyDlg').open || e.target.closest('input')) return;
  if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey) return stopAll();
  // in-app fallback: hotkeys also fire while SoundBoard has focus (covers ones the OS refused globally)
  const a = toAccel(e);
  if (!a) return;
  const s = sounds.find((x) => x.hotkey === a && (!settings.background || !x.hotkeyOk));
  if (s) { e.preventDefault(); toggle(s.id); }
});
sb.onPlay((id) => toggle(id));

sb.get().then((b) => { sounds = b; render(); });
const KEYS = ['overlap', 'fadeIn', 'fadeOut', 'background'];
const MSG = {
  overlap: (v) => (v ? 'Sounds can play on top of each other.' : 'Starting a sound now stops the others.'),
  fadeIn: (v) => (v ? 'Sounds fade in.' : 'Sounds start at full volume.'),
  fadeOut: (v) => (v ? 'Sounds fade out.' : 'Sounds stop instantly.'),
  background: (v) => (v ? 'Hotkeys work even when SoundBoard is in the background.' : 'Hotkeys only work while SoundBoard is in front.'),
};
sb.getSettings().then((s) => { settings = s; KEYS.forEach((k) => { $(k).checked = s[k]; }); });
KEYS.forEach((k) => $(k).addEventListener('change', async (e) => {
  settings = await sb.setSettings({ [k]: e.target.checked });
  if (k === 'background') { sounds = await sb.get(); render(); }
  toast(MSG[k](settings[k]));
}));
$('openSettings').onclick = () => $('setDlg').showModal();
$('setClose').onclick = () => $('setDlg').close();
