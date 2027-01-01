// Video nell'anteprima: un tasto play. Quelli che sono già qui partono subito; per quelli su Seafile si chiede prima
// se guardarli in streaming (il lettore chiede al server solo i pezzi che servono) o scaricarli.
// src.video: { play() -> url, other?() } se il video è qui, { remote, encrypted, streams() -> [url], pull({ onProgress, signal }) -> { url, other } } se è lontano.
import { fmtSize } from './files.js';

const UNKNOWN = /\.(avi|wmv|flv|mpe?g|vob|rmvb?)$/i, WAIT = 20000;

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
  const stopPlayer = () => { if (!player) return; player.onerror = player.onloadedmetadata = null; player.pause(); player.removeAttribute('src'); player.load(); player.remove(); player = null; poster.hidden = false; };
  // Prova un indirizzo. Un video senza immagine (formato H.265 su certi telefoni) vale come formato non leggibile.
  const start = (url) => new Promise((ok, no) => {
    stopPlayer();
    const p = player = Object.assign(document.createElement('video'), { controls: true, playsInline: true, src: url });
    if (v.noFull) p.setAttribute('controlslist', 'nofullscreen nodownload');
    const timer = setTimeout(() => fail('lento'), WAIT), fail = (why) => { clearTimeout(timer); if (player === p) stopPlayer(); no(new Error(why)); };
    p.onerror = () => fail(p.error?.message || 'errore');
    p.onloadedmetadata = () => {
      if (!p.videoWidth) return fail('formato');
      clearTimeout(timer);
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
    for (const url of await v.streams().catch((e) => { console.warn(e); return []; })) {
      if (!box.isConnected) return;
      try { await start(url); return; } catch (e) { console.warn(e); }
    }
    say(`Lo streaming non riesce: può dipendere dal server o dal formato del video. Puoi scaricarlo (${fmtSize(src.size)}).`, download_());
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
