// Public viewer: matches, league table, teams, players and news.
// Read-only. Uses only data the database already exposes to the public.
(function () {
  var cfg = window.SLFA_CONFIG;
  var db = window.slfaDb;
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; }); }
  function fmt(d) { try { return new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }); } catch (e) { return d || ''; } }
  function badge(url, name) {
    return url ? '<img class="badge" src="' + esc(url) + '" alt="">' : '<span class="badge ph">' + esc((name || '?').charAt(0)) + '</span>';
  }
  function empty(msg) { return '<p class="muted empty">' + msg + '</p>'; }

  // Analytics: a small fixed set of named events (log_app_event only accepts
  // this exact allow-list server-side); best-effort, never blocks the UI.
  function logEvent(name) { try { db.rpc('log_app_event', { p_event: name }); } catch (e) {} }

  // Favorite club: always remembered on this device, no account needed.
  // When signed in, a favorite is additionally synced to the account via
  // toggle_favorite_club, so it's also known server-side (and merged back in
  // on load, below) — but the device copy stays the source of truth here,
  // since most visitors use this anonymously.
  var FAV_KEY = 'slfa_favorite_clubs';
  var clubIdByName = {}, clubNameById = {};
  function getFavorites() {
    try { return JSON.parse(localStorage.getItem(FAV_KEY) || '[]'); } catch (e) { return []; }
  }
  function isFavorite(name) { return getFavorites().indexOf(name) !== -1; }
  function toggleFavorite(name) {
    var favs = getFavorites();
    var i = favs.indexOf(name);
    if (i === -1) { favs.push(name); logEvent('favourite_club'); } else { favs.splice(i, 1); }
    try { localStorage.setItem(FAV_KEY, JSON.stringify(favs)); } catch (e) {}
    var clubId = clubIdByName[name];
    if (clubId) {
      db.auth.getUser().then(function (u) {
        if (u.data && u.data.user) db.rpc('toggle_favorite_club', { p_club_id: clubId });
      });
    }
    return isFavorite(name);
  }
  // Pull this account's server-side favorites in (once per sign-in) so a fan
  // who favorited a club on another device sees it here too.
  var favSyncedFor = null;
  function syncServerFavorites() {
    db.auth.getUser().then(function (u) {
      var uid = u.data && u.data.user && u.data.user.id;
      if (!uid || uid === favSyncedFor) return;
      favSyncedFor = uid;
      db.from('user_favorite_clubs').select('club_id').then(function (r) {
        var favs = getFavorites(), changed = false;
        (r.data || []).forEach(function (row) {
          var name = clubNameById[row.club_id];
          if (name && favs.indexOf(name) === -1) { favs.push(name); changed = true; }
        });
        if (changed) {
          try { localStorage.setItem(FAV_KEY, JSON.stringify(favs)); } catch (e) {}
          loadTeams(); loadTable(); loadMatches();
        }
      });
    });
  }

  // Match reminders: this is just the device's own display state so the
  // button can show "on"/"off" correctly; the real reminder lives server-side
  // in push_match_reminders, keyed by this device's push subscription endpoint.
  var REMIND_KEY = 'slfa_match_reminders';
  function getReminders() {
    try { return JSON.parse(localStorage.getItem(REMIND_KEY) || '[]'); } catch (e) { return []; }
  }
  function hasReminder(id) { return getReminders().indexOf(String(id)) !== -1; }
  function setReminderState(id, on) {
    var list = getReminders(), s = String(id), i = list.indexOf(s);
    if (on && i === -1) list.push(s);
    if (!on && i !== -1) list.splice(i, 1);
    try { localStorage.setItem(REMIND_KEY, JSON.stringify(list)); } catch (e) {}
  }

  // Fan identity for polls/predictions: a random per-device key (never tied
  // to an account) plus a display name the visitor is asked for once.
  var VOTER_KEY_STORE = 'slfa_voter_key', FAN_NAME_STORE = 'slfa_fan_name';
  // The database's data-rights functions (fan_my_data/fan_delete_my_data)
  // require this exact "v2_" + 64 lowercase hex characters shape, so the
  // key has to be generated that way from the start, not just unique.
  function randomHex64() {
    var bytes = new Uint8Array(32);
    if (window.crypto && crypto.getRandomValues) { crypto.getRandomValues(bytes); }
    else { for (var i = 0; i < 32; i++) bytes[i] = Math.floor(Math.random() * 256); }
    var hex = '';
    for (var j = 0; j < bytes.length; j++) { hex += bytes[j].toString(16).padStart(2, '0'); }
    return hex;
  }
  function getVoterKey() {
    var k = null;
    try { k = localStorage.getItem(VOTER_KEY_STORE); } catch (e) {}
    if (!k || !/^v2_[0-9a-f]{64}$/.test(k)) {
      k = 'v2_' + randomHex64();
      try { localStorage.setItem(VOTER_KEY_STORE, k); } catch (e) {}
    }
    return k;
  }
  function getFanName() {
    var name = null;
    try { name = localStorage.getItem(FAN_NAME_STORE); } catch (e) {}
    if (!name) {
      name = (prompt('Enter a display name for predictions (shown on the leaderboard):') || '').trim();
      if (name) { try { localStorage.setItem(FAN_NAME_STORE, name); } catch (e) {} }
    }
    return name;
  }

  // Tabs
  var TAB_EVENTS = { matches: 'tab_matches', table: 'tab_table', teams: 'tab_teams', players: 'tab_players', news: 'tab_news' };
  document.querySelectorAll('[data-tab]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.querySelectorAll('[data-tab]').forEach(function (b) { b.setAttribute('aria-selected', String(b === btn)); });
      document.querySelectorAll('[data-view]').forEach(function (v) { v.hidden = v.dataset.view !== btn.dataset.tab; });
      if (TAB_EVENTS[btn.dataset.tab]) logEvent(TAB_EVENTS[btn.dataset.tab]);
    });
  });

  // Matches
  function loadMatches() {
    db.from('matches').select('id, match_date, venue, match_status, home_team, away_team, home_score, away_score, motm_name, motm_jersey_number')
      .order('match_date', { ascending: true }).limit(200)
      .then(function (res) {
        if (res.error) { $('matchList').innerHTML = empty('Matches are not available right now.'); return; }
        var rows = res.data || [];
        var up = rows.filter(function (m) { return m.home_score == null; });
        var done = rows.filter(function (m) { return m.home_score != null; }).reverse();
        $('matchList').innerHTML =
          '<h3 class="sub">Upcoming</h3>' + (up.length ? up.map(matchCard).join('') : empty('No upcoming matches yet.')) +
          '<h3 class="sub">Results</h3>' + (done.length ? done.map(matchCard).join('') : empty('No results yet.'));
        wireMatchDetails();
        wireReminders();
        wirePredictions();
      });
  }
  function matchCard(m) {
    var score = m.home_score == null ? '<span class="vs">v</span>' : '<span class="score">' + esc(m.home_score) + ' – ' + esc(m.away_score) + '</span>';
    var motm = m.motm_name ? '<div class="meta">Man of the Match: ' + esc(m.motm_name) + (m.motm_jersey_number ? ' (#' + esc(m.motm_jersey_number) + ')' : '') + '</div>' : '';
    var homeFav = isFavorite(m.home_team), awayFav = isFavorite(m.away_team);
    var canRemind = m.match_status === 'SCHEDULED' || m.match_status === 'RESCHEDULED';
    var kickoffPending = canRemind && new Date(m.match_date).getTime() > Date.now();
    var remind = canRemind ? '<button type="button" class="small remind-btn' + (hasReminder(m.id) ? ' on' : '') + '" data-remind="' + esc(m.id) + '">' +
      (hasReminder(m.id) ? 'Reminder set ✓' : 'Remind me') + '</button>' : '';
    var predict = kickoffPending ? '<div class="predict" data-predict-match="' + esc(m.id) + '">' +
      '<div class="scores"><input type="number" min="0" class="pred-home" placeholder="Home"><span>–</span><input type="number" min="0" class="pred-away" placeholder="Away"></div>' +
      '<button type="button" class="small" data-predict-save="' + esc(m.id) + '">Predict</button>' +
      '<span class="status predict-msg"></span></div>' : '';
    return '<article class="match' + (homeFav || awayFav ? ' fav-row' : '') + '" data-match="' + esc(m.id) + '" tabindex="0">' +
      '<div class="meta">' + esc(fmt(m.match_date)) + (m.venue ? ' · ' + esc(m.venue) : '') + '</div>' +
      '<div class="teams"><span' + (homeFav ? ' class="fav"' : '') + '>' + esc(m.home_team) + '</span>' + score + '<span' + (awayFav ? ' class="fav"' : '') + '>' + esc(m.away_team) + '</span></div>' +
      motm + remind + predict + '<div class="detail" hidden></div></article>';
  }
  function wirePredictions() {
    document.querySelectorAll('[data-predict-save]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var wrap = btn.closest('.predict');
        var h = parseInt(wrap.querySelector('.pred-home').value, 10), a = parseInt(wrap.querySelector('.pred-away').value, 10);
        var msgEl = wrap.querySelector('.predict-msg');
        if (isNaN(h) || isNaN(a) || h < 0 || a < 0) { msgEl.textContent = 'Enter both scores.'; return; }
        var fanName = getFanName();
        if (!fanName) { msgEl.textContent = 'A display name is needed to predict.'; return; }
        btn.disabled = true;
        db.rpc('submit_prediction', { p_match_id: Number(btn.dataset.predictSave), p_fan_name: fanName, p_home: h, p_away: a, p_voter_key: getVoterKey() }).then(function (r) {
          btn.disabled = false;
          msgEl.textContent = r.error ? r.error.message : 'Prediction saved. Good luck!';
          if (!r.error) logEvent('prediction');
        });
      });
    });
  }
  function loadPredictionLeaderboard() {
    var el = $('predictionLeaderboard');
    if (!el) return;
    db.rpc('prediction_leaderboard', { p_league_id: null }).then(function (res) {
      if (res.error) { el.innerHTML = empty('The leaderboard is not available right now.'); return; }
      var rows = res.data || [];
      el.innerHTML = rows.length ? rows.map(function (r, i) {
        return '<div class="row"><span class="rank">' + (i + 1) + '</span><span class="pname">' + esc(r.fan_name) +
          '<small>' + esc(r.predictions) + ' prediction(s), ' + esc(r.exact_hits) + ' exact</small></span><span class="pval">' + esc(r.points) + '</span></div>';
      }).join('') : empty('No predictions scored yet — predict an upcoming fixture from the Matches tab.');
    });
  }
  function wireReminders() {
    document.querySelectorAll('[data-remind]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        var matchId = btn.dataset.remind, turningOn = !hasReminder(matchId);
        btn.disabled = true;
        getPushEndpoint().then(function (endpoint) {
          if (!endpoint) {
            btn.disabled = false;
            alert('Turn on alerts first using the "Get alerts" button above.');
            return;
          }
          return db.rpc('set_push_match_reminder', { p_endpoint: endpoint, p_match_id: Number(matchId), p_enabled: turningOn }).then(function (r) {
            btn.disabled = false;
            if (r.error) { alert(r.error.message); return; }
            setReminderState(matchId, turningOn);
            btn.classList.toggle('on', turningOn);
            btn.textContent = turningOn ? 'Reminder set ✓' : 'Remind me';
          });
        });
      });
    });
  }

  // Match details: goals, cards and substitutions, published events only
  function wireMatchDetails() {
    document.querySelectorAll('.match[data-match]').forEach(function (card) {
      card.addEventListener('click', function () { toggleDetail(card); });
      card.addEventListener('keydown', function (e) { if (e.key === 'Enter') toggleDetail(card); });
    });
  }
  function toggleDetail(card) {
    var box = card.querySelector('.detail');
    if (!box.hidden) { box.hidden = true; return; }
    box.hidden = false;
    logEvent('match_details');
    if (box.dataset.loaded) return;
    box.textContent = 'Loading…';
    var matchId = card.dataset.match;
    Promise.all([
      db.from('match_events').select('event_type, team_name, player_name, player_off_name, assist_player_name, minute')
        .eq('match_id', String(matchId)).order('minute', { ascending: true }),
      db.rpc('public_match_comments', { p_match_id: Number(matchId) })
    ]).then(function (res) {
      box.dataset.loaded = '1';
      var evRes = res[0], cRes = res[1];
      var ev = evRes.error ? [] : (evRes.data || []);
      var comments = cRes.error ? [] : (cRes.data || []);
      box.innerHTML = (ev.length ? ev.map(eventLine).join('') : '<p class="muted">No match events yet.</p>') + commentsSectionHtml(matchId, comments);
      box.addEventListener('click', function (e) { e.stopPropagation(); });
      wireCommentForm(matchId, box);
    });
  }
  function commentsSectionHtml(matchId, comments) {
    return '<div class="comments">' +
      '<h4 class="sub">Fan comments</h4>' +
      (comments.length ? comments.map(function (c) {
        return '<div class="comment"><strong>' + esc(c.fan_name) + '</strong> <span class="muted">' + esc(fmt(c.created_at)) + '</span><p>' + esc(c.body) + '</p></div>';
      }).join('') : '<p class="muted">No comments yet — be the first.</p>') +
      '<div class="comment-form">' +
        '<textarea class="comment-body" rows="2" maxlength="280" placeholder="Add a comment…"></textarea>' +
        '<div class="btns"><button type="button" class="small comment-submit">Post comment</button></div>' +
        '<span class="status comment-msg"></span>' +
      '</div></div>';
  }
  function wireCommentForm(matchId, box) {
    var btn = box.querySelector('.comment-submit');
    if (!btn) return;
    btn.addEventListener('click', function () {
      var wrap = btn.closest('.comment-form');
      var textarea = wrap.querySelector('.comment-body');
      var msgEl = wrap.querySelector('.comment-msg');
      var body = textarea.value.trim();
      if (!body) { msgEl.textContent = 'Write a comment first.'; return; }
      var fanName = getFanName();
      if (!fanName) { msgEl.textContent = 'A display name is needed to comment.'; return; }
      btn.disabled = true;
      db.rpc('submit_match_comment', { p_match_id: Number(matchId), p_fan_name: fanName, p_body: body, p_voter_key: getVoterKey() }).then(function (r) {
        btn.disabled = false;
        if (r.error) { msgEl.textContent = r.error.message; return; }
        msgEl.textContent = 'Comment submitted — it will appear once approved.';
        textarea.value = '';
        logEvent('fan_comment');
      });
    });
  }
  var ICON = { goal:'⚽', yellow_card:'🟨', red_card:'🟥', substitution:'🔁' };
  function eventLine(e) {
    var t = String(e.event_type || '').toLowerCase();
    var who = e.player_name || '';
    var text = t === 'substitution' ? (who + ' on, ' + (e.player_off_name || '') + ' off')
      : t === 'goal' ? (who + (e.assist_player_name ? ' (assist ' + e.assist_player_name + ')' : ''))
      : who;
    return '<div class="ev"><span class="min">' + esc(e.minute) + "'</span><span class=\"ico\">" + (ICON[t] || '•') + '</span><span class="etxt">' + esc(text) + '<small>' + esc(e.team_name || '') + '</small></span></div>';
  }

  // Live matches: current score is computed from published match events,
  // since the official home_score/away_score columns are only set when the
  // result is finalized (see record_match_result / referee_submit_match_result).
  function loadLive() {
    var liveList = $('liveList'), liveTab = document.querySelector('[data-tab="live"]');
    db.from('matches').select('id, match_date, venue, home_team, away_team')
      .eq('match_status', 'LIVE').order('match_date', { ascending: true })
      .then(function (res) {
        if (res.error) { liveList.innerHTML = empty('Live matches are not available right now.'); return; }
        var rows = res.data || [];
        if (liveTab) liveTab.textContent = 'Live' + (rows.length ? ' (' + rows.length + ')' : '');
        if (!rows.length) { liveList.innerHTML = empty('No match is live right now.'); return; }
        Promise.all(rows.map(function (m) {
          return db.from('match_events').select('event_type, team_name, player_name, player_off_name, assist_player_name, minute')
            .eq('match_id', String(m.id)).order('minute', { ascending: true })
            .then(function (er) { return { match: m, events: er.data || [] }; });
        })).then(function (live) {
          liveList.innerHTML = live.map(liveCard).join('');
          wireMatchDetails();
        });
      });
  }
  function goalsIn(events, team) {
    return events.filter(function (e) { return e.event_type === 'goal' && e.team_name === team; }).length;
  }
  function liveCard(l) {
    var m = l.match, ev = l.events;
    var homeFav = isFavorite(m.home_team), awayFav = isFavorite(m.away_team);
    return '<article class="match live' + (homeFav || awayFav ? ' fav-row' : '') + '" data-match="' + esc(m.id) + '" tabindex="0">' +
      '<div class="meta"><span class="dot"></span>Live now' + (m.venue ? ' · ' + esc(m.venue) : '') + '</div>' +
      '<div class="teams"><span' + (homeFav ? ' class="fav"' : '') + '>' + esc(m.home_team) + '</span>' +
      '<span class="score">' + goalsIn(ev, m.home_team) + ' – ' + goalsIn(ev, m.away_team) + '</span>' +
      '<span' + (awayFav ? ' class="fav"' : '') + '>' + esc(m.away_team) + '</span></div>' +
      '<div class="detail" hidden></div></article>';
  }

  // League table
  function loadTable() {
    db.from('league_standings').select('pos, club, mp, w, d, l, gf, ga, pts').order('pos', { ascending: true })
      .then(function (res) {
        if (res.error || !(res.data || []).length) { $('tableBody').innerHTML = '<tr><td colspan="9">' + (res.error ? 'The table is not available right now.' : 'The table will appear after the first results.') + '</td></tr>'; return; }
        var RELEGATION_SPOTS = 4;
        var total = res.data.length;
        $('tableBody').innerHTML = res.data.map(function (r) {
          var fav = isFavorite(r.club);
          var rel = total - r.pos < RELEGATION_SPOTS;
          var cls = [fav ? 'fav-row' : '', rel ? 'rel-row' : ''].filter(Boolean).join(' ');
          return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td>' + (rel ? '<span class="rel-dot" title="Relegation zone"></span>' : '') + esc(r.pos) + '</td><td class="club' + (fav ? ' fav' : '') + '">' + esc(r.club) + '</td><td>' + esc(r.mp) + '</td><td>' + esc(r.w) + '</td><td>' + esc(r.d) + '</td><td>' + esc(r.l) + '</td><td>' + esc(r.gf) + '</td><td>' + esc(r.ga) + '</td><td class="pts">' + esc(r.pts) + '</td></tr>';
        }).join('');
      });
  }

  // Teams
  function loadTeams() {
    db.from('league_clubs').select('id, club_name, logo_url').eq('is_active', true).order('club_name')
      .then(function (res) {
        if (res.error || !(res.data || []).length) { $('teamGrid').innerHTML = empty('Teams will appear here once they are added.'); return; }
        clubIdByName = {}; clubNameById = {};
        res.data.forEach(function (c) { clubIdByName[c.club_name] = c.id; clubNameById[c.id] = c.club_name; });
        $('teamGrid').innerHTML = res.data.map(function (c) {
          var fav = isFavorite(c.club_name);
          return '<div class="team' + (fav ? ' favorited' : '') + '" data-club="' + esc(c.club_name) + '">' + badge(c.logo_url, c.club_name) +
            '<span>' + esc(c.club_name) + '</span>' +
            '<button class="fav-star' + (fav ? ' on' : '') + '" aria-label="Favorite ' + esc(c.club_name) + '" data-fav="' + esc(c.club_name) + '">' + (fav ? '★' : '☆') + '</button></div>';
        }).join('');
        wireFavorites();
        syncServerFavorites();
      });
  }
  function wireFavorites() {
    document.querySelectorAll('[data-fav]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var on = toggleFavorite(btn.dataset.fav);
        btn.classList.toggle('on', on);
        btn.textContent = on ? '★' : '☆';
        btn.closest('.team').classList.toggle('favorited', on);
        loadTable(); loadMatches();
      });
    });
  }

  // Players: top scorers, assists, clean sheets
  function list(rows, label, valueKey) {
    if (!rows || !rows.length) return empty('No ' + label + ' yet.');
    return rows.map(function (r, i) {
      return '<div class="row"><span class="rank">' + (i + 1) + '</span>' + badge(r.photo_url, r.name) +
        '<span class="pname">' + esc(r.name) + '<small>' + esc(r.club) + '</small></span><span class="pval">' + esc(r[valueKey]) + '</span></div>';
    }).join('');
  }
  function loadPlayers() {
    db.from('top_scorers').select('player, club, goals, photo_url').order('goals', { ascending: false }).limit(10)
      .then(function (res) {
        $('scorers').innerHTML = list((res.data || []).map(function (r) { return { name: r.player, club: r.club, photo_url: r.photo_url, goals: r.goals }; }), 'goals', 'goals');
      });
    db.from('top_assists').select('player, club, assists, photo_url').order('assists', { ascending: false }).limit(10)
      .then(function (res) {
        $('assists').innerHTML = list((res.data || []).map(function (r) { return { name: r.player, club: r.club, photo_url: r.photo_url, assists: r.assists }; }), 'assists', 'assists');
      });
    db.from('clean_sheets').select('goalkeeper, club, clean_sheets, photo_url').order('clean_sheets', { ascending: false }).limit(10)
      .then(function (res) {
        $('cleanSheets').innerHTML = list((res.data || []).map(function (r) { return { name: r.goalkeeper, club: r.club, photo_url: r.photo_url, sheets: r.clean_sheets }; }), 'Golden Glove standings', 'sheets');
      });
  }

  // News and media (published only)
  function loadNews() {
    db.from('media_posts').select('id, category, title, body, image_url, video_url, published_at, status')
      .eq('status', 'PUBLISHED').order('published_at', { ascending: false }).limit(20)
      .then(function (res) {
        if (res.error || !(res.data || []).length) { $('newsList').innerHTML = empty('No news yet.'); return; }
        $('newsList').innerHTML = res.data.map(function (p) {
          return '<article class="news">' +
            (p.image_url ? '<img src="' + esc(p.image_url) + '" alt="">' : '') +
            '<div class="meta">' + esc(p.category || 'News') + ' · ' + esc(fmt(p.published_at)) + '</div>' +
            '<h3>' + esc(p.title) + '</h3>' +
            '<p>' + esc(p.body) + '</p>' +
            (p.video_url ? '<a href="' + esc(p.video_url) + '" target="_blank" rel="noopener">Watch video</a>' : '') +
            '<button class="share" data-title="' + esc(p.title) + '">Share</button></article>';
        }).join('');
        wireShare();
      });
  }

  // Polls: fans vote once per device (voter key), using open_polls/cast_poll_vote.
  function loadPolls() {
    var el = $('pollsList');
    if (!el) return;
    db.rpc('open_polls', { p_voter_key: getVoterKey() }).then(function (res) {
      if (res.error) { el.innerHTML = empty('Polls are not available right now.'); return; }
      var rows = res.data || [];
      if (!rows.length) { el.innerHTML = empty('No polls are open right now.'); return; }
      var polls = {};
      rows.forEach(function (r) {
        var p = polls[r.poll_id] || (polls[r.poll_id] = { poll_id: r.poll_id, question: r.question, already_voted: false, options: [] });
        if (r.already_voted) p.already_voted = true;
        p.options.push({ option_id: r.option_id, label: r.label, votes: r.votes });
      });
      el.innerHTML = Object.keys(polls).map(function (k) {
        var p = polls[k];
        var total = p.options.reduce(function (s, o) { return s + Number(o.votes || 0); }, 0);
        return '<div class="post"><strong>' + esc(p.question) + '</strong>' +
          p.options.map(function (o) {
            var pct = total ? Math.round((Number(o.votes || 0) / total) * 100) : 0;
            return p.already_voted
              ? '<div class="muted">' + esc(o.label) + ': ' + pct + '% (' + esc(o.votes) + ')</div>'
              : '<div class="btns"><button type="button" class="small secondary" data-poll-vote="' + esc(p.poll_id) + '" data-option="' + esc(o.option_id) + '">' + esc(o.label) + '</button></div>';
          }).join('') +
          (p.already_voted ? '<div class="muted">' + esc(total) + ' vote(s) · you already voted</div>' : '') +
          '<span class="status poll-msg" data-poll-msg="' + esc(p.poll_id) + '"></span></div>';
      }).join('');
      document.querySelectorAll('[data-poll-vote]').forEach(function (b) {
        b.addEventListener('click', function () {
          b.disabled = true;
          db.rpc('cast_poll_vote', { p_poll_id: Number(b.dataset.pollVote), p_option_id: Number(b.dataset.option), p_voter_key: getVoterKey() }).then(function (r) {
            if (r.error) {
              b.disabled = false;
              var msgEl = document.querySelector('[data-poll-msg="' + b.dataset.pollVote + '"]');
              if (msgEl) msgEl.textContent = r.error.message;
              return;
            }
            loadPolls();
          });
        });
      });
    });
  }

  // Cup bracket: single-elimination knockout, read-only for fans.
  function loadCupCompetitions() {
    var select = $('cupCompetition');
    if (!select) return;
    db.from('leagues').select('id, name, season_id').eq('competition_type', 'CUP').eq('is_active', true).order('name').then(function (r) {
      var rows = r.data || [];
      select.innerHTML = rows.length
        ? '<option value="">Choose a cup…</option>' + rows.map(function (c) { return '<option value="' + esc(c.id) + '" data-season="' + esc(c.season_id || '') + '">' + esc(c.name) + '</option>'; }).join('')
        : '<option value="">No cup competitions yet</option>';
      select.addEventListener('change', function () {
        var opt = select.selectedOptions[0];
        loadCupBracket(select.value, opt ? opt.dataset.season : '');
      });
    });
  }
  function loadCupBracket(competitionId, seasonId) {
    var el = $('cupBracket');
    if (!el) return;
    if (!competitionId) { el.innerHTML = empty('Choose a cup above.'); return; }
    el.innerHTML = 'Loading…';
    db.rpc('cup_bracket', { p_competition_id: Number(competitionId), p_season_id: seasonId ? Number(seasonId) : null }).then(function (r) {
      if (r.error) { el.innerHTML = empty('The bracket is not available right now.'); return; }
      var ties = r.data || [];
      if (!ties.length) { el.innerHTML = empty('No ties have been added to this bracket yet.'); return; }
      var rounds = {};
      ties.forEach(function (t) { (rounds[t.round_name] = rounds[t.round_name] || []).push(t); });
      el.innerHTML = Object.keys(rounds).map(function (round) {
        return '<h4 class="sub">' + esc(round) + '</h4>' + rounds[round].map(function (t) {
          var score = t.home_score != null ? ' (' + esc(t.home_score) + '-' + esc(t.away_score) + ')' : '';
          return '<div class="post"><div class="teams">' +
            '<span' + (t.winner_team === t.home_team ? ' class="fav"' : '') + '>' + esc(t.home_team || 'TBD') + '</span>' +
            '<span class="vs">v</span>' +
            '<span' + (t.winner_team === t.away_team ? ' class="fav"' : '') + '>' + esc(t.away_team || 'TBD') + '</span>' +
            '</div><div class="muted">' + esc(t.match_status || '') + score + (t.winner_team ? ' · Winner: ' + esc(t.winner_team) : '') + '</div></div>';
        }).join('');
      }).join('');
    });
  }

  // Sharing
  function wireShare() {
    document.querySelectorAll('.share').forEach(function (b) {
      b.addEventListener('click', function () { shareText(b.dataset.title); });
    });
  }
  function shareText(text) {
    var data = { title: 'SLFA League', text: text, url: location.href };
    if (navigator.share) { navigator.share(data).catch(function () {}); }
    else if (navigator.clipboard) { navigator.clipboard.writeText(text + ' ' + location.href); alert('Link copied.'); }
  }
  $('shareApp').addEventListener('click', function () { shareText('Follow the league on the SLFA League app'); });

  // ALERTS: anyone can subscribe on their phone or computer
  function urlBase64ToUint8Array(b64) {
    var pad = '='.repeat((4 - b64.length % 4) % 4);
    var raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(raw, function (c) { return c.charCodeAt(0); });
  }
  function setAlertStatus(msg) { var el = $('alertStatus'); if (el) el.textContent = msg; }
  function getPushEndpoint() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return Promise.resolve(null);
    return navigator.serviceWorker.getRegistration('sw.js').then(function (reg) {
      if (!reg) return null;
      return reg.pushManager.getSubscription().then(function (sub) { return sub ? sub.toJSON().endpoint : null; });
    }).catch(function () { return null; });
  }

  // Alert preferences: which categories and clubs this device gets pushes for.
  var ALERT_TYPES = [
    ['FIXTURES', 'New fixtures'], ['KICKOFF', 'Kick-off'], ['GOALS', 'Goals'], ['CARDS', 'Cards'],
    ['FULL_TIME', 'Full time'], ['NEWS', 'News'], ['ANNOUNCEMENTS', 'Announcements'], ['MATCH_UPDATES', 'Other updates']
  ];
  var alertEndpoint = null;
  function renderAlertPrefsPanel(selectedTypes, selectedClubs) {
    var panel = $('alertPrefs');
    if (!panel) return;
    panel.hidden = false;
    $('apTypes').innerHTML = ALERT_TYPES.map(function (t) {
      var on = selectedTypes.indexOf(t[0]) !== -1;
      return '<label class="chip"><input type="checkbox" data-type="' + t[0] + '"' + (on ? ' checked' : '') + '> ' + esc(t[1]) + '</label>';
    }).join('');
    db.from('league_clubs').select('club_name').eq('is_active', true).order('club_name').then(function (res) {
      var clubs = (res.data || []).map(function (c) { return c.club_name; });
      $('apClubs').innerHTML = clubs.length ? clubs.map(function (name) {
        var on = selectedClubs.indexOf(name) !== -1;
        return '<label class="chip"><input type="checkbox" data-club="' + esc(name) + '"' + (on ? ' checked' : '') + '> ' + esc(name) + '</label>';
      }).join('') : empty('No clubs yet.');
    });
  }
  function loadAlertPrefs(endpoint) {
    alertEndpoint = endpoint;
    db.rpc('get_push_preferences', { p_endpoint: endpoint }).then(function (res) {
      var row = (res.data && res.data[0]) || {};
      renderAlertPrefsPanel(row.alert_types || ALERT_TYPES.map(function (t) { return t[0]; }), row.club_names || []);
    });
  }
  var apSave = $('apSave');
  if (apSave) {
    apSave.addEventListener('click', function () {
      if (!alertEndpoint) { $('apMsg').textContent = 'Turn on alerts first.'; return; }
      var types = Array.prototype.map.call(document.querySelectorAll('#apTypes [data-type]:checked'), function (el) { return el.dataset.type; });
      var clubs = Array.prototype.map.call(document.querySelectorAll('#apClubs [data-club]:checked'), function (el) { return el.dataset.club; });
      if (!types.length) { $('apMsg').textContent = 'Choose at least one alert type.'; return; }
      $('apMsg').textContent = 'Saving…';
      db.rpc('set_push_preferences', { p_endpoint: alertEndpoint, p_clubs: clubs, p_alert_types: types }).then(function (r) {
        $('apMsg').textContent = r.error ? r.error.message : 'Alert preferences saved.';
      });
    });
  }

  // My data: a fan's own predictions/poll votes/comments/reports, found and
  // removed by the same per-device code used to submit them (never a name
  // or account), via fan_my_data / fan_delete_my_data.
  var myDataBtn = $('myDataBtn');
  if (myDataBtn) {
    myDataBtn.addEventListener('click', function () {
      $('myDataPanel').hidden = !$('myDataPanel').hidden;
    });
  }
  var myDataView = $('myDataView');
  if (myDataView) {
    myDataView.addEventListener('click', function () {
      $('myDataSummary').textContent = 'Loading…';
      db.rpc('fan_my_data', { p_voter_key: getVoterKey() }).then(function (r) {
        if (r.error) { $('myDataSummary').textContent = r.error.message; return; }
        var d = r.data || {};
        $('myDataSummary').innerHTML = '<p class="muted">' +
          (d.predictions || []).length + ' prediction(s) · ' + (d.poll_votes || []).length + ' poll vote(s) · ' +
          (d.comments || []).length + ' comment(s) · ' + (d.reports || []).length + ' report(s) on this device.</p>';
      });
    });
  }
  var myDataDelete = $('myDataDelete');
  if (myDataDelete) {
    myDataDelete.addEventListener('click', function () {
      var kinds = Array.prototype.map.call(document.querySelectorAll('#myDataKinds [data-kind]:checked'), function (el) { return el.dataset.kind; });
      if (!kinds.length) { $('myDataMsg').textContent = 'Choose at least one category to delete.'; return; }
      if (!confirm('Permanently delete this data from this device\'s history? This cannot be undone.')) return;
      db.rpc('fan_delete_my_data', { p_voter_key: getVoterKey(), p_kinds: kinds }).then(function (r) {
        if (r.error) { $('myDataMsg').textContent = r.error.message; return; }
        var d = r.data || {};
        $('myDataMsg').textContent = 'Deleted ' + (d.predictions || 0) + ' prediction(s), ' + (d.poll_votes || 0) + ' poll vote(s), ' +
          (d.comments || 0) + ' comment(s), ' + (d.reports || 0) + ' report(s).';
        $('myDataSummary').textContent = '';
      });
    });
  }

  var alertBtn = $('alertBtn');
  if (alertBtn) {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
      alertBtn.disabled = true;
      setAlertStatus('Alerts are not supported on this browser. On iPhone, add the app to your Home Screen first.');
    }
    alertBtn.addEventListener('click', function () {
      setAlertStatus('Turning on alerts…');
      Notification.requestPermission().then(function (perm) {
        if (perm !== 'granted') { setAlertStatus('Alerts are off. You can allow them in your browser settings.'); return; }
        return navigator.serviceWorker.register('sw.js').then(function (reg) {
          return navigator.serviceWorker.ready.then(function () {
            return reg.pushManager.getSubscription().then(function (sub) {
              return sub || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(cfg.vapidPublicKey) });
            });
          });
        }).then(function (sub) {
          var j = sub.toJSON();
          return db.from('push_subscriptions').insert([{ user_id: null, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth }]).then(function (res) {
            if (res.error && res.error.code !== '23505') throw res.error;
            setAlertStatus('Alerts are on for this device.');
            loadAlertPrefs(j.endpoint);
          });
        }).catch(function () { setAlertStatus('Could not turn on alerts. Please try again.'); });
      });
    });
  }

  // Load everything once, then keep it current.
  function refreshAll() {
    loadLive();
    loadMatches();
    loadTable();
    loadPredictionLeaderboard();
    loadTeams();
    loadPlayers();
    loadNews();
    loadPolls();
    loadCupCompetitions();
  }

  // Realtime: re-run the affected loader(s) whenever the data behind them
  // changes, so visitors see new scores and events without reloading.
  function subscribeLive() {
    var pending = {};
    function queue(fns) {
      fns.forEach(function (fn) { pending[fn.name || fn] = true; });
      clearTimeout(subscribeLive._t);
      subscribeLive._t = setTimeout(function () {
        if (pending.loadLive) loadLive();
        if (pending.loadMatches) loadMatches();
        if (pending.loadTable) loadTable();
        if (pending.loadPredictionLeaderboard) loadPredictionLeaderboard();
        pending = {};
      }, 400);
    }
    db.channel('public-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'matches' }, function () { queue([loadLive, loadMatches, loadTable, loadPredictionLeaderboard]); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'match_events' }, function () { queue([loadLive]); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'media_posts' }, function () { loadNews(); })
      .subscribe();
  }

  logEvent('app_open');
  refreshAll();
  subscribeLive();
  db.auth.onAuthStateChange(function () { favSyncedFor = null; syncServerFavorites(); });
  getPushEndpoint().then(function (endpoint) {
    if (endpoint) { setAlertStatus('Alerts are on for this device.'); loadAlertPrefs(endpoint); }
  });
})();
