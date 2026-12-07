// Live dynamic sky theme: Night (default) + Dawn, Afternoon, Dusk — auto by
// device time, with manual override. Moved out of index.html so the page's
// Content-Security-Policy can disallow inline scripts.
(function () {
  var KEY = 'slfaSkyPref';
  var STAR_COUNT = 60; // matches the number of .star-N preset classes in the stylesheet
  var META = {
    dawn: { icon: '🌅', label: 'Dawn' },
    afternoon: { icon: '☀️', label: 'Afternoon' },
    dusk: { icon: '🌇', label: 'Dusk' },
    night: { icon: '🌙', label: 'Night' }
  };
  function windowFor(hours) {
    if (hours >= 5 && hours < 8) return 'dawn';
    if (hours >= 8 && hours < 17) return 'afternoon';
    if (hours >= 17 && hours < 19.5) return 'dusk';
    return 'night';
  }
  function computeAuto() {
    var d = new Date();
    return windowFor(d.getHours() + d.getMinutes() / 60);
  }
  function pref() { try { return localStorage.getItem(KEY) || 'auto'; } catch (e) { return 'auto'; } }
  function setPref(v) { try { localStorage.setItem(KEY, v); } catch (e) {} }
  function current() { var p = pref(); return p === 'auto' ? computeAuto() : p; }

  function paintSwitcher() {
    var p = pref();
    var active = current();
    var m = META[active];
    var icon = document.getElementById('skyIcon'), label = document.getElementById('skyLabel');
    if (icon) icon.textContent = m.icon;
    if (label) label.textContent = p === 'auto' ? m.label + ' · Auto' : m.label;
    var buttons = document.querySelectorAll('#skySwitchMenu [data-sky-choice]');
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].classList.toggle('active', buttons[i].getAttribute('data-sky-choice') === p);
    }
  }
  function apply() {
    document.documentElement.setAttribute('data-sky', current());
    paintSwitcher();
  }

  // Twinkling stars: generated once, placed with preset CSS classes (star-0..star-59)
  // instead of inline style attributes, so the page can run a strict
  // Content-Security-Policy with no 'unsafe-inline' for styles.
  var starsHost = document.getElementById('skyStars');
  if (starsHost) {
    var html = '';
    for (var i = 0; i < STAR_COUNT; i++) {
      html += '<span class="sky-star star-' + i + '"></span>';
    }
    starsHost.innerHTML = html;
  }

  var switchEl = document.getElementById('skySwitch');
  var btn = document.getElementById('skySwitchBtn');
  if (btn && switchEl) {
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      switchEl.classList.toggle('open');
      btn.setAttribute('aria-expanded', switchEl.classList.contains('open') ? 'true' : 'false');
    });
    document.addEventListener('click', function () { switchEl.classList.remove('open'); });
    var choices = document.querySelectorAll('#skySwitchMenu [data-sky-choice]');
    for (var j = 0; j < choices.length; j++) {
      choices[j].addEventListener('click', function (ev) {
        setPref(ev.currentTarget.getAttribute('data-sky-choice'));
        apply();
        switchEl.classList.remove('open');
      });
    }
  }

  apply();
  setInterval(apply, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) apply(); });
})();
