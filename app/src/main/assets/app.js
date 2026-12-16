'use strict';
// YouView: browses with the YouTube Data API and plays with YouTube's official embedded player.
const API = 'https://www.googleapis.com/youtube/v3/';
const CATS = [['', 'All'], ['10', 'Music'], ['20', 'Gaming'], ['25', 'News'], ['17', 'Sports'], ['28', 'Tech']];
const REGIONS = [['BD', 'Bangladesh'], ['IN', 'India'], ['PK', 'Pakistan'], ['US', 'United States'], ['GB', 'United Kingdom']];
const MIN_SECONDS = 181; // Shorts run up to 3 minutes, so anything that short is left out.

// ---------- saved state ----------
const KEY = 'youview';
const state = Object.assign({ seen: false, key: '', region: 'BD', theme: 'dark', likes: {}, subs: {}, later: {}, saved: {}, history: [], comments: {} },
  (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })());
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {} };

// ---------- videos added from the phone live in IndexedDB ----------
let uploads = [];
const dbp = new Promise((ok, no) => {
  const r = indexedDB.open('youview', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('videos', { keyPath: 'id' });
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
const tx = async (mode, fn) => {
  const db = await dbp;
  return new Promise((ok, no) => {
    const t = db.transaction('videos', mode), r = fn(t.objectStore('videos'));
    t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error);
  });
};
const loadUploads = async () => {
  uploads.forEach(v => URL.revokeObjectURL(v.src));
  try {
    uploads = (await tx('readonly', s => s.getAll())).sort((a, b) => b.date - a.date)
      .map(v => ({ id: v.id, title: v.title, channel: 'On this phone', thumb: 'logo.svg', local: true, src: URL.createObjectURL(v.blob) }));
  } catch { uploads = []; }
};

// ---------- YouTube data ----------
const cache = new Map();
async function api(path, params) {
  if (!state.key) throw new Error('nokey');
  const url = API + path + '?' + new URLSearchParams({ ...params, key: state.key });
  if (cache.has(url)) return cache.get(url);
  const res = await fetch(url).catch(() => { throw new Error('No connection. Check your internet and try again.'); });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const reason = json.error?.errors?.[0]?.reason || '';
    throw new Error(reason === 'quotaExceeded' ? 'Today’s free YouTube limit is used up. It resets at midnight Pacific time.'
      : reason === 'commentsDisabled' ? 'Comments are turned off.'
      : json.error?.message?.replace(/<[^>]+>/g, '') || 'YouTube could not be reached.');
  }
  cache.set(url, json);
  return json;
}
const seconds = d => { const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(d || '') || []; return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0); };
const clock = s => [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].filter((n, i) => i || n).map((n, i) => i ? String(n).padStart(2, '0') : n).join(':');
const count = n => Intl.NumberFormat('en', { notation: 'compact' }).format(+n || 0);
const shape = v => ({
  id: v.id, title: v.snippet.title, channel: v.snippet.channelTitle, channelId: v.snippet.channelId, desc: v.snippet.description,
  thumb: (v.snippet.thumbnails.maxres || v.snippet.thumbnails.medium || v.snippet.thumbnails.default).url,
  small: (v.snippet.thumbnails.medium || v.snippet.thumbnails.default).url,
  length: seconds(v.contentDetails?.duration), views: v.statistics?.viewCount, likes: v.statistics?.likeCount,
  live: v.snippet.liveBroadcastContent === 'live', embeddable: v.status?.embeddable !== false,
});
const PARTS = 'snippet,contentDetails,statistics,status';
const longOnly = list => list.filter(v => v.embeddable && (v.live || v.length >= MIN_SECONDS));
const details = async ids => ids.length ? (await api('videos', { part: PARTS, id: ids.join(',') })).items.map(shape) : [];

// Each feed returns one page: { videos, next }.
const feeds = {
  popular: async (cat, pageToken = '') => {
    const j = await api('videos', { part: PARTS, chart: 'mostPopular', regionCode: state.region, maxResults: 24, pageToken, ...(cat && { videoCategoryId: cat }) });
    return { videos: longOnly(j.items.map(shape)), next: j.nextPageToken };
  },
  search: async (q, pageToken = '') => {
    const j = await api('search', { part: 'id', q, type: 'video', videoEmbeddable: 'true', regionCode: state.region, maxResults: 25, pageToken });
    return { videos: longOnly(await details(j.items.map(i => i.id.videoId))), next: j.nextPageToken };
  },
  channel: async (id, pageToken = '') => {
    // A channel's uploads playlist has the same id with "UU" in front; this costs far less quota than search.
    const j = await api('playlistItems', { part: 'contentDetails', playlistId: 'UU' + id.slice(2), maxResults: 25, pageToken });
    return { videos: longOnly(await details(j.items.map(i => i.contentDetails.videoId))), next: j.nextPageToken };
  },
};

// ---------- helpers ----------
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const toast = msg => { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t.timer); t.timer = setTimeout(() => t.classList.remove('show'), 2200); };
const icon = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const I = {
  home: 'M3 11l9-8 9 8v10h-6v-6H9v6H3z', explore: 'M12 3a9 9 0 100 18 9 9 0 000-18zM16 8l-2 6-6 2 2-6z',
  add: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 8v8M8 12h8', subs: 'M4 8h16v12H4zM7 4h10M10 11l5 3-5 3z',
  you: 'M12 4a4 4 0 100 8 4 4 0 000-8zM4 21c1-5 15-5 16 0', search: 'M10 4a6 6 0 100 12 6 6 0 000-12zM15 15l5 5',
  up: 'M7 11v10H3V11zM7 11l5-8c3 0 2 4 2 6h6l-2 12H7', down: 'M7 13V3H3v10zM7 13l5 8c3 0 2-4 2-6h6L18 3H7',
  share: 'M14 4l7 7-7 7v-4c-6 0-9 2-11 6 0-7 4-12 11-12z', later: 'M6 3h12v18l-6-4-6 4z', trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14',
};
const avatar = (name, img, cls = '') => img ? `<img class="av ${cls}" src="${esc(img)}" alt="">` : `<span class="av ${cls}">${esc([...(name || 'Y')][0])}</span>`;
const card = v => `<a href="#watch/${esc(v.id)}"><span class="time"><img class="thumb" src="${esc(v.small || v.thumb)}" alt="" loading="lazy">${v.live ? '<span>LIVE</span>' : v.length ? `<span>${clock(v.length)}</span>` : ''}</span>
  <h3>${esc(v.title)}</h3><p>${esc(v.channel)}${v.views ? ` · ${count(v.views)} views` : ''}</p></a>`;
const grid = (list, none = 'Nothing here yet.') => list.length ? `<div class="grid">${list.map(card).join('')}</div>` : `<p class="empty">${none}</p>`;
const subBtn = (id, name, img) => `<button class="btn" data-sub="${esc(id)}" data-name="${esc(name)}" data-img="${esc(img || '')}">${state.subs[id] ? 'Subscribed' : 'Subscribe'}</button>`;
const keyForm = () => `<form class="form" id="keyform"><b>Turn on YouTube</b>
  <p class="mute">To browse and search, YouView needs your own free YouTube API key.</p>
  <ol><li>Open console.cloud.google.com and create a project.</li><li>Search for “YouTube Data API v3” and tap Enable.</li><li>Under Credentials, create an API key.</li><li>Paste it below.</li></ol>
  <input name="key" placeholder="API key" value="${esc(state.key)}" autocomplete="off" autocapitalize="off" spellcheck="false">
  <button class="play wide">Save key</button></form>`;
const linkForm = `<form class="form" id="linkform"><b>Play a YouTube link</b><input name="url" placeholder="Paste a YouTube link" autocomplete="off"><button class="btn">Play</button></form>`;

// Screens draw at once; slow parts fill in afterwards. A newer screen cancels older fills.
let turn = 0;
const current = () => { const mine = turn; return () => mine === turn; };
const fail = (el, e) => { el.innerHTML = e.message === 'nokey' ? keyForm() : `<p class="empty">${esc(e.message)}</p>`; };

async function fillFeed(el, load, { hero = false, none = 'No videos found.', pageToken } = {}) {
  const live = current();
  if (!el.children.length) el.innerHTML = '<p class="empty">Loading…</p>';
  try {
    const { videos, next } = await load(pageToken);
    if (!live()) return;
    if (!pageToken) el.innerHTML = '';
    el.querySelector('.center')?.remove();
    let list = videos;
    if (hero && videos.length && !pageToken) {
      const [top, ...rest] = videos; list = rest;
      el.insertAdjacentHTML('beforeend', `<a class="hero" href="#watch/${top.id}" style="background-image:url('${esc(encodeURI(top.thumb))}')"><h1>${esc(top.title)}</h1><p>${esc(top.channel)}</p><span class="play">PLAY</span></a>`);
    }
    if (list.length) el.insertAdjacentHTML('beforeend', grid(list));
    else if (!el.children.length) el.innerHTML = `<p class="empty">${none}</p>`;
    if (next) {
      el.insertAdjacentHTML('beforeend', '<div class="center"><button class="btn">Load more</button></div>');
      el.lastElementChild.firstElementChild.onclick = e => { e.target.textContent = 'Loading…'; e.target.disabled = true; fillFeed(el, load, { none, pageToken: next }); };
    }
  } catch (e) {
    if (!live()) return;
    if (pageToken) { toast(e.message); const b = el.querySelector('.center button'); b.disabled = false; b.textContent = 'Load more'; }
    else fail(el, e);
  }
}

async function fillChannel(id) {
  const live = current();
  try {
    const c = (await api('channels', { part: 'snippet,statistics,brandingSettings', id })).items?.[0];
    if (!live()) return;
    if (!c) throw new Error('Channel not found.');
    const img = c.snippet.thumbnails.default.url, banner = c.brandingSettings?.image?.bannerExternalUrl;
    if (banner) $('.banner').style.backgroundImage = `url('${encodeURI(banner)}=w1060')`;
    $('.glass').innerHTML = `${avatar(c.snippet.title, img, 'big')}<div class="grow"><h1>${esc(c.snippet.title)}</h1><p class="mute">${c.statistics.hiddenSubscriberCount ? '' : count(c.statistics.subscriberCount) + ' subscribers'}</p></div>${subBtn(id, c.snippet.title, img)}`;
    fillFeed($('#feed'), t => feeds.channel(id, t));
  } catch (e) { if (live()) { $('.banner').hidden = true; fail($('#feed'), e); } }
}

async function fillWatch(id) {
  const live = current();
  let v;
  try { [v] = await details([id]); if (!v) throw new Error('This video is private or was removed.'); }
  catch (e) {
    if (live() && e.message !== 'nokey') $('#about').innerHTML = `<p class="empty">${esc(e.message)}</p>`;
    return;
  }
  if (!live()) return;
  remember(v);
  $('#title').textContent = v.title;
  $('#stats').textContent = `${count(v.views)} views`;
  $('[data-like="1"] b').textContent = count(+v.likes + (state.likes[id] === 1));
  $('#about').innerHTML = `<div class="pad row line" id="channelRow"><a class="row grow" href="#channel/${esc(v.channelId)}">${avatar(v.channel)}<b>${esc(v.channel)}</b></a>${subBtn(v.channelId, v.channel)}</div>
    ${v.desc ? `<div class="box"><p class="clip">${esc(v.desc)}</p><button class="more" data-more>SEE MORE…</button></div>` : ''}`;
  fillFeed($('#feed'), async () => ({ videos: (await feeds.channel(v.channelId)).videos.filter(x => x.id !== id).slice(0, 12) }), { none: '' });
  api('channels', { part: 'snippet', id: v.channelId }).then(j => {
    const img = j.items?.[0]?.snippet.thumbnails.default.url;
    if (!live() || !img) return;
    $('#channelRow .av').outerHTML = avatar(v.channel, img);
    $('#channelRow button').dataset.img = img;
    if (state.subs[v.channelId]) { state.subs[v.channelId].img = img; save(); }
  }).catch(() => {});
  api('commentThreads', { part: 'snippet', videoId: id, maxResults: 15, order: 'relevance', textFormat: 'plainText' }).then(j => {
    if (!live()) return;
    $('#theirs').innerHTML = j.items.map(i => i.snippet.topLevelComment.snippet).map(c => comment(c.authorDisplayName, c.textDisplay, c.authorProfileImageUrl)).join('');
  }).catch(e => { if (live()) $('#theirs').innerHTML = `<p class="mute comment">${esc(e.message)}</p>`; });
}

const comment = (name, text, img) => `<div class="comment">${avatar(name, img)}<div><b>${esc(name)}</b><p>${esc(text)}</p></div></div>`;
// Keep a small copy of watched videos so history and lists work offline.
function remember(v) {
  state.saved[v.id] = { id: v.id, title: v.title, channel: v.channel, small: v.small || v.thumb, length: v.length };
  const keep = new Set([...state.history, ...Object.keys(state.later), ...Object.keys(state.likes)]);
  for (const id in state.saved) if (!keep.has(id)) delete state.saved[id];
  save();
}
const find = id => uploads.find(v => v.id === id) || state.saved[id];
const isLocal = id => /^u\d+$/.test(id);

// ---------- screens: each returns [html, fill?] ----------
const screens = {
  welcome: () => [`<section class="onboard"><img src="logo.svg" alt=""><h1>YouView</h1><p class="mute">Watch your favourite videos,<br>channels and more.</p>
    <div class="dots"><i></i><i></i><i></i></div><button class="play" data-start>Get started</button></section>`],
  home: (cat = '') => [`<div class="chips">${CATS.map(([id, name]) => `<a class="${id === cat ? 'on' : ''}" href="#home/${id}">${name}</a>`).join('')}</div><div id="feed"></div>`,
    () => fillFeed($('#feed'), t => feeds.popular(cat, t), { hero: true, none: 'No long videos in this category right now.' })],
  explore: () => [`<div class="banner" style="background-image:url(media/city.jpg)"><div class="glass"><h1>Explore</h1><p>Search any topic, or open a link.</p></div></div>
    <div class="chips">${['Lofi music', 'Bangla natok', 'Cricket highlights', 'Documentary', 'Coding tutorial', 'Gameplay'].map(q => `<a href="#search/${encodeURIComponent(q)}">${q}</a>`).join('')}</div>${linkForm}`],
  search: (q = '') => [`<h2>Results for “${esc(q)}”</h2><div id="feed"></div>`, () => fillFeed($('#feed'), t => feeds.search(q, t))],
  channel: (id = '') => [`<div class="banner" style="background-image:url(media/forest.jpg)"><div class="glass row"></div></div><div id="feed"></div>`, () => fillChannel(id)],
  subs: () => {
    const ids = Object.keys(state.subs);
    return [`<h2>Subscriptions</h2>${ids.length ? `<div class="chips">${ids.map(id => `<a href="#channel/${esc(id)}">${esc(state.subs[id].name)}</a>`).join('')}</div><div id="feed"></div>` : '<p class="empty">Subscribe to a channel and its videos show up here.</p>'}`,
      ids.length ? () => fillFeed($('#feed'), async () => {
        // Newest videos from up to 10 followed channels.
        const pages = await Promise.all(ids.slice(-10).map(id => feeds.channel(id)));
        const lists = pages.map(p => p.videos.slice(0, 6));
        return { videos: Array.from({ length: 6 }, (_, i) => lists.map(l => l[i]).filter(Boolean)).flat() };
      }) : null];
  },
  you: (only) => {
    const pick = ids => ids.map(find).filter(Boolean);
    const history = `<h2>History</h2>${grid(pick(state.history))}`;
    if (only === 'history') return [history];
    return [`<div class="row pad">${avatar('You', '', 'big')}<h1>You</h1></div>${history}
      <h2>Watch later</h2>${grid(pick(Object.keys(state.later)))}
      <h2>Liked</h2>${grid(pick(Object.keys(state.likes).filter(k => state.likes[k] === 1)))}
      <h2>Videos from this phone</h2>${grid(uploads, 'Tap Add to put one here.')}
      <h2>Settings</h2><div class="form"><label>Country for trending<select id="region">${REGIONS.map(([c, n]) => `<option value="${c}" ${c === state.region ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <button class="btn" data-theme-toggle>Switch to ${state.theme === 'dark' ? 'light' : 'dark'} theme</button></div>${keyForm()}
      <p class="empty">Videos, thumbnails and comments come from YouTube. YouView is not made or endorsed by YouTube.</p>`];
  },
  upload: () => [`<h2>Add</h2>${linkForm}<form class="form" id="upload"><b>Add a video from your phone</b>
    <input name="file" type="file" accept="video/*" required aria-label="Video file"><input name="title" placeholder="Title" maxlength="100" required>
    <button class="play wide">Add video</button><p class="mute">It stays on this phone. Nothing is uploaded to YouTube.</p></form>`],
  watch: (id = '') => {
    const local = isLocal(id), v = find(id);
    if (local ? !v : !/^[\w-]{11}$/.test(id)) return ['<p class="empty">This video is not available.</p>'];
    const player = local ? `<video src="${v.src}" controls autoplay playsinline></video>`
      : `<iframe src="https://www.youtube.com/embed/${id}?autoplay=1&playsinline=1&rel=0&origin=${encodeURIComponent(location.origin)}" title="Video player" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
    const btn = (attr, ic, label, on) => `<button class="btn ${on ? 'on' : ''}" ${attr}>${icon(I[ic])}<b>${label}</b></button>`;
    return [`<div class="frame">${player}</div><div class="pad line"><h1 id="title">${esc(v?.title || 'YouTube video')}</h1><p class="mute" id="stats">${esc(v?.channel || '')}</p>
      <div class="actions">${btn('data-like="1"', 'up', 'Like', state.likes[id] === 1)}${btn('data-like="-1"', 'down', 'Dislike', state.likes[id] === -1)}
      ${local ? btn('data-delete', 'trash', 'Delete') : btn('data-share', 'share', 'Share') + btn('data-later', 'later', state.later[id] ? 'Saved' : 'Save', state.later[id])}</div></div>
      <div id="about"></div><div id="feed"></div>
      <div class="box"><form id="comment"><textarea name="text" rows="2" placeholder="Comment here…" maxlength="500" required></textarea><div class="send"><button class="btn">Send</button></div></form>
      <p class="mute">Your comments and likes stay on this phone.</p><div id="mine">${(state.comments[id] || []).map(t => comment('You', t)).join('')}</div><div id="theirs"></div></div>`,
      local ? () => { remember(v); } : () => { remember(v || { id, title: 'YouTube video', channel: '', thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` }); fillWatch(id); }];
  },
};

// ---------- routing ----------
const route = () => {
  const [name, ...rest] = location.hash.slice(1).split('/');
  let arg; try { arg = rest.length ? decodeURIComponent(rest.join('/')) : undefined; } catch {}
  return { name: Object.hasOwn(screens, name) ? name : 'home', arg };
};
function navigate() {
  let { name, arg } = route();
  if (!state.seen) name = 'welcome';
  turn++;
  if (name === 'watch' && /^[\w-]{11}$|^u\d+$/.test(arg || '')) { state.history = [arg, ...state.history.filter(x => x !== arg)].slice(0, 30); save(); }
  document.documentElement.dataset.theme = state.theme;
  for (const n of ['welcome', 'searching', 'watching']) document.body.classList.toggle(n, n === { welcome: 'welcome', search: 'searching', watch: 'watching' }[name]);
  const [html, fill] = screens[name](arg);
  $('#view').innerHTML = html;
  $('#nav').innerHTML = [['home', 'Home'], ['explore', 'Explore'], ['upload', 'Add', 'add'], ['subs', 'Subs'], ['you', 'You']]
    .map(([h, label, ic = h]) => `<a href="#${h}" class="${h === name ? 'on' : ''}">${icon(I[ic])}${label}</a>`).join('');
  window.scrollTo(0, 0);
  fill?.();
}

// ---------- actions ----------
document.addEventListener('click', async e => {
  const b = e.target.closest('button');
  if (!b) return;
  const id = route().arg, d = b.dataset;
  if ('start' in d) { state.seen = true; save(); navigate(); }
  else if (b.id === 'searchBtn') { document.body.classList.add('searching'); const i = $('#search input'); if (i.value.trim()) $('#search').requestSubmit(); else i.focus(); }
  else if (d.sub) { if (state.subs[d.sub]) delete state.subs[d.sub]; else state.subs[d.sub] = { name: d.name, img: d.img }; save(); b.textContent = state.subs[d.sub] ? 'Subscribed' : 'Subscribe'; }
  else if (d.like) {
    const n = +d.like, was = state.likes[id];
    if (was === n) delete state.likes[id]; else state.likes[id] = n;
    save();
    for (const x of document.querySelectorAll('[data-like]')) x.classList.toggle('on', +x.dataset.like === state.likes[id]);
  }
  else if ('later' in d) { if (state.later[id]) delete state.later[id]; else state.later[id] = true; save(); b.classList.toggle('on', !!state.later[id]); b.querySelector('b').textContent = state.later[id] ? 'Saved' : 'Save'; }
  else if ('more' in d) { b.previousElementSibling.classList.remove('clip'); b.remove(); }
  else if ('themeToggle' in d) { state.theme = state.theme === 'dark' ? 'light' : 'dark'; save(); navigate(); }
  else if ('share' in d) {
    const text = `https://youtu.be/${id}`;
    if (window.Android) Android.share(text);
    else if (navigator.share) navigator.share({ url: text }).catch(() => {});
    else navigator.clipboard?.writeText(text).then(() => toast('Link copied'), () => toast('Could not copy'));
  } else if ('delete' in d && confirm('Remove this video from YouView?')) {
    await tx('readwrite', s => s.delete(id)); await loadUploads(); location.hash = 'you';
  }
});

const videoId = link => {
  try {
    const u = new URL(/^https?:/i.test(link) ? link : 'https://' + link), host = u.hostname.replace(/^(www|m|music)\./, '');
    const id = host === 'youtu.be' ? u.pathname.slice(1)
      : host === 'youtube.com' ? u.searchParams.get('v') || /^\/(?:live|embed)\/([^/]+)/.exec(u.pathname)?.[1] : null;
    return /^[\w-]{11}$/.test(id || '') ? id : null;
  } catch { return null; }
};

document.addEventListener('change', e => { if (e.target.id === 'region') { state.region = e.target.value; save(); toast('Saved'); } });

document.addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  if (f.id === 'search') { const q = f.querySelector('input').value.trim(); if (q) { document.activeElement.blur(); location.hash = `search/${encodeURIComponent(q)}`; } }
  else if (f.id === 'keyform') { state.key = f.elements.key.value.trim(); save(); cache.clear(); toast(state.key ? 'Key saved' : 'Key removed'); navigate(); }
  else if (f.id === 'linkform') { const id = videoId(f.elements.url.value.trim()); if (id) location.hash = `watch/${id}`; else toast('Paste a normal YouTube video link (not Shorts)'); }
  else if (f.id === 'comment') { const text = f.elements.text.value.trim(); if (!text) return; const id = route().arg; state.comments[id] = [text, ...(state.comments[id] || [])]; save(); $('#mine').insertAdjacentHTML('afterbegin', comment('You', text)); f.reset(); }
  else if (f.id === 'upload') {
    const file = f.elements.file.files[0], title = f.elements.title.value.trim(), btn = f.querySelector('button');
    if (!file || !title) return toast('Choose a video and a title');
    btn.disabled = true; btn.textContent = 'Saving…';
    const id = 'u' + Date.now();
    try { await tx('readwrite', s => s.put({ id, title, blob: file, date: Date.now() })); await loadUploads(); location.hash = `watch/${id}`; }
    catch { btn.disabled = false; btn.textContent = 'Add video'; toast('Could not save. Is storage full?'); }
  }
});

$('#searchBtn').innerHTML = icon(I.search);
window.addEventListener('hashchange', navigate);
loadUploads().then(navigate);
