// Player profile: click a player in the CS table to see stats, form and game history.
// Self-contained: reads Firestore itself and uses the app's own CSS classes. Connected with one <script> line in index.html.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getFirestore, collection, getDocs, query, orderBy } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

const db = getFirestore(initializeApp({
  apiKey: "AIzaSyAnl2eDvVhtOW7OpqPY_6OB9tx83qEl2f0",
  authDomain: "cs-elo-tracker.firebaseapp.com",
  projectId: "cs-elo-tracker",
  storageBucket: "cs-elo-tracker.firebasestorage.app",
  messagingSenderId: "622599284782",
  appId: "1:622599284782:web:2e73bf9f27304693ba97bf"
}, 'profile'));

// ── pure logic ──
const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const f2 = x => (x == null || isNaN(x)) ? '—' : Number(x).toFixed(2);
const mean = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;

// Does a match entry belong to this player? By id when the entry has one, otherwise by nickname.
function sameP(entry, p) {
  if (entry.playerId) return entry.playerId === p.id;
  return String(entry.nickname || '').toLowerCase() === String(p.nickname || '').toLowerCase();
}

// matches: newest first. Returns one item per finished match the player took part in.
function buildHistory(player, matches) {
  const out = [];
  matches.forEach(m => {
    if (!m.finished) return;
    const eA = (m.teamA || []).find(x => sameP(x, player)), eB = (m.teamB || []).find(x => sameP(x, player));
    const entry = eA || eB;
    if (!entry) return;
    const side = eA ? 'A' : 'B';
    const maps = [];
    (m.maps || []).forEach(mp => {
      const e = [...(mp.playersA || []), ...(mp.playersB || [])].find(x => sameP(x, player));
      if (!e) return;
      maps.push({
        map: mp.map, own: side === 'A' ? mp.scoreA : mp.scoreB, opp: side === 'A' ? mp.scoreB : mp.scoreA,
        win: mp.winner === side, tie: !mp.winner,
        kills: Number(e.kills) || 0, deaths: Number(e.deaths) || 0, adr: parseFloat(e.adr) || 0,
        kast: e.kast == null ? null : parseFloat(e.kast), rating: parseFloat(e.rating)
      });
    });
    if (!maps.length) return;
    out.push({ id: m.id, date: m.dateMs, eloChange: entry.eloChange, won: maps.filter(x => x.win).length, lost: maps.filter(x => !x.win && !x.tie).length, maps });
  });
  return out;
}

function summarize(hist) {
  // Last 30 maps only (hist is newest first; maps inside a match are in play order, so reverse them)
  const maps = hist.flatMap(h => h.maps.slice().reverse()).slice(0, 30);
  const K = maps.reduce((s, x) => s + x.kills, 0), D = maps.reduce((s, x) => s + x.deaths, 0);
  const rounds = maps.reduce((s, x) => s + (Number(x.own) || 0) + (Number(x.opp) || 0), 0);
  const adrW = maps.reduce((s, x) => s + x.adr * ((Number(x.own) || 0) + (Number(x.opp) || 0)), 0);
  return {
    n: maps.length, K, D, kd: maps.length ? (D ? K / D : K) : null,
    adr: rounds ? adrW / rounds : null,
    kast: mean(maps.filter(x => x.kast != null && !isNaN(x.kast)).map(x => x.kast)),
    rating: mean(maps.filter(x => !isNaN(x.rating)).map(x => x.rating))
  };
}

function profileHTML(p, hist) {
  const games = p.games || 0, wr = games > 0 ? Math.round(((p.wins || 0) / games) * 100) : 0;
  const s = summarize(hist);
  const card = (l, v) => '<div class="pf-card"><div class="pf-card-l">' + l + '</div><div class="pf-card-v">' + v + '</div></div>';
  const last10 = (Array.isArray(p.ratingHistory) ? p.ratingHistory : []).slice(-10).reverse();
  const chips = last10.length
    ? last10.map(e => '<span class="pf-chip' + (e.rating >= 1.1 ? ' hi' : e.rating < 0.9 ? ' lo' : '') + '">' + f2(e.rating) + '</span>').join('')
    : '<span style="color:var(--muted);font-size:13px">Історії ще немає</span>';

  let h = '<div class="pf-head"><div class="pf-avatar">' + esc(String(p.nickname).slice(0, 2).toUpperCase()) + '</div>' +
    '<div class="pf-name">' + esc(p.nickname) + '</div></div>' +
    '<div class="pf-cards">' +
      card('Elo', p.elo) + card('Форма', f2(p.form)) + card('Карти', games) +
      card('Перемоги / Поразки', (p.wins || 0) + ' / ' + (p.losses || 0)) + card('Вінрейт', wr + '%') +
    '</div>' +
    '<div class="pf-sec">Форма: останні карти (від нових до старих)</div><div class="pf-chips">' + chips + '</div>' +
    '<div class="pf-sec">Статистика за ' + (s.n >= 30 ? 'останні 30 карт' : 'всі карти в базі (' + s.n + ')') + '</div>' +
    '<div class="pf-cards">' +
      card('K / D', s.n ? s.K + ' / ' + s.D : '—') + card('K/D', f2(s.kd)) +
      card('ADR', s.adr == null ? '—' : s.adr.toFixed(1)) + card('KAST', s.kast == null ? '—' : Math.round(s.kast) + '%') +
      card('Сер. рейтинг', f2(s.rating)) +
    '</div>' +
    '<div class="pf-sec">Історія ігор</div>';

  if (!hist.length) return h + '<div style="color:var(--muted);font-size:14px;padding:8px 0">У базі ще немає завершених матчів цього гравця.</div>';

  h += '<div style="overflow-x:auto"><table class="stats-table"><thead><tr><th>Карта</th><th>Рахунок</th><th>K</th><th>D</th><th>ADR</th><th>Рейтинг</th></tr></thead><tbody>';
  hist.forEach(m => {
    const res = m.won > m.lost ? ['Перемога', 'pf-win'] : m.won < m.lost ? ['Поразка', 'pf-loss'] : ['Нічия', ''];
    const elo = m.eloChange == null ? '' : ' · Elo <span class="' + (m.eloChange >= 0 ? 'pf-win' : 'pf-loss') + '">' + (m.eloChange >= 0 ? '+' : '') + m.eloChange + '</span>';
    const d = m.date ? new Date(m.date).toLocaleDateString('uk-UA', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
    h += '<tr class="pf-match"><td colspan="6">' + d + ' · <span class="' + res[1] + '">' + res[0] + ' ' + m.won + ':' + m.lost + '</span>' + elo + '</td></tr>';
    m.maps.forEach(x => {
      h += '<tr><td class="stats-nick">' + esc(x.map || '') + '</td>' +
        '<td class="' + (x.win ? 'pf-win' : x.tie ? '' : 'pf-loss') + '">' + x.own + ':' + x.opp + '</td>' +
        '<td>' + x.kills + '</td><td>' + x.deaths + '</td><td>' + x.adr.toFixed(1) + '</td>' +
        '<td style="font-weight:700;color:' + (x.rating >= 1.1 ? 'var(--teal)' : x.rating < 0.9 ? 'var(--coral)' : 'inherit') + '">' + f2(x.rating) + '</td></tr>';
    });
  });
  return h + '</tbody></table></div>';
}
// ── end pure logic ──

// ── UI ──
const style = document.createElement('style');
style.textContent = `
  #csTbody tr:not(.state-row), #csInactiveTbody tr { cursor: pointer; }
  .pf-head { display: flex; align-items: center; gap: 14px; }
  .pf-avatar { width: 56px; height: 56px; border-radius: 50%; background: var(--accent-light); color: var(--accent); font-weight: 700; font-size: 20px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .pf-name { font-family: 'Fraunces', serif; font-size: 26px; font-weight: 700; word-break: break-word; }
  .pf-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 10px; margin: 14px 0 4px; }
  .pf-card { background: var(--bg); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 10px 12px; }
  .pf-card-l { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: .5px; color: var(--muted); }
  .pf-card-v { font-family: 'Fraunces', serif; font-size: 20px; font-weight: 700; margin-top: 2px; }
  .pf-sec { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .6px; color: var(--muted); margin: 20px 0 8px; }
  .pf-chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .pf-chip { font-size: 12px; font-weight: 700; padding: 3px 9px; border-radius: 99px; background: var(--bg); border: 1px solid var(--border); }
  .pf-chip.hi { color: var(--teal); border-color: var(--teal); background: var(--teal-light); }
  .pf-chip.lo { color: var(--coral); border-color: var(--coral); background: #fdeee9; }
  .pf-match td { background: var(--bg); font-weight: 600; font-size: 12px; }
  .pf-win { color: var(--teal); font-weight: 700; } .pf-loss { color: var(--coral); font-weight: 700; }
`;
document.head.appendChild(style);

const overlay = document.createElement('div');
overlay.className = 'modal-overlay';
overlay.innerHTML = '<div class="modal"><div class="modal-header"><span class="modal-title">Профіль гравця</span>' +
  '<button class="modal-close" id="profileClose">&#x00D7;</button></div><div class="modal-body" id="profileBody"></div></div>';
document.body.appendChild(overlay);
const body = overlay.querySelector('#profileBody');
const close = () => { overlay.classList.remove('open'); document.body.style.overflow = ''; };
overlay.querySelector('#profileClose').addEventListener('click', close);
overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && overlay.classList.contains('open')) close(); });

let cache = null, cacheAt = 0;
async function loadData() {
  if (cache && Date.now() - cacheAt < 60000) return cache;
  const ps = await getDocs(collection(db, 'players'));
  const ms = await getDocs(query(collection(db, 'matches'), orderBy('createdAt', 'desc')));
  cache = {
    players: ps.docs.map(d => ({ id: d.id, ...d.data() })),
    matches: ms.docs.map(d => { const x = d.data(); return { id: d.id, ...x, dateMs: x.createdAt && x.createdAt.toMillis ? x.createdAt.toMillis() : 0 }; })
  };
  cacheAt = Date.now();
  return cache;
}

async function openProfile(nick) {
  body.innerHTML = '<div style="text-align:center;padding:40px"><div class="spinner" style="display:inline-block"></div></div>';
  overlay.classList.add('open'); document.body.style.overflow = 'hidden';
  try {
    const { players, matches } = await loadData();
    const p = players.find(x => String(x.nickname).toLowerCase() === nick.toLowerCase());
    body.innerHTML = p ? profileHTML(p, buildHistory(p, matches)) : '<div style="color:var(--muted)">Гравця не знайдено.</div>';
  } catch (e) {
    console.error('Profile load failed', e);
    body.innerHTML = '<div style="color:var(--coral)">Не вдалося завантажити профіль. Оновіть сторінку.</div>';
  }
}

// A click on a player row opens the profile (the edit button keeps its own action)
document.addEventListener('click', e => {
  const row = e.target.closest('#csTbody tr, #csInactiveTbody tr');
  if (!row || row.classList.contains('state-row') || e.target.closest('button')) return;
  const nameEl = row.querySelector('.player-name');
  if (nameEl) openProfile(nameEl.textContent.trim());
});
