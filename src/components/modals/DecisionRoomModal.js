import { renderIcons } from '../../services/kabuk/icons.js';
import { fetchTrending, getImageUrl, searchMulti, TMDB_IMAGE_SIZES } from '../../services/icerik/tmdbApi.js';
import {
  AnonymousDecisionRoom,
  buildRoomUrl,
  createRoomCode,
  createAnonymousNickname,
  getRoomCodeFromUrl,
  isRememberedRoomOwner,
  rememberRoomOwner,
  removeRoomCodeFromUrl
} from '../../services/altyapi/anonymousDecisionRoom.js';
import { showToast } from '../ui/Toast.js';

let activeRoomModal = null;
let activeRoom = null;
let unsubscribe = null;
let removeSharedOpenListener = null;
let previousFocusElement = null;

function createLobby() {
  previousFocusElement = document.activeElement;
  closeDecisionRoomModal(false);
  const root = document.createElement('div');
  root.className = 'decision-room-backdrop';
  document.body.appendChild(root);
  activeRoomModal = root;
  root.innerHTML = `
    <section class="decision-room-lobby" role="dialog" aria-modal="true" aria-label="Birlikte Seç">
      <button id="btn-close-decision-room" class="decision-room-close" aria-label="Kapat"><i data-lucide="x"></i></button>
      <div class="decision-room-icon"><i data-lucide="users-round"></i></div>
      <h2>Birlikte Seç</h2>
      <p>Arkadaşlarınla aynı adaylara oy verin, herkesin istediği içeriği birlikte açın.</p>
      <button id="btn-create-decision-room" class="decision-room-create"><i data-lucide="crown"></i> Moderatör Olarak Oda Oluştur</button>
      <small class="decision-room-role-note">Adayları sen yenilersin ve katılan anonim kişileri görürsün.</small>
      <div class="decision-room-join">
        <label for="decision-room-code-input">Katılımcı olarak odaya katıl</label>
        <div><input id="decision-room-code-input" inputmode="numeric" maxlength="6" placeholder="6 haneli kod" autocomplete="one-time-code" /><button id="btn-join-decision-room">Katıl</button></div>
      </div>
    </section>`;
  root.querySelector('#btn-close-decision-room').onclick = () => closeDecisionRoomModal(false);
  root.addEventListener('click', event => { if (event.target === root) closeDecisionRoomModal(false); });
  root.querySelector('#btn-create-decision-room').onclick = () => openDecisionRoomModal({ roomCode: createRoomCode(), isHost: true });
  const join = () => {
    const input = root.querySelector('#decision-room-code-input');
    const roomCode = String(input?.value || '').replace(/\D/g, '').slice(0, 6);
    if (roomCode.length !== 6) {
      input?.focus();
      showToast('6 haneli oda kodunu yaz.', 'warning');
      return;
    }
    openDecisionRoomModal({ roomCode, isHost: false });
  };
  root.querySelector('#btn-join-decision-room').onclick = join;
  root.querySelector('#decision-room-code-input').onkeydown = event => { if (event.key === 'Enter') join(); };
  renderIcons(root);
}

function escapeHtml(value = '') {
  const node = document.createElement('div');
  node.textContent = String(value);
  return node.innerHTML;
}

function voteSummary(card, state) {
  const values = Object.values(state.votes[card.id] || {});
  const yes = values.filter(value => value === 'yes').length;
  const needed = Math.max(1, state.participants.length);
  return { yes, needed, matched: yes >= needed };
}

function ratingSummary(card, state) {
  const values = Object.values(state.ratings?.[card.id] || {}).map(Number).filter(value => value >= 1 && value <= 5);
  const mine = state.ratings?.[card.id]?.[state.selfId] || 0;
  const average = values.length ? values.reduce((total, value) => total + value, 0) / values.length : 0;
  return { average, count: values.length, mine };
}

function roomControlsHTML() {
  return `
    <section id="decision-room-moderator-panel" class="decision-room-moderator-panel" hidden>
      <div><i data-lucide="crown"></i><strong>Moderatör paneli</strong><span>Katılanlar anonim kalır; yalnızca bu odadaki takma adları görünür.</span></div>
      <small id="decision-room-signal-status" class="decision-room-signal-status">Katılım sinyali bekleniyor…</small>
      <div id="decision-room-peers" class="decision-room-peers"></div>
      <section id="decision-room-sync-mode" class="decision-room-sync-mode"><strong>İzleme senkronu</strong><label><input type="radio" name="room-sync-mode" value="smooth" /> Akıcı mod</label><label><input type="radio" name="room-sync-mode" value="strict" /> Herkesle senkron</label><small id="decision-room-sync-help"></small></section>
      <label class="decision-room-silent-toggle"><input id="decision-room-silent-voting" type="checkbox" /> <span><b>Sessiz oylama</b><small>Puanları yalnız moderatör ortak sonuç olarak görür.</small></span></label>
      <section id="decision-room-silent-vote-summary" class="decision-room-silent-vote-summary"></section>
      <section id="decision-room-suggestions" class="decision-room-suggestions"></section>
      <form id="decision-room-content-form" class="decision-room-content-form"><label for="decision-room-content-search">Film veya dizi ekle</label><div><input id="decision-room-content-search" minlength="2" placeholder="İçerik ara" /><button type="submit"><i data-lucide="search"></i> Ara</button></div></form>
      <div id="decision-room-content-results" class="decision-room-content-results"></div>
    </section>
    <section id="decision-room-suggestion-panel" class="decision-room-suggestion-panel" hidden>
      <strong>İçerik öner</strong><small>Önerin moderatörün onayına düşer.</small>
      <form id="decision-room-suggestion-form" class="decision-room-content-form"><div><input id="decision-room-suggestion-search" minlength="2" placeholder="Film veya dizi ara" /><button type="submit"><i data-lucide="send"></i> Öner</button></div></form>
      <div id="decision-room-suggestion-results" class="decision-room-content-results"></div>
    </section>`;
}

function renderRoomState(root, state, statusText = '') {
  const status = root.querySelector('#decision-room-status');
  const peers = root.querySelector('#decision-room-peers');
  const memberCount = root.querySelector('#decision-room-member-count');
  const moderatorPanel = root.querySelector('#decision-room-moderator-panel');
  const signalStatus = root.querySelector('#decision-room-signal-status');
  const suggestionPanel = root.querySelector('#decision-room-suggestion-panel');
  const suggestions = root.querySelector('#decision-room-suggestions');
  const silentVoteSummary = root.querySelector('#decision-room-silent-vote-summary');
  const syncMode = root.querySelector('#decision-room-sync-mode');
  const silentVotingToggle = root.querySelector('#decision-room-silent-voting');
  const deck = root.querySelector('#decision-room-deck');
  const link = root.querySelector('#decision-room-link');
  if (status) status.textContent = statusText || (state.peerCount ? 'Arkadaşların bağlandı, oylar anlık geliyor.' : 'Oda eşleştiriliyor. Arkadaşına bağlantıyı gönder.');
  const observedCount = Math.max(state.participants.length, state.trackerPeerCount || 1);
  if (memberCount) memberCount.textContent = `${observedCount} kişi`;
  if (moderatorPanel) moderatorPanel.hidden = !state.isHost;
  if (suggestionPanel) suggestionPanel.hidden = state.isHost;
  if (signalStatus && state.isHost) {
    signalStatus.textContent = observedCount > state.participants.length
      ? `${observedCount} kişi tracker tarafından görüldü; doğrudan bağlantı hazırlanıyor.`
      : `${observedCount} kişi aktif bağlantıda.`;
  }
  if (peers) {
    peers.innerHTML = state.isHost
      ? state.participants.map(person => `<span class="decision-room-person ${person.role === 'moderator' ? 'is-moderator' : ''}"><i data-lucide="${person.role === 'moderator' ? 'crown' : 'circle-user-round'}"></i>${escapeHtml(person.nickname)}${person.id === state.selfId ? ' (Sen)' : ''}</span>`).join('')
      : '';
  }
  if (link) link.value = buildRoomUrl(state.roomCode);
  if (syncMode && state.isHost) {
    const strict = state.syncMode === 'strict';
    syncMode.querySelector('input[value="smooth"]').checked = !strict;
    syncMode.querySelector('input[value="strict"]').checked = strict;
    const help = syncMode.querySelector('#decision-room-sync-help');
    if (help) help.textContent = strict
      ? 'Yavaş bağlantı buffer’a düşünce herkes kısa süre bekler; süreler birlikte kalır.'
      : 'İlk açılışta en fazla 2 dakika fark için bir kez hizalar. Moderatörün oynat/duraklat ve sarma komutları herkese gider; otomatik durum paketleri buffer’ı bozmaz. Fark 1,5 dakikaya çıkarsa geride veya önde kalan taraf kısa süre bekler, diğeri yaklaşınca devam eder.';
    syncMode.querySelectorAll('input[name="room-sync-mode"]').forEach(input => {
      input.onchange = () => activeRoom?.setSyncMode(input.value);
    });
  }
  if (silentVotingToggle && state.isHost) {
    silentVotingToggle.checked = state.silentVoting === true;
    silentVotingToggle.onchange = () => activeRoom?.setSilentVoting(silentVotingToggle.checked);
  }
  if (suggestions && state.isHost) {
    suggestions.innerHTML = state.suggestions?.length ? `<strong>Katılımcı önerileri</strong>${state.suggestions.map(item => `<div class="decision-room-suggestion"><span><b>${escapeHtml(item.card.title || item.card.name || 'İsimsiz içerik')}</b><small>${escapeHtml(item.nickname)} önerdi</small></span><button data-accept-suggestion="${escapeHtml(item.id)}">Ekle</button><button data-dismiss-suggestion="${escapeHtml(item.id)}" aria-label="Reddet">×</button></div>`).join('')}` : '';
    suggestions.querySelectorAll('[data-accept-suggestion]').forEach(button => {
      button.onclick = () => activeRoom?.acceptSuggestion(button.dataset.acceptSuggestion);
    });
    suggestions.querySelectorAll('[data-dismiss-suggestion]').forEach(button => {
      button.onclick = () => activeRoom?.dismissSuggestion(button.dataset.dismissSuggestion);
    });
  }

  if (silentVoteSummary && state.isHost && state.silentVoting) {
    const ranked = state.cards
      .map(card => ({ card, rating: ratingSummary(card, state) }))
      .filter(item => item.rating.count > 0)
      .sort((a, b) => b.rating.average - a.rating.average || b.rating.count - a.rating.count)
      .slice(0, 3);
    silentVoteSummary.innerHTML = ranked.length
      ? `<strong><i data-lucide="shield-check"></i> Sessiz oylama özeti</strong>${ranked.map(({ card, rating }, index) => `<div><b>${index + 1}</b><span>${escapeHtml(card.title || card.name || 'İsimsiz içerik')}</span><em>★ ${rating.average.toFixed(1)} · ${rating.count} gizli oy</em></div>`).join('')}`
      : `<strong><i data-lucide="shield-check"></i> Sessiz oylama</strong><small>Katılımcıların yıldızları yalnızca burada ortak sonuç olarak görünür.</small>`;
  } else if (silentVoteSummary) {
    silentVoteSummary.innerHTML = '';
  }

  if (deck) {
    if (!state.cards.length) {
      deck.innerHTML = `<div class="decision-room-empty"><i data-lucide="sparkles"></i><strong>Adaylar hazırlanıyor</strong><span>Oda sahibi ortak izleme listesi oluşturuyor.</span></div>`;
    } else {
      const cards = state.isHost && state.silentVoting
        ? [...state.cards].sort((a, b) => ratingSummary(b, state).average - ratingSummary(a, state).average)
        : state.cards;
      deck.innerHTML = cards.map(card => {
        const title = card.title || card.name || 'İsimsiz içerik';
        const meta = card.type === 'tv'
          ? `Dizi · S${Math.max(1, Number(card.season) || 1)} B${Math.max(1, Number(card.episode) || 1)}`
          : 'Film';
        const vote = voteSummary(card, state);
        const myVote = state.votes[card.id]?.[state.selfId];
        const rating = ratingSummary(card, state);
        const stars = [1, 2, 3, 4, 5].map(value => `<button data-room-rating="${value}" data-card-id="${card.id}" class="${rating.mine >= value ? 'active-star' : ''}" aria-label="${value} yıldız"><i data-lucide="star"></i></button>`).join('');
        return `<article class="decision-room-card ${vote.matched ? 'matched' : ''}">
          <img src="${getImageUrl(card.poster_path, TMDB_IMAGE_SIZES.POSTER_SMALL)}" alt="" loading="lazy" />
          <div class="decision-room-card-body">
            <span>${meta} · ★ ${(Number(card.vote_average) || 0).toFixed(1)}</span>
            <strong>${escapeHtml(title)}</strong>
            <small>${vote.matched ? 'Herkes izlemek istiyor!' : `${vote.yes}/${vote.needed} kişi izlemek istiyor`}</small>
            <div class="decision-room-rating"><span>${state.silentVoting ? (state.isHost ? (rating.count ? `Gizli puan ${rating.average.toFixed(1)} · ${rating.count} oy` : 'Gizli oy bekleniyor') : (rating.mine ? 'Puanın kaydedildi' : 'Gizli puan ver')) : (rating.count ? `Ortak puan ${rating.average.toFixed(1)} · ${rating.count} oy` : 'Puan ver')}</span><div>${stars}</div></div>
            <div class="decision-room-votes">
              <button data-room-vote="yes" data-card-id="${card.id}" class="${myVote === 'yes' ? 'active-yes' : ''}"><i data-lucide="heart"></i> İzle</button>
              <button data-room-vote="no" data-card-id="${card.id}" class="${myVote === 'no' ? 'active-no' : ''}"><i data-lucide="skip-forward"></i> Geç</button>
              ${vote.matched ? `<button data-room-open="${card.id}" class="decision-room-open"><i data-lucide="play"></i> Birlikte Aç</button>` : ''}
              ${state.isHost ? `<button data-room-remove="${card.id}" class="decision-room-remove" aria-label="${escapeHtml(title)} içeriğini odadan kaldır"><i data-lucide="trash-2"></i> Kaldır</button>` : ''}
            </div>
          </div>
        </article>`;
      }).join('');
    }

    deck.querySelectorAll('[data-room-vote]').forEach(button => {
      button.onclick = () => activeRoom?.vote(button.dataset.cardId, button.dataset.roomVote);
    });
    deck.querySelectorAll('[data-room-rating]').forEach(button => {
      button.onclick = () => activeRoom?.rate(button.dataset.cardId, button.dataset.roomRating);
    });
    deck.querySelectorAll('[data-room-open]').forEach(button => {
      button.onclick = () => {
        const card = state.cards.find(item => String(item.id) === button.dataset.roomOpen);
        if (card) activeRoom?.openForEveryone(card);
      };
    });
    deck.querySelectorAll('[data-room-remove]').forEach(button => {
      button.onclick = () => {
        if (activeRoom?.removeCard(button.dataset.roomRemove)) showToast('İçerik odadan kaldırıldı.', 'success');
      };
    });
  }
  renderIcons(root);
}

function toRoomCard(item) {
  return {
    id: item.id,
    type: item.type || item.media_type || (item.first_air_date ? 'tv' : 'movie'),
    title: item.title,
    name: item.name,
    poster_path: item.poster_path,
    vote_average: item.vote_average,
    season: item.type === 'tv' || item.media_type === 'tv' ? Math.max(1, Number(item.season) || 1) : null,
    episode: item.type === 'tv' || item.media_type === 'tv' ? Math.max(1, Number(item.episode) || 1) : null
  };
}

function setupModeratorContentSearch(root, room) {
  const form = root.querySelector('#decision-room-content-form');
  const input = root.querySelector('#decision-room-content-search');
  const results = root.querySelector('#decision-room-content-results');
  if (!form || !input || !results || !room.isHost) return;

  let debounceTimer = null;
  let requestId = 0;
  const runSearch = async () => {
    const query = input.value.trim();
    if (query.length < 2) {
      results.innerHTML = '';
      return;
    }
    const currentRequest = ++requestId;
    results.innerHTML = '<span class="decision-room-search-status">Aranıyor…</span>';
    const items = await searchMulti(query).catch(() => []);
    if (currentRequest !== requestId || input.value.trim() !== query) return;
    const matches = items.filter(item => item?.id && (item.type === 'movie' || item.type === 'tv')).slice(0, 5);
    results.innerHTML = matches.length ? matches.map(item => {
      const card = toRoomCard(item);
      const episodeChoice = card.type === 'tv'
        ? `<span class="decision-room-episode-choice" aria-label="Bölüm seçimi"><label>Sezon <input data-add-season type="number" min="1" value="1" inputmode="numeric" /></label><label>Bölüm <input data-add-episode type="number" min="1" value="1" inputmode="numeric" /></label></span>`
        : '';
      return `<div class="decision-room-search-result"><button type="button" data-add-room-card="${card.id}" data-add-room-type="${card.type}" title="Odaya ekle"><img src="${getImageUrl(card.poster_path, TMDB_IMAGE_SIZES.POSTER_SMALL)}" alt="" /><span><strong>${escapeHtml(card.title || card.name || 'İsimsiz içerik')}</strong><small>${card.type === 'tv' ? 'Dizi' : 'Film'} · ★ ${(Number(card.vote_average) || 0).toFixed(1)}</small></span><i data-lucide="plus"></i></button>${episodeChoice}</div>`;
    }).join('') : '<span class="decision-room-search-status">Sonuç bulunamadı.</span>';
    results.querySelectorAll('[data-add-room-card]').forEach(button => {
      button.onclick = () => {
        const item = matches.find(candidate => String(candidate.id) === button.dataset.addRoomCard && (candidate.type || candidate.media_type) === button.dataset.addRoomType);
        if (!item) return;
        const result = button.closest('.decision-room-search-result');
        const season = Number(result?.querySelector('[data-add-season]')?.value) || 1;
        const episode = Number(result?.querySelector('[data-add-episode]')?.value) || 1;
        if (room.addCard(toRoomCard({ ...item, season, episode }))) {
          input.value = '';
          results.innerHTML = '';
          showToast('İçerik odaya eklendi.', 'success');
        } else {
          showToast('Bu içerik zaten listede veya oda dolu.', 'warning');
        }
      };
    });
    renderIcons(results);
  };
  form.onsubmit = event => {
    event.preventDefault();
    window.clearTimeout(debounceTimer);
    runSearch();
  };
  input.oninput = () => {
    window.clearTimeout(debounceTimer);
    if (input.value.trim().length < 2) {
      requestId += 1;
      results.innerHTML = '';
      return;
    }
    debounceTimer = window.setTimeout(runSearch, 220);
  };
}

function setupParticipantSuggestionSearch(root, room) {
  const form = root.querySelector('#decision-room-suggestion-form');
  const input = root.querySelector('#decision-room-suggestion-search');
  const results = root.querySelector('#decision-room-suggestion-results');
  if (!form || !input || !results || room.isHost) return;
  let debounceTimer = null;
  let requestId = 0;
  const runSearch = async () => {
    const query = input.value.trim();
    if (query.length < 2) return;
    const currentRequest = ++requestId;
    results.innerHTML = '<span class="decision-room-search-status">Aranıyor…</span>';
    const items = await searchMulti(query).catch(() => []);
    if (currentRequest !== requestId || input.value.trim() !== query) return;
    const matches = items.filter(item => item?.id && (item.type === 'movie' || item.type === 'tv')).slice(0, 5);
    results.innerHTML = matches.map(item => `<div class="decision-room-search-result"><button type="button" data-suggest-card="${item.id}" data-suggest-type="${item.type || item.media_type}"><img src="${getImageUrl(item.poster_path, TMDB_IMAGE_SIZES.POSTER_SMALL)}" alt="" /><span><strong>${escapeHtml(item.title || item.name || 'İsimsiz içerik')}</strong><small>${(item.type || item.media_type) === 'tv' ? 'Dizi' : 'Film'} · Moderatöre öner</small></span><i data-lucide="send"></i></button></div>`).join('') || '<span class="decision-room-search-status">Sonuç bulunamadı.</span>';
    results.querySelectorAll('[data-suggest-card]').forEach(button => {
      button.onclick = () => {
        const item = matches.find(candidate => String(candidate.id) === button.dataset.suggestCard && String(candidate.type || candidate.media_type) === button.dataset.suggestType);
        if (!item || !room.suggest(toRoomCard(item))) return;
        input.value = '';
        results.innerHTML = '';
        showToast('Önerin moderatöre gönderildi.', 'success');
      };
    });
    renderIcons(results);
  };
  form.onsubmit = event => { event.preventDefault(); window.clearTimeout(debounceTimer); runSearch(); };
  input.oninput = () => {
    window.clearTimeout(debounceTimer);
    if (input.value.trim().length < 2) { requestId += 1; results.innerHTML = ''; return; }
    debounceTimer = window.setTimeout(runSearch, 220);
  };
}

async function loadCandidates(room, root) {
  const status = root.querySelector('#decision-room-status');
  if (status) status.textContent = 'Ortak adaylar hazırlanıyor…';
  try {
    const list = await fetchTrending('all', 'week');
    const candidates = (list || [])
      .filter(item => item?.id && (item.media_type === 'movie' || item.media_type === 'tv' || item.type === 'movie' || item.type === 'tv'))
      .slice(0, 8)
      .map(toRoomCard);
    if (!candidates.length) throw new Error('Aday bulunamadı.');
    room.setCards(candidates);
  } catch (_) {
    if (status) status.textContent = 'Adaylar şu an yüklenemedi. Biraz sonra yeniden dene.';
  }
}

export async function openDecisionRoomModal({ roomCode = getRoomCodeFromUrl(), isHost = false } = {}) {
  previousFocusElement = document.activeElement;
  if (!roomCode) {
    createLobby();
    return;
  }
  closeDecisionRoomModal(false);
  const joinedRoomCode = roomCode;
  if (isHost) rememberRoomOwner(joinedRoomCode);
  // Aynı cihazdaki moderatör sayfayı yenilese bile oda sahibi olarak kalır.
  // Davet bağlantısıyla gelen başka bir cihaz bu işareti taşımaz.
  const roomOwner = Boolean(isHost || isRememberedRoomOwner(joinedRoomCode));
  const nickname = createAnonymousNickname();

  const root = document.createElement('div');
  root.id = 'decision-room-modal-root';
  root.className = 'decision-room-backdrop';
  document.body.appendChild(root);
  activeRoomModal = root;

  if (roomOwner) {
    try { history.replaceState(history.state, '', buildRoomUrl(joinedRoomCode)); } catch (_) {}
  }

  root.innerHTML = `
    <section class="decision-room-dialog" role="dialog" aria-modal="true" aria-label="Ortak Karar Odası">
      <button id="btn-close-decision-room" class="decision-room-close" aria-label="Kapat"><i data-lucide="x"></i></button>
      <header class="decision-room-header">
        <div class="decision-room-icon"><i data-lucide="users-round"></i></div>
        <div><h2>Birlikte Seç</h2><p>Herkesin istediği içeriği birlikte bulun.</p></div>
      </header>
      <div class="decision-room-code-panel">
        <span>ODA KODU</span>
        <strong id="decision-room-code">${escapeHtml(joinedRoomCode)}</strong>
        <button id="btn-copy-decision-room"><i data-lucide="copy"></i> Kodu Kopyala</button>
        <small>Arkadaşın “Birlikte Seç” ekranında bu kodu yazsın.</small>
      </div>
      <div class="decision-room-live"><span class="decision-room-live-dot"></span><span id="decision-room-status">Oda hazırlanıyor…</span><strong id="decision-room-member-count" class="decision-room-member-count">1 kişi</strong></div>
      ${roomControlsHTML()}
      <div id="decision-room-deck" class="decision-room-deck"></div>
      <footer class="decision-room-footer"><span>Oda kapanınca oylar silinir.</span><button id="btn-refresh-decision-cards"><i data-lucide="refresh-cw"></i> Yeni adaylar</button></footer>
    </section>`;

  // Bağlantı kurulurken tracker yavaş kalırsa bile kullanıcı pencereyi hemen
  // kapatabilsin. Dinleyiciyi await sonrasına bırakmak mobilde kapatma tuşunu
  // geçici olarak tepkisiz bırakıyordu.
  const closeRoom = () => closeDecisionRoomModal(true);
  root.querySelector('#btn-close-decision-room').addEventListener('click', closeRoom);
  root.addEventListener('click', event => {
    if (event.target === root) closeRoom();
  });
  const closeForSharedPlayback = () => hideDecisionRoomModalForPlayback();
  window.addEventListener('cinepulse:decision-room-open', closeForSharedPlayback, { once: true });
  removeSharedOpenListener = () => window.removeEventListener('cinepulse:decision-room-open', closeForSharedPlayback);

  const room = new AnonymousDecisionRoom({ roomCode: joinedRoomCode, nickname, isHost: roomOwner });
  activeRoom = room;
  unsubscribe = room.subscribe(state => renderRoomState(root, state));
  await room.connect();
  // Kullanıcı bağlantı kurulurken kapattıysa artık DOM'a ya da kapatılmış
  // odaya işlem yapma.
  if (activeRoom !== room || activeRoomModal !== root) return;
  setupModeratorContentSearch(root, room);
  setupParticipantSuggestionSearch(root, room);

  root.querySelector('#btn-copy-decision-room').onclick = async () => {
    try {
      await navigator.clipboard.writeText(joinedRoomCode);
      showToast('Oda kodu kopyalandı.', 'success');
    } catch (_) {
      const code = root.querySelector('#decision-room-code');
      const range = document.createRange();
      range.selectNodeContents(code);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
      document.execCommand('copy');
      window.getSelection()?.removeAllRanges();
      showToast('Oda kodu kopyalandı.', 'success');
    }
  };
  root.querySelector('#btn-refresh-decision-cards').onclick = () => loadCandidates(activeRoom, root);
  renderIcons(root);
}

export function closeDecisionRoomModal(removeLink = true) {
  removeSharedOpenListener?.();
  removeSharedOpenListener = null;
  unsubscribe?.();
  unsubscribe = null;
  activeRoom?.destroy();
  activeRoom = null;
  activeRoomModal?.remove();
  activeRoomModal = null;
  try { previousFocusElement?.focus(); } catch (_) {}
  if (removeLink) removeRoomCodeFromUrl();
}

// Oynatıcı açıldığında pencereyi gizliyoruz, odayı ise kapatmıyoruz. Bu
// fonksiyon aynı canlı odayı yeniden gösterir; yeniden tracker'a bağlanıp
// ikinci bir WebRTC oturumu başlatmaz.
export function returnToDecisionRoomModal() {
  if (activeRoomModal) return;
  if (!activeRoom) {
    createLobby();
    return;
  }

  const room = activeRoom;
  const root = document.createElement('div');
  root.id = 'decision-room-modal-root';
  root.className = 'decision-room-backdrop';
  document.body.appendChild(root);
  activeRoomModal = root;
  root.innerHTML = `
    <section class="decision-room-dialog" role="dialog" aria-modal="true" aria-label="Ortak Karar Odası">
      <button id="btn-close-decision-room" class="decision-room-close" aria-label="Kapat"><i data-lucide="x"></i></button>
      <header class="decision-room-header"><div class="decision-room-icon"><i data-lucide="users-round"></i></div><div><h2>Birlikte Seç</h2><p>Odan hâlâ açık. Adayları ve katılımcıları buradan gör.</p></div></header>
      <div class="decision-room-code-panel"><span>ODA KODU</span><strong id="decision-room-code">${escapeHtml(room.roomCode)}</strong><button id="btn-copy-decision-room"><i data-lucide="copy"></i> Kodu Kopyala</button><small>Arkadaşın “Birlikte Seç” ekranında bu kodu yazsın.</small></div>
      <div class="decision-room-live"><span class="decision-room-live-dot"></span><span id="decision-room-status">Odaya dönüldü.</span><strong id="decision-room-member-count" class="decision-room-member-count">1 kişi</strong></div>
      ${roomControlsHTML()}
      <div id="decision-room-deck" class="decision-room-deck"></div>
      <footer class="decision-room-footer"><span>Oda kapanınca oylar silinir.</span><button id="btn-refresh-decision-cards"><i data-lucide="refresh-cw"></i> Yeni adaylar</button></footer>
    </section>`;

  const closeRoom = () => closeDecisionRoomModal(true);
  root.querySelector('#btn-close-decision-room').onclick = closeRoom;
  root.addEventListener('click', event => { if (event.target === root) closeRoom(); });
  const closeForSharedPlayback = () => hideDecisionRoomModalForPlayback();
  window.addEventListener('cinepulse:decision-room-open', closeForSharedPlayback, { once: true });
  removeSharedOpenListener = () => window.removeEventListener('cinepulse:decision-room-open', closeForSharedPlayback);
  unsubscribe = room.subscribe(state => renderRoomState(root, state));
  setupModeratorContentSearch(root, room);
  setupParticipantSuggestionSearch(root, room);
  root.querySelector('#btn-copy-decision-room').onclick = async () => {
    try {
      await navigator.clipboard.writeText(room.roomCode);
      showToast('Oda kodu kopyalandı.', 'success');
    } catch (_) {
      showToast(`Oda kodu: ${room.roomCode}`, 'info');
    }
  };
  root.querySelector('#btn-refresh-decision-cards').onclick = () => loadCandidates(room, root);
  renderIcons(root);
}

function hideDecisionRoomModalForPlayback() {
  removeSharedOpenListener?.();
  removeSharedOpenListener = null;
  unsubscribe?.();
  unsubscribe = null;
  // WebRTC veri kanalı oynatıcı açıkken yaşamaya devam eder. Böylece
  // moderatörün süre, oynat/durdur ve sarma komutları diğer cihaza gider.
  activeRoomModal?.remove();
  activeRoomModal = null;
}
