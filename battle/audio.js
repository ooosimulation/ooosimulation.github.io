// Use one context unlocked by the player's gesture, including for later CPU actions.
let audioCtx;
const effects = (() => {
  const clips = {
    ready:  { url: 'ready.mp3', gain: 1 },
    fight:  { url: 'fight.mp3', gain: 1 },
    cast:   { url: 'angler.mp3', gain: .94 },
    clang:  { url: 'battle/clang.mp3', gain: .63 },
    charge: { url: 'spear charging.mp3', gain: .70 },
    swing:  { url: 'swing.mp3', gain: .94 },
    impact: { url: 'baseball.mp3', gain: 1 },
    break:  { url: 'break2.mp3', gain: .8 },
    poison: { url: 'poison.mp3', gain: .75, loop: true },
    freeze: { url: 'freeze.mp3', gain: .75, loop: true }
  };
  const active = new Set();
  const core = ['ready', 'fight', 'cast', 'clang', 'charge', 'swing', 'impact'];
  const localFile = location.protocol === 'file:';
  let lastClang = -1;

  function prepare(clip) {
    if (localFile || clip.buffer || clip.loading) return;
    clip.loading = fetch(clip.url)
      .then(response => {
        if (!response.ok) throw new Error(response.status);
        return response.arrayBuffer();
      })
      .then(data => audioCtx.decodeAudioData(data))
      .then(buffer => {
        // Different MP3 decoders keep different amounts of encoder padding.
        const samples = buffer.getChannelData(0);
        let i = 0;
        while (i < Math.min(samples.length, buffer.sampleRate * .12) && Math.abs(samples[i]) < .004) i++;
        clip.offset = Math.max(0, i / buffer.sampleRate - .003);
        clip.buffer = buffer;
      })
      .catch(() => { clip.loading = null; });
  }

  function unlock() {
    if (!audioCtx) {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) return;
      try { audioCtx = new Context({ latencyHint: 'interactive' }); }
      catch { return; }
      for (const name of core) prepare(clips[name]);
    }
    if (audioCtx.state !== 'running') audioCtx.resume().catch(() => {});
  }

  function stop(target) {
    for (const voice of active) {
      if (target && target !== voice && target !== voice.name) continue;
      active.delete(voice);
      if (voice.media) voice.media.pause();
      if (voice.node) voice.node.stop();
    }
  }

  function tone(name, type, from, to, volume, duration) {
    if (!audioCtx) return;
    const node = audioCtx.createOscillator(), gain = audioCtx.createGain();
    const t = audioCtx.currentTime;
    node.type = type;
    node.frequency.setValueAtTime(from, t);
    node.frequency.exponentialRampToValueAtTime(to, t + duration);
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(.0005, t + duration);
    node.connect(gain).connect(audioCtx.destination);
    const voice = { name, node };
    active.add(voice);
    node.onended = () => active.delete(voice);
    node.start(t);
    node.stop(t + duration);
  }

  function synth(name) {
    switch (name) {
      case 'hit': return tone(name, 'sawtooth', 250, 50, .2, .13);
      case 'bounce': return tone(name, 'sine', 290, 110, .09, .11);
      case 'heavyHit':
        // Keep the low thud, with a short attack audible on small speakers.
        tone(name, 'triangle', 780, 210, .21, .075);
        return tone(name, 'sawtooth', 125, 24, .45, .47);
      case 'death': return tone(name, 'square', 100, 10, .3, .55);
      // If a sample is still downloading, give immediate feedback, never a late hit.
      case 'cast': return tone(name, 'triangle', 980, 170, .34, .24);
      case 'clang': return tone(name, 'triangle', 1540, 1010, .34, .19);
      case 'impact': return tone(name, 'square', 350, 55, .32, .25);
      case 'swing': return tone(name, 'sawtooth', 520, 90, .14, .14);
      case 'charge': return tone(name, 'triangle', 200, 740, .20, 1.1);
      case 'fight': return tone(name, 'square', 740, 620, .10, .25);
    }
  }

  function play(name) {
    const clip = clips[name];
    if (!clip) return synth(name);
    const voice = { name };
    const end = () => active.delete(voice);
    if (localFile || !audioCtx) {
      const media = voice.media = new Audio(clip.url);
      media.volume = clip.gain;
      media.loop = !!clip.loop;
      media.onended = end;
      active.add(voice);
      media.play().catch(() => { if (active.delete(voice)) synth(name); });
      return voice;
    }
    prepare(clip);
    if (!clip.buffer && !clip.loop && name !== 'ready') return synth(name);
    active.add(voice);
    function start() {
      if (!active.has(voice)) return;
      if (!clip.buffer) return end();
      const node = voice.node = audioCtx.createBufferSource();
      const gain = audioCtx.createGain();
      node.buffer = clip.buffer;
      node.loop = !!clip.loop;
      gain.gain.value = clip.gain;
      if (name === 'clang') {
        // A near-corner shot can hit two walls within a single render frame.
        if (audioCtx.currentTime - lastClang < .065) gain.gain.value *= .48;
        lastClang = audioCtx.currentTime;
      }
      node.connect(gain).connect(audioCtx.destination);
      node.onended = end;
      node.start(0, clip.offset);
    }
    if (clip.buffer) start();
    else clip.loading.then(start);
    return voice;
  }

  function pause() {
    if (audioCtx?.state === 'running') audioCtx.suspend().catch(() => {});
    for (const voice of active) voice.media?.pause();
  }

  function resume() {
    unlock();
    for (const voice of active) voice.media?.play().catch(() => {});
  }
  return { unlock, play, stop, pause, resume };
})();
