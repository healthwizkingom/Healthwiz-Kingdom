/* Spoken cues are opt-in and use on-device voices when available. */
const HWVoiceCoach = (() => {
  const key = 'hw_voice_coach';
  const synth = window.speechSynthesis;
  let choice = 'off', spoken, guard;
  try { choice = localStorage.getItem(key) || 'off'; } catch (_) {}
  const cues = {
    climbStart: ['Your stair quest begins. Hold the rail and take it steady.', 'Misi tangga bermula. Pegang susur tangan dan naik dengan tenang.'],
    halfway: ['About halfway. Keep a comfortable pace.', 'Kira-kira separuh jalan. Kekalkan rentak yang selesa.'],
    climbEnd: ['Climb complete. Take a moment to rest.', 'Pendakian selesai. Berehat sebentar.'],
    recovery: ['One minute has passed. Check your pulse when ready.', 'Satu minit telah berlalu. Periksa nadi apabila bersedia.'],
    questStart: ['Your trail quest begins. Look ahead and take it steady.', 'Misi laluan bermula. Pandang ke hadapan dan bergerak dengan tenang.'],
    questEnd: ['Quest complete. Well done, traveller.', 'Misi selesai. Syabas, pengembara.'],
    distance: [(km) => km + ' kilometres travelled. Keep it steady.', (km) => km + ' kilometer sudah dilalui. Kekalkan rentak.'],
    left: ['Turn left ahead.', 'Belok kiri di hadapan.'],
    right: ['Turn right ahead.', 'Belok kanan di hadapan.'],
    uturn: ['Make a U-turn ahead if safe.', 'Pusing balik di hadapan jika selamat.'],
    stairs: ['Stairs ahead. Watch your step.', 'Ada tangga di hadapan. Berhati-hati.']
  };
  const enabled = () => synth && typeof SpeechSynthesisUtterance === 'function' &&
    (choice === 'en-MY' || choice === 'ms-MY') && st.s.sound && !document.hidden;
  function stop() {
    clearInterval(guard);
    if (spoken && synth) synth.cancel();
    spoken = null;
  }
  function say(cue, arg) {
    if (!enabled() || !cues[cue]) return;
    stop();
    const text = cues[cue][choice === 'ms-MY' ? 1 : 0];
    const utterance = new SpeechSynthesisUtterance(typeof text === 'function' ? text(new Intl.NumberFormat(choice).format(arg)) : text);
    const language = choice.slice(0, 2);
    const voices = synth.getVoices().filter(v => v.localService && v.lang.toLowerCase().split(/[-_]/)[0] === language);
    utterance.voice = voices.find(v => v.lang.replace('_', '-').toLowerCase() === choice.toLowerCase()) || voices[0] || null;
    utterance.lang = utterance.voice ? utterance.voice.lang : choice;
    utterance.onend = utterance.onerror = () => {
      if (spoken === utterance) { spoken = null; clearInterval(guard); }
    };
    try {
      spoken = utterance;
      synth.speak(utterance);
      guard = setInterval(() => { if (!enabled()) stop(); }, 250);
    } catch (_) { stop(); }
  }
  const control = () => synth ? '<label>Voice coach <select data-in="voicecoach">' +
    [['off','Off'],['en-MY','English'],['ms-MY','Bahasa Melayu']].map(([value,label]) =>
      '<option value="'+value+'"'+(choice===value?' selected':'')+'>'+label+'</option>').join('') + '</select></label>' : '';
  INP.voicecoach = el => {
    choice = el.value;
    stop();
    try { localStorage.setItem(key, choice); } catch (_) {}
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  HWEvents.on('data:reset', () => {
    stop(); choice = 'off';
    try { localStorage.removeItem(key); } catch (_) {}
  });
  return { say, stop, control, enabled };
})();
