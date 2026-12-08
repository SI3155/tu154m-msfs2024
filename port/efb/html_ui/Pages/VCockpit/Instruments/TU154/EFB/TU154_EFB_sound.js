// Tu-154M 3D EFB — Multi-Channel Audio Mixer application (GPL-3).
function tu154SoundApp(efb, host) {
  var t = efb.t().sound;
  var CHANNELS = [
    { key: "master", lv: "TU_sounds_voulme", en: t.chMaster, ru: t.chMaster, def: 100 },
    { key: "engines", lv: "TU_snd_gain_engines", en: t.chEng, ru: t.chEng, def: 100 },
    { key: "wind", lv: "TU_snd_gain_wind", en: t.chWind, ru: t.chWind, def: 85 },
    { key: "cockpit", lv: "TU_snd_gain_cockpit", en: t.chCkpt, ru: t.chCkpt, def: 90 },
    { key: "warn", lv: "TU_snd_gain_warnings", en: t.chWarn, ru: t.chWarn, def: 100 },
    { key: "crew", lv: "TU_snd_gain_crew", en: t.chCrew, ru: t.chCrew, def: 95 }
  ];
  if (!window.TU154_SND_STATE) {
    window.TU154_SND_STATE = {};
    for (var i = 0; i < CHANNELS.length; i++) {
      var ch = CHANNELS[i];
      var saved = efb.loadGlobalPref("SND_" + ch.key, "");
      window.TU154_SND_STATE[ch.key] = saved !== "" ? Number(saved) : ch.def;
    }
  }
  var st = window.TU154_SND_STATE;
  function rowHtml(ch) {
    return (
      '<div class="snd-row">' +
        '<span class="snd-lbl">' + ch.en + '</span>' +
        '<div class="w2k-btn ld-step" id="snd_' + ch.key + '_m" data-input-group="TU154_EFB">-</div>' +
        '<div class="bevel-in snd-track"><div class="snd-fill" id="snd_' + ch.key + '_bar"></div></div>' +
        '<div class="w2k-btn ld-step" id="snd_' + ch.key + '_p" data-input-group="TU154_EFB">+</div>' +
        '<div class="bevel-in snd-pct" id="snd_' + ch.key + '_v">100%</div>' +
        '<div class="w2k-btn snd-mute" id="snd_' + ch.key + '_mu" data-input-group="TU154_EFB">' + t.btnMute + '</div>' +
      '</div>'
    );
  }
  var rows = "";
  for (var j = 0; j < CHANNELS.length; j++) rows += rowHtml(CHANNELS[j]);
  host.innerHTML =
    '<div class="w2k-group" style="flex:1 1 auto">' +
      '<div class="w2k-group-title">' + t.grpMixer + '</div>' +
      '<div class="w2k-btn-pair" style="margin-bottom:14px">' +
        '<div class="w2k-btn" id="sndPreDef" data-input-group="TU154_EFB">' + t.preDefault + '</div>' +
        '<div class="w2k-btn" id="sndPreQuiet" data-input-group="TU154_EFB">' + t.preQuiet + '</div>' +
        '<div class="w2k-btn" id="sndPreMute" data-input-group="TU154_EFB">' + t.preMute + '</div>' +
      '</div>' +
      rows +
      '<div class="w2k-btn-pair" style="margin-top:12px">' +
        '<div class="w2k-btn" id="sndCrewVo" data-input-group="TU154_EFB">' + t.crewVoLbl + ': <span id="sndCrewVoV" style="margin-left:5px">--</span></div>' +
        '<div class="w2k-btn" id="sndVoLang" data-input-group="TU154_EFB">' + t.langLbl + ': <span id="sndVoLangV" style="margin-left:5px">--</span></div>' +
        '<div class="w2k-btn" id="sndTestVo" data-input-group="TU154_EFB">' + t.btnTestVo + '</div>' +
      '</div>' +
      '<div style="font-size:13px;color:var(--ink-muted);margin-top:auto;padding-top:10px">' + t.note + '</div>' +
    '</div>';
  function q(id) { return host.querySelector("#" + id); }
  function setVal(ch, v) {
    var cl = Math.max(0, Math.min(100, Math.round(v)));
    st[ch.key] = cl;
    efb.saveGlobalPref("SND_" + ch.key, String(cl));
    efb.setL(ch.lv, ch.key === "master" ? cl * 10 : cl / 100);
    efb.setL("TU_snd_mixer_init", 1);
    efb.setL("TU_save_state", 1);
    update();
  }
  for (var k = 0; k < CHANNELS.length; k++) {
    (function (ch) {
      efb.press(q("snd_" + ch.key + "_m"), function () { setVal(ch, st[ch.key] - 10); });
      efb.press(q("snd_" + ch.key + "_p"), function () { setVal(ch, st[ch.key] + 10); });
      efb.press(q("snd_" + ch.key + "_mu"), function () { setVal(ch, st[ch.key] > 0 ? 0 : ch.def); });
    })(CHANNELS[k]);
  }
  efb.press(q("sndPreDef"), function () {
    for (var i = 0; i < CHANNELS.length; i++) setVal(CHANNELS[i], CHANNELS[i].def);
  });
  efb.press(q("sndPreQuiet"), function () {
    var qm = { master: 80, engines: 55, wind: 50, cockpit: 75, warn: 100, crew: 100 };
    for (var i = 0; i < CHANNELS.length; i++) setVal(CHANNELS[i], qm[CHANNELS[i].key]);
  });
  efb.press(q("sndPreMute"), function () {
    for (var i = 0; i < CHANNELS.length; i++) setVal(CHANNELS[i], 0);
  });
  efb.press(q("sndCrewVo"), function () {
    efb.toggleL("TU_sounds_enable_crew_vo");
    efb.saveGlobalPref("CREW_VO", efb.getL("TU_sounds_enable_crew_vo") >= 0.5 ? "1" : "0");
    efb.setL("TU_save_state", 1);
    update();
  });
  efb.press(q("sndVoLang"), function () {
    // both hide flags, as the Settings page does (one alone shows both label sets or none)
    var toEng = efb.getL("TU_lang_hide_rus_objects") < 0.5;
    efb.setL("TU_lang_hide_rus_objects", toEng ? 1 : 0);
    efb.setL("TU_lang_hide_eng_objects", toEng ? 0 : 1);
    efb.saveGlobalPref("CK_LANG", toEng ? "en" : "ru");
    efb.setL("TU_save_state", 1);
    update();
  });
  efb.press(q("sndTestVo"), function () {
    var cur = efb.getL("TU_EFB_VO_TEST");
    efb.setL("TU_EFB_VO_TEST", Math.floor(cur) + 1);
    efb.toast(t.toastTestVo);
  });
  function update() {
    for (var i = 0; i < CHANNELS.length; i++) {
      var ch = CHANNELS[i];
      var v = st[ch.key];
      q("snd_" + ch.key + "_bar").style.width = v + "%";
      q("snd_" + ch.key + "_bar").style.background = v === 0 ? "var(--led-off)" : (ch.key === "master" ? "var(--title-a)" : "var(--title-b)");
      q("snd_" + ch.key + "_v").textContent = v + "%";
      q("snd_" + ch.key + "_mu").classList.toggle("pushed", v === 0);
    }
    var voOn = efb.getL("TU_sounds_enable_crew_vo") >= 0.5;
    q("sndCrewVo").classList.toggle("on", voOn);
    q("sndCrewVo").classList.toggle("pushed", voOn);
    q("sndCrewVoV").textContent = voOn ? t.voOn : t.voOff;
    var isEng = efb.getL("TU_lang_hide_rus_objects") >= 0.5;
    q("sndVoLangV").textContent = isEng ? "ENG" : "RUS";
    efb.setStatus(t.sbMaster + " " + st.master + "% | " + t.chCrew + ": " + (voOn ? st.crew + "%" : t.voOff), st.master === 0);
  }
  update();
  return { update: update };
}
