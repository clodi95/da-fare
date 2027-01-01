// Video nell'anteprima: un tasto play. Quelli che sono già qui partono subito; per quelli su Seafile si chiede prima
// se guardarli in streaming (il lettore chiede al server solo i pezzi che servono) o scaricarli.
// src.video: { play() -> url, other?() } se il video è qui, { remote, encrypted, streams() -> [url], pull({ onProgress, signal }) -> { url, other } } se è lontano.
import { fmtSize } from './files.js';

const UNKNOWN = /\.(avi|wmv|flv|mpe?g|vob|rmvb?)$/i, WAIT = 30000;

// Che formato ha un MP4: si salta da un blocco all'altro fino all'indice (moov), senza leggere il video.
const CODECS = { avc1: 'H.264', avc3: 'H.264', hvc1: 'H.265 (HEVC)', hev1: 'H.265 (HEVC)', dvh1: 'Dolby Vision', dvhe: 'Dolby Vision', av01: 'AV1', vp09: 'VP9', mp4v: 'MPEG-4', apch: 'ProRes', apcn: 'ProRes' };
export async function lookInside(src) {
  const read = async (from, to) => new Uint8Array(await (await src.range(from, Math.min(to, src.size))).arrayBuffer());
  let last = false;
  for (let at = 0, n = 0; at + 16 <= src.size && n < 12; n++) {
    const b = await read(at, at + 16), d = new DataView(b.buffer), type = String.fromCharCode(...b.slice(4, 8)), small = d.getUint32(0), size = small === 1 ? Number(d.getBigUint64(8)) : small || src.size - at;
    if (type === 'moov') {
      const text = new TextDecoder('latin1').decode(await read(at, at + Math.min(size, 2 ** 20)));
      const found = Object.keys(CODECS).map((c) => [text.indexOf(c, text.indexOf('stsd')), c]).filter(([i]) => i >= 0).sort((a, b) => a[0] - b[0])[0];
      return { codec: found && CODECS[found[1]], last };
    }
    if (type === 'mdat') last = true;
    if (size < 8) break;
    at += size;
  }
  return {};
}

export async function video(src) {
  const v = src.video, box = document.createElement('div'), poster = document.createElement('div'), ask = document.createElement('div');
  box.className = 'video';
  poster.className = 'poster';
  ask.className = 'video-ask';
  ask.hidden = true;
  const make = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls, textContent: text });
  const button = (text, act, cls = 'chip') => Object.assign(make('button', cls, text), { type: 'button', onclick: act });
  const play = button('', null, 'play');
  play.setAttribute('aria-label', `Guarda ${src.name}`);
  play.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M8 5v14l11-7z" fill="currentColor"/></svg>';
  poster.append(play);
  box.append(poster, ask);
  let shot = null, player = null, here = null, pulling = null; // here: { url, other } quando il video è su questo dispositivo
  const free = [];
  let gone = false, left = 0; // left: dove si era arrivati chiudendo l'anteprima
  src.mini?.().then((b) => { if (b && !gone) { shot = URL.createObjectURL(b); poster.style.backgroundImage = `url(${shot})`; } }).catch(() => {}); // arriva quando arriva

  const say = (text, ...buttons) => {
    ask.replaceChildren(make('p', '', text));
    if (buttons.length) { const p = make('div', 'pair', ''); p.append(...buttons.filter(Boolean)); ask.append(p); }
    ask.hidden = false;
  };
  const stopPlayer = () => { if (!player) return; player.onerror = player.onloadedmetadata = player.onprogress = null; player.pause(); player.removeAttribute('src'); player.load(); player.remove(); player = null; poster.hidden = false; };
  // Prova un indirizzo. Un video senza immagine (formato H.265 su certi telefoni) vale come formato non leggibile.
  const start = (url) => new Promise((ok, no) => {
    stopPlayer();
    const p = player = Object.assign(document.createElement('video'), { controls: true, playsInline: true, src: url });
    if (v.noFull) p.setAttribute('controlslist', 'nofullscreen nodownload');
    let timer; const fail = (why) => { clearTimeout(timer); if (player === p) stopPlayer(); no(new Error(why)); };
    const wait = () => { clearTimeout(timer); timer = setTimeout(() => fail('lento'), WAIT); };
    wait();
    p.onprogress = wait; // finché arriva qualcosa si aspetta
    p.onerror = () => fail(`lettore ${p.error?.code ?? ''} ${p.error?.message ?? ''}`.trim());
    p.onloadedmetadata = () => {
      if (!p.videoWidth) return fail('formato');
      clearTimeout(timer);
      p.onprogress = null;
      // Più avanti la rete può cadere: si dice cosa fare senza perdere il video.
      p.onerror = () => { left = p.currentTime; stopPlayer(); if (here) badFormat(); else say('La trasmissione si è interrotta.', button('Riprova', stream), download_()); };
      ask.hidden = true;
      poster.hidden = true;
      box.prepend(p);
      if (left) p.currentTime = left;
      left = 0;
      p.play().catch(() => {}); // se il browser non lo fa partire da solo, ci sono i comandi
      ok(p);
    };
  });
  const other = () => here?.other && button('Apri con un’altra app', () => here.other().catch((e) => { console.warn(e); say('Nessuna app riesce ad aprirlo.'); }));
  const badFormat = () => say(src.size >= 2 ** 31 ? 'Questo video non si può vedere qui: il formato non è adatto, oppure è troppo grande.' : 'Questo formato video non si può vedere qui.', other());
  const playHere = async () => { try { await start(here.url); } catch (e) { console.warn(e); badFormat(); } };

  const stream = async () => {
    say('Apro il video…');
    let why = null, net = null;
    try {
      for (const url of await v.streams()) {
        if (!box.isConnected) return;
        try { return void await start(url); } catch (e) { console.warn(e); why = e; net = await v.netError(url).catch(() => null); }
      }
    } catch (e) { console.warn(e); why = e; net = e.detail ?? e.code; }
    if (!box.isConnected) return;
    say('Cerco la causa…');
    const inside = !net && src.range ? await lookInside(src).catch((e) => ({ net: e.code })) : {}, size = fmtSize(src.size), again = button('Riprova', stream);
    net ??= inside.net;
    if (!box.isConnected) return;
    if (why?.code === 'range') say(`Il tuo server manda i video solo interi, quindi lo streaming non si può fare. Puoi scaricarlo (${size}).`, download_());
    else if (net) say(`Il video non arriva dal server. Controlla la rete o la VPN e riprova, oppure scaricalo (${size}).`, again, download_());
    else if (why?.message === 'lento') say(`Il video arriva troppo lentamente per lo streaming. Puoi riprovare o scaricarlo (${size}).`, again, download_());
    else say(`Il video arriva, ma ${inside.codec ? `è in formato ${inside.codec}, che` : 'è in un formato che'} non si riesce a vedere qui. Puoi scaricarlo (${size}) e aprirlo con un’altra app.`, download_(), again);
    // Per capire da lontano: niente indirizzi né nomi.
    ask.append(make('p', 'hint', `Dettaglio: ${[why?.detail ?? why?.message, net && `rete ${net}`, inside.codec, inside.last && 'indice in fondo', v.needsApk() && 'APK vecchio'].filter(Boolean).join(', ').replace(/\w+:\/\/\S+/g, '…')}`));
  };
  const pull = async () => {
    if (pulling) return;
    const stop = pulling = new AbortController(), line = (n) => `Scarico il video: ${Math.floor((100 * n) / src.size)}% di ${fmtSize(src.size)}`;
    say(line(0), !v.encrypted && button('Interrompi', () => stop.abort()));
    const text = ask.firstChild;
    try {
      here = await v.pull({ signal: stop.signal, onProgress: (n) => { text.textContent = line(Math.min(n, src.size)); } });
      if (here.free) free.push(here.free);
      if (!box.isConnected) { say('Scaricato.', button('Guarda', playHere)); return; } // intanto l'anteprima è stata chiusa
      if (UNKNOWN.test(src.name)) badFormat(); else await playHere();
    } catch (e) {
      if (!stop.signal.aborted) console.warn(e);
      if (stop.signal.aborted) ask.hidden = true;
      else say(e.code === 'space' ? 'Non riesco a salvarlo: forse lo spazio sul telefono è finito.' : 'Lo scaricamento si è interrotto.', download_());
    } finally { pulling = null; }
  };
  const download_ = () => button(UNKNOWN.test(src.name) ? 'Scarica' : 'Scarica e guarda', pull);

  play.onclick = async () => {
    if (pulling) return;
    if (here) return UNKNOWN.test(src.name) ? badFormat() : playHere();
    if (!v.remote) {
      try { here = { url: await v.play(), other: v.other }; if (here.url.startsWith('blob:')) free.push(() => URL.revokeObjectURL(here.url)); } catch (e) { console.warn(e); return say('Non riesco a leggere questo video.'); }
      return UNKNOWN.test(src.name) ? badFormat() : playHere();
    }
    const size = fmtSize(src.size), cancel = button('Annulla', () => { ask.hidden = true; }, 'text');
    if (UNKNOWN.test(src.name)) return say(`Questo formato non si può vedere qui. Puoi scaricare il video (${size}) e aprirlo con un’altra app.`, download_(), cancel);
    if (v.encrypted) return say(`Il video verrà scaricato: ${size}. È in una libreria cifrata, quindi lo streaming non si può fare e lo scaricamento non si può interrompere.`, download_(), cancel);
    if (v.needsApk()) return say(`Il video è su Seafile e pesa ${size}. Il tuo server usa http: per guardarlo in streaming serve l’APK 1.23.0, che trovi nelle Impostazioni. Intanto puoi scaricarlo.`, download_(), cancel);
    say(`Il video è su Seafile e pesa ${size}. In streaming si scarica solo la parte che guardi.`, button('Guarda in streaming', () => stream()), download_(), cancel);
  };
  return {
    node: box, note: fmtSize(src.size),
    watch: () => {
      const hide = () => { if (document.hidden) player?.pause(); };
      document.addEventListener('visibilitychange', hide);
      // Uscendo si chiude tutto, così non scarica altro. Lo scaricamento chiesto invece va avanti.
      return () => { left = player?.currentTime ?? 0; stopPlayer(); if (!pulling) ask.hidden = true; document.removeEventListener('visibilitychange', hide); };
    },
    free: () => { gone = true; stopPlayer(); pulling?.abort(); if (shot) URL.revokeObjectURL(shot); free.forEach((f) => f()); },
  };
}
