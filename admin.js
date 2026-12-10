// Administration tools, shown after sign-in and based on the signed-in role.
// Super Admin: fixtures, results, news, player registration and approvals. Media Officer: news posts.
// There is no Club Manager role — player data is sourced from FIFA Connect and entered by the Super Admin.
(function () {
  var db = window.slfaDb;
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; }); }
  // Anchor every injected section before the fixed "Sign out" row (#signOutRow).
  // A plain `.btns` query would also match nested .btns divs these sections
  // render inside their own innerHTML, and insertBefore throws if the
  // reference node isn't a direct child of #signedIn, so this anchors by id instead.
  function box() {
    var b = $('roleTools');
    if (!b) { b = document.createElement('div'); b.id = 'roleTools'; $('signedIn').insertBefore(b, $('signOutRow')); }
    return b;
  }
  function devTabsBox() {
    var t = $('devTabs');
    if (!t) { t = document.createElement('div'); t.id = 'devTabs'; t.className = 'btns'; $('signedIn').insertBefore(t, $('signOutRow')); }
    return t;
  }
  function myDataBox() {
    var b = $('myDataTools');
    if (!b) { b = document.createElement('div'); b.id = 'myDataTools'; $('signedIn').insertBefore(b, $('signOutRow')); }
    return b;
  }
  // Shown to every signed-in staff account regardless of role: download my
  // own data (staff_my_data) and request account deletion
  // (staff_request_deletion), via privacy_requests for a Technical Director
  // to action. The one protected owner account instead gets a direct,
  // immediate self-delete (owner_delete_my_account) — staff_request_deletion
  // refuses that account by design, since there is no one else to approve it.
  var OWNER_EMAIL = 'koromaalhajiabu0@gmail.com';
  function renderMyData(p) {
    var isOwner = String(p.email || '').toLowerCase() === OWNER_EMAIL;
    myDataBox().innerHTML =
      '<h2 class="rt">My data</h2>' +
      '<div class="btns"><button class="small" id="mdDownload">Download my data</button>' +
      (isOwner ? '<button class="small danger" id="mdOwnerDelete">Delete my account permanently</button>'
                : '<button class="small danger" id="mdRequestDelete">Request account deletion</button>') +
      '</div><div class="status" id="mdMsg"></div>';
    $('mdDownload').addEventListener('click', function () {
      $('mdMsg').textContent = 'Preparing…';
      db.rpc('staff_my_data').then(function (r) {
        if (r.error) { $('mdMsg').textContent = r.error.message; return; }
        var blob = new Blob([JSON.stringify(r.data, null, 2)], { type: 'application/json' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a'); a.href = url; a.download = 'my-slfa-data.json'; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
        $('mdMsg').textContent = 'Downloaded.';
      });
    });
    var reqBtn = $('mdRequestDelete');
    if (reqBtn) {
      reqBtn.addEventListener('click', function () {
        var note = prompt('Optional note for this deletion request (kept on record):') || '';
        if (!confirm('Request deletion of your account? A Technical Director reviews this request.')) return;
        db.rpc('staff_request_deletion', { p_note: note || null }).then(function (r) {
          $('mdMsg').textContent = r.error ? r.error.message : 'Deletion request submitted.';
        });
      });
    }
    var ownerBtn = $('mdOwnerDelete');
    if (ownerBtn) {
      ownerBtn.addEventListener('click', function () {
        if (!confirm('This permanently deletes your account right now, with no review afterwards. Continue?')) return;
        if (!confirm('Are you absolutely sure? This cannot be undone.')) return;
        db.rpc('owner_delete_my_account').then(function (r) {
          if (r.error) { $('mdMsg').textContent = r.error.message; return; }
          db.auth.signOut().then(function () { location.reload(); });
        });
      });
    }
  }
  function msg(text) { var m = $('roleMsg'); if (m) m.textContent = text; }
  // Starting goalkeeper picker: lists a club's registered goalkeepers for the
  // kickoff GK selects, used to calculate clean sheets automatically.
  function loadGkOptions(teamName, selectId) {
    var sel = $(selectId); if (!sel) return;
    if (!teamName) { sel.innerHTML = '<option value="">No team</option>'; return; }
    db.from('league_clubs').select('id').ilike('club_name', teamName).maybeSingle().then(function (c) {
      if (!c.data) { sel.innerHTML = '<option value="">Club not found</option>'; return; }
      return db.from('club_squad').select('player_name').eq('club_id', c.data.id).eq('position', 'GK').eq('status', 'Active').order('player_name')
        .then(function (r) {
          var rows = r.data || [];
          sel.innerHTML = '<option value="">No goalkeeper selected</option>' + rows.map(function (x) {
            return '<option value="' + esc(x.player_name) + '">' + esc(x.player_name) + '</option>'; }).join('');
          if (!rows.length) sel.innerHTML = '<option value="">No goalkeeper registered for ' + esc(teamName) + '</option>';
        });
    });
  }
  function input(id, label, type, extra) {
    return '<label for="' + id + '">' + label + '</label><input id="' + id + '" type="' + (type || 'text') + '" ' + (extra || '') + '>';
  }

  // Shared audit-feed rendering: admin_audit_feed / developer_audit_feed /
  // admin_activity_audit_feed all return the same {at, area, actor, action,
  // summary, reason} shape as jsonb, so one renderer covers every caller.
  function renderAuditFeed(elId, rows) {
    var el = $(elId);
    if (!el) return;
    el.innerHTML = rows.length ? rows.slice(0, 150).map(function (e) {
      return '<div class="post"><strong>' + esc(e.area || '') + '</strong> <span class="muted">' + esc(fmtDate(e.at)) + '</span>' +
        '<div class="muted">' + esc(e.actor || 'Unknown') + ' · ' + esc(e.action || '') + '</div>' +
        '<div>' + esc(e.summary || '') + '</div>' +
        (e.reason ? '<div class="muted">Reason: ' + esc(e.reason) + '</div>' : '') + '</div>';
    }).join('') : '<p class="muted">No activity recorded in this period.</p>';
  }
  function fmtDate(d) { try { return new Date(d).toLocaleString(); } catch (e) { return d || ''; } }

  function currentUser() {
    return db.auth.getUser().then(function (u) {
      if (!u.data || !u.data.user) return null;
      return db.from('user_profiles').select('id, system_role, status, full_name, email, club_id').eq('id', u.data.user.id).maybeSingle()
        .then(function (r) { return r.data && String(r.data.status).toLowerCase() === 'active' ? r.data : null; });
    });
  }

  function render() {
    currentUser().then(function (p) {
      if (!p) {
        var old = $('roleTools'); if (old) old.remove();
        var oldTabs = $('devTabs'); if (oldTabs) oldTabs.remove();
        var oldMd = $('myDataTools'); if (oldMd) oldMd.remove();
        return;
      }
      var role = String(p.system_role).toUpperCase();
      if (role !== 'DEVELOPER') { var stray = $('devTabs'); if (stray) stray.remove(); }
      renderMyData(p);
      if (role === 'SUPER_ADMIN') return superAdmin(p);
      if (role === 'MEDIA_OFFICER') return mediaOfficer(p);
      if (role === 'REFEREE') return referee(p);
      if (role === 'TEAM_OFFICIAL') return teamOfficial(p);
      if (role === 'DISCIPLINARY_OFFICER') return disciplinaryOfficer(p);
      if (role === 'DEVELOPER') return developerHub(p);
      box().innerHTML = '';
    });
  }

  // Developer is the ultimate account: it can switch into any other role's tools
  // on top of its own account/league controls, without needing a separate sign-in.
  var devTab = 'account';
  function developerHub(p) {
    var tabs = devTabsBox();
    tabs.innerHTML = ['account','superadmin','referee','media','teamofficial','disciplinary'].map(function (key) {
      var label = { account: 'Account & roles', superadmin: 'Super Admin tools', referee: 'Referee tools', media: 'Media Officer tools', teamofficial: 'Team Official tools', disciplinary: 'Disciplinary tools' }[key];
      return '<button class="' + (devTab === key ? 'primary' : 'secondary') + '" data-devtab="' + key + '">' + label + '</button>';
    }).join('');
    tabs.querySelectorAll('[data-devtab]').forEach(function (b) {
      b.addEventListener('click', function () { devTab = b.dataset.devtab; developerHub(p); });
    });
    if (devTab === 'superadmin') return superAdmin(p);
    if (devTab === 'referee') return referee(p);
    if (devTab === 'media') return mediaOfficer(p);
    if (devTab === 'teamofficial') return teamOfficial(p);
    if (devTab === 'disciplinary') return disciplinaryOfficer(p);
    return developer(p);
  }

  // ---------- SUPER ADMIN ----------
  function superAdmin(p) {
    box().innerHTML =
      '<h2 class="rt">Add a fixture</h2>' +
      '<label for="fxHomeClub">Home club</label><select id="fxHomeClub"><option value="">Loading clubs…</option></select>' +
      '<label for="fxAwayClub">Away club</label><select id="fxAwayClub"><option value="">Loading clubs…</option></select>' +
      input('fxDate', 'Date and time', 'datetime-local') + input('fxVenue', 'Venue') +
      '<div class="btns"><button class="primary" id="fxSave">Add fixture</button></div>' +
      '<h2 class="rt">Enter a result</h2>' +
      '<label for="resMatch">Match</label><select id="resMatch"><option value="">Loading matches…</option></select>' +
      '<div class="scores"><input id="resHome" type="number" min="0" placeholder="Home"><span>–</span><input id="resAway" type="number" min="0" placeholder="Away"></div>' +
      '<div class="btns"><button class="primary" id="resSave">Record result</button></div>' +
      '<h2 class="rt">Live match</h2>' +
      '<label for="lvMatch">Match</label><select id="lvMatch"><option value="">Loading matches…</option></select>' +
      '<label for="lvGkHome">Home goalkeeper (kickoff)</label><select id="lvGkHome"><option value="">Choose a match first</option></select>' +
      '<label for="lvGkAway">Away goalkeeper (kickoff)</label><select id="lvGkAway"><option value="">Choose a match first</option></select>' +
      '<div class="btns"><button class="secondary" id="lvStart">Start match</button><button class="primary" id="lvEnd">End match</button></div>' +
      '<div id="lvPanel" class="hidden">' +
        '<label for="lvTeam">Team</label><select id="lvTeam"></select>' +
        input('lvPlayer', 'Player') + input('lvAssist', 'Assist (optional)') + input('lvOff', 'Player off (substitutions only)') +
        '<label for="lvType">Event</label><select id="lvType"><option value="goal">Goal</option><option value="yellow_card">Yellow card</option><option value="red_card">Red card</option><option value="substitution">Substitution</option></select>' +
        input('lvMinute', 'Minute', 'number', 'min="0" max="130"') +
        '<div class="btns"><button class="primary" id="lvAdd">Record event</button></div>' +
      '</div>' +
      '<div id="lvMotmBox" class="hidden">' +
        '<h2 class="rt">Man of the Match</h2>' +
        '<label for="lvMotm">Player</label><select id="lvMotm"><option value="">No Man of the Match</option></select>' +
        '<div class="btns"><button class="primary" id="lvMotmSave">Save</button></div>' +
      '</div>' +
      '<h2 class="rt">Assign a referee</h2>' +
      '<label for="asMatch">Match</label><select id="asMatch"><option value="">Loading…</option></select>' +
      '<label for="asRef">Referee</label><select id="asRef"><option value="">Loading referees…</option></select>' +
      '<div class="btns"><button class="primary" id="asSave">Assign</button></div>' +
      '<h2 class="rt">Final scores awaiting approval</h2><div id="pendingResults" class="muted">Loading…</div>' +
      '<h2 class="rt">Team sheets awaiting approval</h2><div id="teamSheetReview" class="muted">Loading…</div>' +
      '<h2 class="rt">Match operations alerts</h2><p class="muted">Deadline reminders and compliance alerts sent automatically to referees, team officials, commissioners and data operators (generated every 15 minutes). Unread alerts are listed below; Resend creates a fresh copy for the recipient.</p>' +
      '<div id="matchOpsList" class="muted">Loading…</div>' +
      leagueAdminBoxHtml() +
      competitionsBoxHtml() +
      '<h2 class="rt">Assign a role</h2><p class="muted">Referee, Media Officer, Team Official, Match Data Operator and Disciplinary Officer are assigned here. Changes apply immediately and are logged. A Team Official also needs a club, set below once the role is applied.</p>' +
      '<div id="opRoleList" class="muted">Loading accounts…</div>' +
      disciplinaryBoxHtml() +
      '<h2 class="rt">Match official applications</h2><p class="muted">Fans can apply to become a Match Official from the public sign-up form. Approving one assigns the Referee role immediately.</p>' +
      '<div id="roleAccessList" class="muted">Loading…</div>' +
      '<h2 class="rt">Platform broadcasts</h2><p class="muted">Send an in-app and push notification to every account of a chosen role, or to everyone.</p>' +
      input('bcTitle', 'Title') +
      '<label for="bcBody">Message</label><textarea id="bcBody" rows="3"></textarea>' +
      '<label for="bcAudience">Audience</label><select id="bcAudience"><option value="ALL">Everyone</option><option value="SUPER_ADMIN">Super Admin</option><option value="REFEREE">Referees</option><option value="MATCH_COMMISSIONER">Match Commissioners</option><option value="TEAM_OFFICIAL">Team Officials</option><option value="MATCH_DATA_OPERATOR">Match Data Operators</option><option value="MEDIA_OFFICER">Media Officers</option><option value="DISCIPLINARY_OFFICER">Disciplinary Officers</option></select>' +
      input('bcUrl', 'Link when tapped (optional, e.g. super-admin.html)') +
      '<div class="btns"><button class="primary" id="bcSave">Send broadcast</button></div>' +
      '<div id="bcHistory" class="muted">Loading…</div>' +
      '<h2 class="rt">Audit log</h2><p class="muted">Every account-status, role, league-pause and result-change action across the system, last 90 days.</p>' +
      '<div id="adminAuditLog" class="muted">Loading…</div>' +
      '<h2 class="rt">News awaiting approval</h2><div id="reviewList" class="muted">Loading…</div>' +
      '<h2 class="rt">Register a player</h2>' +
      '<label for="spClub">Club</label><select id="spClub"><option value="">Loading clubs…</option></select>' +
      input('spName', 'Full name') + input('spNin', 'National ID number') + input('spDob', 'Date of birth', 'date') +
      '<label for="spPos">Position</label><select id="spPos"><option value="GK">Goalkeeper</option><option value="DF">Defender</option><option value="MF">Midfielder</option><option value="FW">Forward</option></select>' +
      input('spJersey', 'Jersey number', 'number', 'min="1" max="99"') + input('spNat', 'Nationality') + input('spFifa', 'FIFA Connect ID (optional)') +
      '<div class="btns"><button class="primary" id="spSave">Register player</button></div>' +
      '<h2 class="rt">Bulk import players (FIFA Connect export)</h2>' +
      '<p class="muted">CSV columns (any order, by header name): league, club_name, player_name, player_nin, fifa_connect_id, date_of_birth (YYYY-MM-DD) are required; position (GK/DF/MF/FW), jersey_number, nationality, photo_url are optional. league and club_name must match an active competition and club already in this system (case-insensitive). A player already on file under the same FIFA Connect ID or National ID is updated, not duplicated. If any row has a problem the whole file is rejected and nothing is imported — fix it and try again.</p>' +
      '<label for="biFile">CSV file</label><input type="file" id="biFile" accept=".csv,text/csv">' +
      '<label for="biText">...or paste CSV text</label><textarea id="biText" rows="6" placeholder="league,club_name,player_name,player_nin,fifa_connect_id,date_of_birth,position,jersey_number,nationality,photo_url"></textarea>' +
      input('biSource', 'Source label (optional)', 'text', 'placeholder="e.g. FIFA Connect export, ' + new Date().toISOString().slice(0, 10) + '"') +
      '<div class="btns"><button class="secondary" id="biPreview">Preview import</button></div>' +
      '<div id="biPreview"></div>' +
      '<div class="btns hidden" id="biConfirmWrap"><button class="primary" id="biConfirm">Confirm import</button></div>' +
      '<div class="status" id="biMsg"></div>' +
      '<h2 class="rt">Player registrations awaiting approval</h2><div id="squadReview" class="muted">Loading…</div>' +
      '<div class="status" id="roleMsg"></div>';

    loadFixtureClubOptions();
    $('fxSave').addEventListener('click', function () {
      var h = $('fxHomeClub').value, a = $('fxAwayClub').value, d = $('fxDate').value, v = $('fxVenue').value.trim();
      if (!h || !a || !d) { msg('Choose both clubs and the date.'); return; }
      if (h === a) { msg('Home and away clubs must be different.'); return; }
      var homeName = $('fxHomeClub').selectedOptions[0].textContent, awayName = $('fxAwayClub').selectedOptions[0].textContent;
      db.from('seasons').select('id').eq('is_current', true).order('id', { ascending: false }).limit(1).maybeSingle().then(function (s) {
        return db.from('matches').insert([{
          home_team: homeName, away_team: awayName, home_club_id: h, away_club_id: a,
          match_date: new Date(d).toISOString(), venue: v || null, season_id: s.data ? s.data.id : null
        }]);
      }).then(function (r) {
        if (r.error) { msg(r.error.message); return; }
        msg('Fixture added.'); $('fxVenue').value = ''; loadMatchesForResult(); loadAssignOptions(); loadLiveOptions();
      });
    });

    loadMatchesForResult();
    loadTeamSheetReview();
    loadMatchOpsAlerts();
    loadOpRoles(p);
    wireDisciplinary();
    wireLeagueAdmin();
    wireCompetitions();
    loadRoleAccessRequests();
    wireBroadcast();
    loadAdminAuditLog();
    $('resSave').addEventListener('click', function () {
      var id = $('resMatch').value, h = parseInt($('resHome').value, 10), a = parseInt($('resAway').value, 10);
      if (!id || isNaN(h) || isNaN(a)) { msg('Choose a match and enter both scores.'); return; }
      db.rpc('record_match_result', { p_match_id: Number(id), p_home: h, p_away: a }).then(function (r) {
        if (r.error) { msg(r.error.message); return; }
        msg('Result recorded and the table updated.'); $('resHome').value = ''; $('resAway').value = ''; loadMatchesForResult();
      });
    });

    loadReview();
    loadSquadReview();
    loadSquadClubOptions();
    $('spSave').addEventListener('click', function () { registerPlayer(); });
    wireBulkImport();
    wireLive();
    loadAssignOptions();
    loadPendingResults();
    $('asSave').addEventListener('click', function () {
      var m = $('asMatch').value, r = $('asRef').value;
      if (!m || !r) { msg('Choose a match and a referee.'); return; }
      db.auth.getUser().then(function (u) {
        return db.from('match_referee_assignments').insert([{ match_id: Number(m), referee_user_id: r, assigned_by: u.data.user.id, official_role: 'MAIN', assignment_status: 'ACTIVE' }]);
      }).then(function (res) { msg(res.error ? res.error.message : 'Referee assigned.'); });
    });
  }

  function loadFixtureClubOptions() {
    db.from('league_clubs').select('id, club_name').eq('is_active', true).order('club_name').then(function (c) {
      var rows = c.data || [];
      var opts = rows.length ? rows.map(function (x) { return '<option value="' + esc(x.id) + '">' + esc(x.club_name) + '</option>'; }).join('') : '<option value="">No clubs yet</option>';
      $('fxHomeClub').innerHTML = '<option value="">Choose a club…</option>' + opts;
      $('fxAwayClub').innerHTML = '<option value="">Choose a club…</option>' + opts;
    });
  }

  // ---------- SUPER ADMIN: match operations alerts ----------
  // generate_match_ops_notifications() runs automatically on a 15-minute
  // cron job and fills match_ops_notifications; this is just the review
  // queue for alerts that are still unread, with a Resend action.
  function loadMatchOpsAlerts() {
    var el = $('matchOpsList');
    if (!el) return;
    db.rpc('list_match_ops_notifications_admin').then(function (r) {
      if (r.error) { el.innerHTML = '<p class="muted">' + esc(r.error.message) + '</p>'; return; }
      var rows = r.data || [];
      el.innerHTML = rows.length ? rows.map(function (n) {
        return '<div class="post"><strong>' + esc(n.title) + '</strong>' +
          '<div class="muted">' + esc(n.recipient_name || 'Unknown') + ' · ' + esc(n.recipient_role || '') + ' · ' +
          esc(n.home_team || '') + ' v ' + esc(n.away_team || '') + '</div>' +
          '<div>' + esc(n.body) + '</div>' +
          '<div class="btns"><button class="small" data-resend-notif="' + esc(n.id) + '">Resend</button></div></div>';
      }).join('') : '<p class="muted">No open match operations alerts.</p>';
      document.querySelectorAll('[data-resend-notif]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          btn.disabled = true;
          db.rpc('resend_match_ops_notification', { p_notification_id: btn.dataset.resendNotif }).then(function (res) {
            btn.disabled = false;
            if (res.error) { msg(res.error.message); return; }
            msg('Alert resent to the recipient.'); loadMatchOpsAlerts();
          });
        });
      });
    });
  }

  // ---------- SUPER ADMIN: Match Official applications ----------
  // Filled by the public sign-up form's "Apply to become a Match Official"
  // checkbox (capture_role_access_request, a database trigger on new
  // accounts) and reviewed here with review_role_access_request, which
  // assigns the Referee role itself on approval.
  function loadRoleAccessRequests() {
    var el = $('roleAccessList');
    if (!el) return;
    db.from('role_access_requests').select('id, requested_role, contact_name, contact_email, contact_phone, application_notes, status, created_at')
      .eq('status', 'pending').order('created_at', { ascending: true }).then(function (r) {
        if (r.error) { el.innerHTML = '<p class="muted">' + esc(r.error.message) + '</p>'; return; }
        var rows = r.data || [];
        el.innerHTML = rows.length ? rows.map(function (q) {
          return '<div class="post"><strong>' + esc(q.contact_name || q.contact_email) + '</strong> <span class="muted">applying for ' + esc(q.requested_role) + '</span>' +
            '<div class="muted">' + esc(q.contact_email) + (q.contact_phone ? ' · ' + esc(q.contact_phone) : '') + '</div>' +
            (q.application_notes ? '<div>' + esc(q.application_notes) + '</div>' : '') +
            '<div class="btns"><button class="small" data-role-req-approve="' + esc(q.id) + '">Approve</button>' +
            '<button class="small danger" data-role-req-reject="' + esc(q.id) + '">Reject</button></div></div>';
        }).join('') : '<p class="muted">No pending applications.</p>';
        document.querySelectorAll('[data-role-req-approve]').forEach(function (b) {
          b.addEventListener('click', function () {
            db.rpc('review_role_access_request', { p_request_id: b.dataset.roleReqApprove, p_decision: 'approved' }).then(function (res) {
              msg(res.error ? res.error.message : 'Application approved and the Referee role assigned.'); loadRoleAccessRequests();
            });
          });
        });
        document.querySelectorAll('[data-role-req-reject]').forEach(function (b) {
          b.addEventListener('click', function () {
            var note = prompt('Reason for rejecting (optional, kept on the record):') || '';
            db.rpc('review_role_access_request', { p_request_id: b.dataset.roleReqReject, p_decision: 'rejected', p_review_notes: note || null }).then(function (res) {
              msg(res.error ? res.error.message : 'Application rejected.'); loadRoleAccessRequests();
            });
          });
        });
      });
  }

  // ---------- SUPER ADMIN / DEVELOPER: platform broadcasts ----------
  function wireBroadcast() {
    loadBroadcastHistory();
    $('bcSave').addEventListener('click', function () {
      var title = $('bcTitle').value.trim(), body = $('bcBody').value.trim(), audience = $('bcAudience').value, url = $('bcUrl').value.trim();
      if (!title || !body) { msg('Enter a title and a message.'); return; }
      db.rpc('publish_platform_broadcast', { p_title: title, p_body: body, p_audience_role: audience, p_action_url: url || null }).then(function (r) {
        if (r.error) { msg(r.error.message); return; }
        msg('Broadcast sent to ' + (r.data.in_app_recipients || 0) + ' account(s).');
        $('bcTitle').value = ''; $('bcBody').value = ''; $('bcUrl').value = '';
        loadBroadcastHistory();
      });
    });
  }
  function loadBroadcastHistory() {
    db.rpc('get_platform_broadcast_history').then(function (r) {
      if (r.error) { $('bcHistory').innerHTML = '<p class="muted">' + esc(r.error.message) + '</p>'; return; }
      var rows = r.data || [];
      $('bcHistory').innerHTML = rows.length ? rows.map(function (b) {
        return '<div class="post"><strong>' + esc(b.title) + '</strong> <span class="muted">' + esc(b.audience_role) + ' · ' + esc(fmtDate(b.created_at)) + '</span>' +
          '<div>' + esc(b.body) + '</div>' +
          '<div class="muted">' + esc(b.recipient_count) + ' recipient(s), ' + esc(b.read_count) + ' read · push ' + esc(b.push_status) +
          (b.push_delivered_count ? ' (' + esc(b.push_delivered_count) + ' delivered)' : '') + '</div></div>';
      }).join('') : '<p class="muted">No broadcasts sent yet.</p>';
    });
  }

  // ---------- SUPER ADMIN: audit log ----------
  function loadAdminAuditLog() {
    Promise.all([
      db.rpc('admin_audit_feed', { p_days: 90, p_limit: 200 }),
      db.rpc('admin_activity_audit_feed', { p_days: 90, p_limit: 200 })
    ]).then(function (res) {
      if (res[0].error) { $('adminAuditLog').innerHTML = '<p class="muted">' + esc(res[0].error.message) + '</p>'; return; }
      var rows = (res[0].data || []).concat(res[1].error ? [] : (res[1].data || []));
      rows.sort(function (a, b) { return new Date(b.at) - new Date(a.at); });
      renderAuditFeed('adminAuditLog', rows);
    });
  }

  // ---------- SUPER ADMIN: assign operational roles ----------
  // The Developer/Technical Director can only appoint the Super Admin itself
  // (see set_user_role's rules); every other role is assigned here, by the
  // Super Admin, through the 2-argument set_user_role(p_user, p_role) call.
  var OP_ROLE_OPTIONS = [
    ['REFEREE', 'Match Official (Referee)'],
    ['MATCH_COMMISSIONER', 'Match Commissioner'],
    ['MEDIA_OFFICER', 'Media Officer'],
    ['TEAM_OFFICIAL', 'Team Official'],
    ['MATCH_DATA_OPERATOR', 'Match Data Operator'],
    ['DISCIPLINARY_OFFICER', 'Disciplinary Officer']
  ];
  function loadOpRoles(p) {
    Promise.all([
      db.from('user_profiles').select('id, full_name, email, system_role, official_title, status, club_id').order('email').limit(300),
      db.from('league_clubs').select('id, club_name').eq('is_active', true).order('club_name')
    ]).then(function (res) {
      var rows = (res[0].data || []).filter(function (u) {
        var r = String(u.system_role).toUpperCase();
        return u.id !== p.id && r !== 'SUPER_ADMIN' && r !== 'LEAGUE_ADMIN' && r !== 'DEVELOPER';
      });
      var clubs = res[1].data || [];
      var clubName = {}; clubs.forEach(function (c) { clubName[c.id] = c.club_name; });
      $('opRoleList').innerHTML = rows.length ? rows.map(function (u) {
        var role = String(u.system_role).toUpperCase();
        var isCommissioner = role === 'REFEREE' && String(u.official_title || '').toLowerCase() === 'match commissioner';
        var isTeamOfficial = role === 'TEAM_OFFICIAL';
        var active = String(u.status).toLowerCase() === 'active';
        var opts = OP_ROLE_OPTIONS.map(function (o) {
          var sel = o[0] === 'MATCH_COMMISSIONER' ? isCommissioner : (o[0] === role && !isCommissioner);
          return '<option value="' + o[0] + '"' + (sel ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
        }).join('');
        var clubOpts = isTeamOfficial ? '<option value="">Unassigned</option>' + clubs.map(function (c) {
          return '<option value="' + esc(c.id) + '"' + (u.club_id === c.id ? ' selected' : '') + '>' + esc(c.club_name) + '</option>'; }).join('') : '';
        return '<div class="post"><strong>' + esc(u.full_name || u.email) + '</strong>' +
          '<div class="muted">' + esc(u.email) + ' · ' + esc(role === 'NONE' ? 'No role yet' : (u.official_title || role)) + ' · ' + esc(u.status) +
          (isTeamOfficial ? ' · Club: ' + esc(clubName[u.club_id] || 'Unassigned') : '') + '</div>' +
          '<select data-oprole-for="' + esc(u.id) + '">' + opts + '</select>' +
          '<div class="btns"><button class="small" data-oprole-apply="' + esc(u.id) + '">Apply role</button>' +
          '<button class="small ' + (active ? 'danger' : '') + '" data-opstatus="' + esc(u.id) + '" data-opnext="' + (active ? 'Suspended' : 'Active') + '">' + (active ? 'Suspend' : 'Restore') + '</button></div>' +
          (isTeamOfficial ? '<label>Club</label><select data-opclub-for="' + esc(u.id) + '">' + clubOpts + '</select>' +
            '<div class="btns"><button class="small" data-opclub-apply="' + esc(u.id) + '">Set club</button></div>' : '') +
          '</div>';
      }).join('') : 'No accounts to manage yet.';

      document.querySelectorAll('[data-oprole-apply]').forEach(function (b) {
        b.addEventListener('click', function () {
          var id = b.dataset.oproleApply, role = document.querySelector('[data-oprole-for="' + id + '"]').value;
          db.rpc('set_user_role', { p_user: id, p_role: role }).then(function (res) {
            msg(res.error ? res.error.message : 'Role saved and logged.'); loadOpRoles(p);
          });
        });
      });
      document.querySelectorAll('[data-opstatus]').forEach(function (b) {
        b.addEventListener('click', function () {
          var next = b.dataset.opnext;
          var reason = prompt(next === 'Suspended' ? 'Reason for suspending (at least 5 characters, kept in the log):' : 'Reason for restoring (at least 5 characters, kept in the log):');
          if (reason == null) return;
          if (reason.trim().length < 5) { msg('Give a reason of at least 5 characters.'); return; }
          db.rpc('set_account_status', { p_user: b.dataset.opstatus, p_status: next, p_reason: reason.trim() }).then(function (res) {
            msg(res.error ? res.error.message : (next === 'Suspended' ? 'Account suspended and logged.' : 'Account restored and logged.'));
            loadOpRoles(p);
          });
        });
      });
      document.querySelectorAll('[data-opclub-apply]').forEach(function (b) {
        b.addEventListener('click', function () {
          var id = b.dataset.opclubApply, club = document.querySelector('[data-opclub-for="' + id + '"]').value;
          db.rpc('set_team_official_club', { p_user: id, p_club: club || null }).then(function (res) {
            msg(res.error ? res.error.message : 'Club assignment saved.'); loadOpRoles(p);
          });
        });
      });
    });
  }

  // Team sheets submitted by Team Officials, awaiting Super Admin review.
  // Approving one publishes it to match_lineups via review_match_team_sheet.
  function loadTeamSheetReview() {
    db.from('match_team_sheets').select('id, match_id, club_id, status, reference_code, submitted_at, head_coach_name, team_manager_name, starting_player_ids, substitute_player_ids')
      .eq('status', 'SUBMITTED').order('submitted_at', { ascending: true }).then(function (r) {
        var rows = r.data || [];
        if (!rows.length) { $('teamSheetReview').innerHTML = 'No team sheets waiting.'; return; }
        var matchIds = rows.map(function (x) { return x.match_id; });
        var clubIds = rows.map(function (x) { return x.club_id; });
        Promise.all([
          db.from('matches').select('id, home_team, away_team, match_date').in('id', matchIds),
          db.from('league_clubs').select('id, club_name').in('id', clubIds)
        ]).then(function (res) {
          var matches = {}; (res[0].data || []).forEach(function (m) { matches[m.id] = m; });
          var clubs = {}; (res[1].data || []).forEach(function (c) { clubs[c.id] = c.club_name; });
          $('teamSheetReview').innerHTML = rows.map(function (x) {
            var m = matches[x.match_id] || {};
            return '<div class="post"><strong>' + esc(clubs[x.club_id] || 'Unknown club') + '</strong> <span class="muted">Ref ' + esc(x.reference_code || '') + '</span>' +
              '<div class="muted">' + esc(m.home_team || '?') + ' v ' + esc(m.away_team || '?') + (m.match_date ? ' · ' + esc(new Date(m.match_date).toLocaleString()) : '') + '</div>' +
              '<div class="muted">' + (x.starting_player_ids || []).length + ' starters, ' + (x.substitute_player_ids || []).length + ' subs · Coach: ' + esc(x.head_coach_name || '—') + ' · Manager: ' + esc(x.team_manager_name || '—') + '</div>' +
              '<div class="btns"><button class="primary" data-ts-approve="' + x.id + '">Approve</button><button class="secondary" data-ts-return="' + x.id + '">Return</button></div></div>';
          }).join('');
          document.querySelectorAll('[data-ts-approve]').forEach(function (b) {
            b.addEventListener('click', function () {
              db.rpc('review_match_team_sheet', { p_sheet_id: Number(b.dataset.tsApprove), p_status: 'APPROVED' }).then(function (res) {
                msg(res.error ? res.error.message : 'Team sheet approved and published to the match lineup.'); loadTeamSheetReview();
              });
            });
          });
          document.querySelectorAll('[data-ts-return]').forEach(function (b) {
            b.addEventListener('click', function () {
              var note = prompt('Correction note for the Team Official (at least 5 characters, kept in the log):');
              if (note == null) return;
              if (note.trim().length < 5) { msg('Give a correction note of at least 5 characters.'); return; }
              db.rpc('review_match_team_sheet', { p_sheet_id: Number(b.dataset.tsReturn), p_status: 'RETURNED', p_review_notes: note.trim() }).then(function (res) {
                msg(res.error ? res.error.message : 'Returned to the Team Official.'); loadTeamSheetReview();
              });
            });
          });
        });
      });
  }

  function loadAssignOptions() {
    db.from('matches').select('id, home_team, away_team, match_date').order('match_date', { ascending: false }).limit(60).then(function (r) {
      $('asMatch').innerHTML = '<option value="">Choose a match…</option>' + (r.data || []).map(function (m) {
        return '<option value="' + esc(m.id) + '">' + esc(m.home_team) + ' v ' + esc(m.away_team) + '</option>'; }).join('');
    });
    db.from('user_profiles').select('id, full_name, email').eq('system_role', 'REFEREE').then(function (r) {
      $('asRef').innerHTML = '<option value="">Choose a referee…</option>' + (r.data || []).map(function (u) {
        return '<option value="' + esc(u.id) + '">' + esc(u.full_name || u.email) + '</option>'; }).join('') || '<option value="">No referees yet</option>';
    });
  }

  function loadPendingResults() {
    db.from('match_results').select('id, home_team, away_team, home_goals, away_goals, recorded_by').eq('status', 'PENDING').order('id', { ascending: true })
      .then(function (r) {
        var rows = r.data || [];
        $('pendingResults').innerHTML = rows.length ? rows.map(function (x) {
          return '<div class="post"><strong>' + esc(x.home_team) + ' ' + x.home_goals + ' – ' + x.away_goals + ' ' + esc(x.away_team) + '</strong>' +
            '<div class="btns"><button class="primary" data-approve="' + x.id + '">Approve</button><button class="secondary" data-reject="' + x.id + '">Reject</button></div></div>';
        }).join('') : 'No final scores waiting.';
        document.querySelectorAll('[data-approve]').forEach(function (b) {
          b.addEventListener('click', function () {
            db.rpc('approve_match_result', { p_result_id: Number(b.dataset.approve) }).then(function (res) {
              msg(res.error ? res.error.message : 'Approved. The table is updated.'); loadPendingResults(); loadMatchesForResult(); });
          });
        });
        document.querySelectorAll('[data-reject]').forEach(function (b) {
          b.addEventListener('click', function () {
            if (!confirm('Reject this score? The referee will need to send it again.')) return;
            db.from('match_results').delete().eq('id', Number(b.dataset.reject)).then(function (res) {
              msg(res.error ? res.error.message : 'Rejected.'); loadPendingResults(); });
          });
        });
      });
  }

  // Live match: start, record events, end (end saves the score to the table)
  var liveMatch = null;
  function wireLive() {
    loadLiveOptions();
    $('lvMatch').addEventListener('change', function () { liveMatch = null; loadLiveMatch(this.value); });
    $('lvStart').addEventListener('click', function () {
      var id = $('lvMatch').value; if (!id) { msg('Choose a match.'); return; }
      db.rpc('set_match_goalkeepers', { p_match_id: Number(id), p_home_gk: $('lvGkHome').value, p_away_gk: $('lvGkAway').value }).then(function () {
        return db.from('matches').update({ match_status: 'LIVE' }).eq('id', id);
      }).then(function (r) {
        msg(r.error ? r.error.message : 'Match is live.'); loadLiveMatch(id); loadLiveOptions();
      });
    });
    $('lvEnd').addEventListener('click', function () {
      var id = $('lvMatch').value; if (!id || !liveMatch) { msg('Choose a live match first.'); return; }
      var hg = svGoalsFor(liveMatch.home_team), ag = svGoalsFor(liveMatch.away_team);
      if (!confirm('End the match at ' + liveMatch.home_team + ' ' + hg + ' – ' + ag + ' ' + liveMatch.away_team + '? This saves the result to the table.')) return;
      db.rpc('record_match_result', { p_match_id: Number(id), p_home: hg, p_away: ag }).then(function (r) {
        if (r.error) { msg(r.error.message); return; }
        return db.from('matches').update({ match_status: 'FINISHED' }).eq('id', id).then(function () {
          msg('Match finished and the table updated.'); liveMatch = null; loadLiveOptions(); loadLiveMatch('');
        });
      });
    });
    $('lvAdd').addEventListener('click', function () {
      if (!liveMatch) { msg('Choose a live match.'); return; }
      var type = $('lvType').value, player = $('lvPlayer').value.trim(), minute = parseInt($('lvMinute').value, 10);
      if (!player || isNaN(minute)) { msg('Enter the player and the minute.'); return; }
      if (type === 'substitution' && !$('lvOff').value.trim()) { msg('Enter the player coming off.'); return; }
      db.auth.getUser().then(function (u) {
        return db.from('match_events').insert([{
          match_id: String($('lvMatch').value), event_type: type, team_name: $('lvTeam').value, player_name: player,
          assist_player_name: $('lvAssist').value.trim() || null, player_off_name: $('lvOff').value.trim() || null,
          minute: minute, recorded_by: u.data.user.id, recorded_at: new Date().toISOString(), published_at: new Date().toISOString()
        }]);
      }).then(function (r) {
        if (r.error) { msg(r.error.message); return; }
        msg('Recorded.'); ['lvPlayer','lvAssist','lvOff','lvMinute'].forEach(function (x) { $(x).value = ''; });
        loadLiveMatch($('lvMatch').value);
      });
    });
    $('lvMotmSave').addEventListener('click', function () {
      var id = $('lvMatch').value; if (!id) { msg('Choose a match.'); return; }
      var playerId = $('lvMotm').value || null;
      db.rpc('set_match_motm', { p_match_id: Number(id), p_player_id: playerId ? Number(playerId) : null }).then(function (res) {
        msg(res.error ? res.error.message : (playerId ? 'Man of the Match saved.' : 'Man of the Match cleared.'));
      });
    });
  }
  var liveEvents = [];
  // Named differently from the Referee section's goalsFor below: two function
  // declarations with the same name in this scope would silently collide
  // (the later one wins), which previously made "End match" here compute its
  // score from the Referee tools' events instead of this Live match's own.
  function svGoalsFor(team) { return liveEvents.filter(function (e) { return e.event_type === 'goal' && e.team_name === team; }).length; }
  function loadLiveOptions() {
    db.from('matches').select('id, home_team, away_team, match_status, match_date').order('match_date', { ascending: false }).limit(60)
      .then(function (r) {
        var rows = r.data || [];
        var cur = $('lvMatch').value;
        $('lvMatch').innerHTML = '<option value="">Choose a match…</option>' + rows.map(function (m) {
          var tag = m.match_status === 'LIVE' ? ' · LIVE' : '';
          return '<option value="' + esc(m.id) + '">' + esc(m.home_team) + ' v ' + esc(m.away_team) + tag + '</option>';
        }).join('');
        if (cur) $('lvMatch').value = cur;
      });
  }
  function loadLiveMatch(id) {
    if (!id) { $('lvPanel').classList.add('hidden'); return; }
    db.from('matches').select('id, home_team, away_team, match_status, motm_player_id').eq('id', id).maybeSingle().then(function (r) {
      liveMatch = r.data;
      if (!liveMatch) return;
      $('lvTeam').innerHTML = '<option>' + esc(liveMatch.home_team) + '</option><option>' + esc(liveMatch.away_team) + '</option>';
      $('lvPanel').classList.toggle('hidden', liveMatch.match_status !== 'LIVE');
      var finished = liveMatch.match_status === 'FT' || liveMatch.match_status === 'FINISHED';
      $('lvMotmBox').classList.toggle('hidden', !finished);
      if (finished) loadMotmBox('lvMotm', id, liveMatch.home_team, liveMatch.away_team, liveMatch.motm_player_id);
      if (liveMatch.match_status !== 'LIVE' && !finished) {
        loadGkOptions(liveMatch.home_team, 'lvGkHome'); loadGkOptions(liveMatch.away_team, 'lvGkAway');
      }
      db.from('match_events').select('event_type, team_name, player_name, minute').eq('match_id', String(id)).order('minute', { ascending: true })
        .then(function (e) { liveEvents = e.data || []; });
    });
  }

  function loadMatchesForResult() {
    db.from('matches').select('id, match_date, home_team, away_team, home_score').order('match_date', { ascending: false }).limit(60)
      .then(function (r) {
        var rows = r.data || [];
        $('resMatch').innerHTML = '<option value="">Choose a match…</option>' + rows.map(function (m) {
          return '<option value="' + esc(m.id) + '">' + esc(m.home_team) + ' v ' + esc(m.away_team) + (m.home_score != null ? ' (' + m.home_score + ' – ' + m.away_score + ')' : '') + '</option>';
        }).join('');
      });
  }

  function loadReview() {
    db.from('media_posts').select('id, title, category, body, created_by_name, submitted_at').eq('status', 'SUBMITTED').order('submitted_at', { ascending: true })
      .then(function (r) {
        var rows = r.data || [];
        $('reviewList').innerHTML = rows.length ? rows.map(function (p) {
          return '<div class="post"><div class="muted">' + esc(p.category) + ' · by ' + esc(p.created_by_name || 'Media Officer') + '</div>' +
            '<strong>' + esc(p.title) + '</strong><p>' + esc(p.body) + '</p>' +
            '<div class="btns"><button class="primary" data-pub="' + esc(p.id) + '">Publish</button><button class="secondary" data-ret="' + esc(p.id) + '">Return</button></div></div>';
        }).join('') : 'Nothing waiting for approval.';
        document.querySelectorAll('[data-pub]').forEach(function (b) { b.addEventListener('click', function () { decide(b.dataset.pub, 'PUBLISHED'); }); });
        document.querySelectorAll('[data-ret]').forEach(function (b) { b.addEventListener('click', function () { decide(b.dataset.ret, 'RETURNED'); }); });
      });
  }
  function decide(id, status) {
    var upd = { status: status };
    if (status === 'PUBLISHED') upd.published_at = new Date().toISOString();
    db.auth.getUser().then(function (u) {
      upd.reviewed_by = u.data.user.id; upd.reviewed_at = new Date().toISOString();
      return db.from('media_posts').update(upd).eq('id', id);
    }).then(function (r) {
      if (r.error) { msg(r.error.message); return; }
      msg(status === 'PUBLISHED' ? 'Published.' : 'Returned to the Media Officer.'); loadReview();
    });
  }

  // ---------- SUPER ADMIN: register players directly ----------
  // Club Manager accounts no longer exist — the Super Admin registers every player,
  // sourced from the SLFA's FIFA Connect records.
  function loadSquadClubOptions() {
    db.from('league_clubs').select('id, club_name').order('club_name').then(function (c) {
      var rows = c.data || [];
      $('spClub').innerHTML = rows.length
        ? rows.map(function (x) { return '<option value="' + esc(x.id) + '">' + esc(x.club_name) + '</option>'; }).join('')
        : '<option value="">No clubs yet</option>';
    });
  }
  function registerPlayer() {
    var club = $('spClub').value, name = $('spName').value.trim(), nin = $('spNin').value.trim(),
      dob = $('spDob').value, pos = $('spPos').value, jersey = $('spJersey').value.trim(),
      nat = $('spNat').value.trim(), fifa = $('spFifa').value.trim();
    if (!club) { msg('Choose a club.'); return; }
    if (!name || !nin || !dob) { msg('Enter the name, ID number and date of birth.'); return; }
    db.from('seasons').select('id').eq('is_current', true).order('id', { ascending: false }).limit(1).maybeSingle().then(function (s) {
      return db.from('club_squad').insert({
        player_name: name, player_nin: nin, date_of_birth: dob, position: pos,
        status: 'Active', registration_status: 'Approved', club_id: club, season_id: s.data ? s.data.id : null,
        jersey_number: jersey ? Number(jersey) : null, nationality: nat || null, fifa_connect_id: fifa || null
      });
    }).then(function (r) {
      if (r.error) { msg(r.error.message); return; }
      msg('Player registered.');
      ['spName', 'spNin', 'spDob', 'spJersey', 'spNat', 'spFifa'].forEach(function (x) { $(x).value = ''; });
    });
  }

  // ---------- SUPER ADMIN: bulk import players from a FIFA Connect CSV export ----------
  // Goes through the import_fifa_connect_players(p_rows, p_source_label) database
  // function rather than inserting into club_squad directly, so every import gets
  // the server's own checks: an active current season must be configured; league
  // and club names must match an active competition/club; a player already on file
  // under the same FIFA Connect ID or National ID is updated in place instead of
  // duplicated; a FIFA ID that already belongs to a different club this season is
  // rejected (a real transfer needs its own, separate process); and every import is
  // logged to player_import_batches. The whole call is one transaction: if any row
  // fails validation, nothing from that file is written.
  var biRows = null; // validated, import-ready rows from the last preview
  var VALID_POS = { GK: 1, DF: 1, MF: 1, FW: 1 };
  var REQUIRED_COLS = ['league', 'club_name', 'player_name', 'player_nin', 'fifa_connect_id', 'date_of_birth'];

  function parseCsvLine(line) {
    var out = [], cur = '', inQ = false;
    for (var i = 0; i < line.length; i++) {
      var c = line[i];
      if (inQ) {
        if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else { inQ = false; } }
        else cur += c;
      } else if (c === '"') { inQ = true; }
      else if (c === ',') { out.push(cur); cur = ''; }
      else cur += c;
    }
    out.push(cur);
    return out.map(function (s) { return s.trim(); });
  }
  function parseCsv(text) {
    var lines = text.replace(/\r\n/g, '\n').split('\n').filter(function (l) { return l.trim() !== ''; });
    if (!lines.length) return { header: [], rows: [] };
    var header = parseCsvLine(lines[0]).map(function (h) { return h.toLowerCase(); });
    var rows = lines.slice(1).map(function (l) {
      var cells = parseCsvLine(l), obj = {};
      header.forEach(function (h, i) { obj[h] = cells[i] !== undefined ? cells[i] : ''; });
      return obj;
    });
    return { header: header, rows: rows };
  }

  function wireBulkImport() {
    $('biFile').addEventListener('change', function () {
      var f = $('biFile').files[0];
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () { $('biText').value = String(reader.result || ''); };
      reader.readAsText(f);
    });
    $('biPreview').addEventListener('click', buildBulkPreview);
    $('biConfirm').addEventListener('click', runBulkImport);
  }

  function buildBulkPreview() {
    var text = $('biText').value;
    if (!text.trim()) { $('biMsg').textContent = 'Paste CSV text or choose a file first.'; return; }
    var parsed = parseCsv(text);
    var missingCols = REQUIRED_COLS.filter(function (c) { return parsed.header.indexOf(c) === -1; });
    if (missingCols.length) {
      $('biMsg').textContent = 'Missing required column(s): ' + missingCols.join(', ') + '.';
      $('biPreview').innerHTML = ''; $('biConfirmWrap').classList.add('hidden'); biRows = null;
      return;
    }
    if (!parsed.rows.length) { $('biMsg').textContent = 'The file has a header row but no player rows.'; return; }
    if (parsed.rows.length > 5000) { $('biMsg').textContent = 'Import limit is 5,000 player records per batch (this file has ' + parsed.rows.length + ').'; return; }
    $('biMsg').textContent = 'Checking against this season’s leagues and clubs…';
    Promise.all([
      db.from('seasons').select('id').eq('is_current', true).order('id', { ascending: false }).limit(1),
      db.from('leagues').select('id, name').eq('is_active', true),
      db.from('league_clubs').select('id, club_name, league_id')
    ]).then(function (res) {
      var seasonRes = res[0], leaguesRes = res[1], clubsRes = res[2];
      if (!seasonRes.data || !seasonRes.data.length) {
        $('biMsg').textContent = 'No current season is configured. Set the current season before importing players.';
        $('biPreview').innerHTML = ''; $('biConfirmWrap').classList.add('hidden'); biRows = null;
        return;
      }
      var leagueIdByName = {};
      (leaguesRes.data || []).forEach(function (l) { leagueIdByName[String(l.name).trim().toLowerCase()] = l.id; });
      var clubsByLeague = {}; // leagueId -> { clubNameLower: true }
      (clubsRes.data || []).forEach(function (c) {
        var key = c.league_id;
        if (!clubsByLeague[key]) clubsByLeague[key] = {};
        clubsByLeague[key][String(c.club_name).trim().toLowerCase()] = true;
      });

      var ok = [], errors = [];
      parsed.rows.forEach(function (r, idx) {
        var rowNum = idx + 2; // account for header row, 1-indexed
        var leagueName = String(r.league || '').trim();
        var clubName = String(r.club_name || '').trim();
        var dob = r.date_of_birth || '';
        var pos = String(r.position || '').trim().toUpperCase();
        if (!leagueName || !clubName || !r.player_name || !r.player_nin || !r.fifa_connect_id) {
          errors.push({ row: rowNum, reason: 'league, club_name, player_name, player_nin and fifa_connect_id are all required' }); return;
        }
        var leagueId = leagueIdByName[leagueName.toLowerCase()];
        if (!leagueId) { errors.push({ row: rowNum, reason: 'league "' + leagueName + '" is not an active competition in this system' }); return; }
        if (!(clubsByLeague[leagueId] && clubsByLeague[leagueId][clubName.toLowerCase()])) {
          errors.push({ row: rowNum, reason: 'club "' + clubName + '" was not found under "' + leagueName + '"' }); return;
        }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) { errors.push({ row: rowNum, reason: 'date_of_birth must be YYYY-MM-DD' }); return; }
        if (pos && !VALID_POS[pos]) { errors.push({ row: rowNum, reason: 'position must be GK, DF, MF or FW' }); return; }
        var jersey = r.jersey_number ? parseInt(r.jersey_number, 10) : null;
        if (r.jersey_number && (isNaN(jersey) || jersey < 1 || jersey > 99)) { errors.push({ row: rowNum, reason: 'jersey_number must be 1-99' }); return; }
        ok.push({
          league: leagueName, club: clubName, player_name: r.player_name, player_nin: r.player_nin,
          fifa_connect_id: r.fifa_connect_id, date_of_birth: dob, position: pos || null, jersey_number: jersey,
          nationality: r.nationality || null, photo_url: r.photo_url || null
        });
      });
      biRows = errors.length ? null : ok; // all-or-nothing: the server rejects the whole file on any bad row
      var html = errors.length
        ? '<div class="muted">' + errors.length + ' row(s) have problems. The server import is all-or-nothing, so fix every row below before importing.</div>'
        : '<div class="muted">' + ok.length + ' row(s) ready to import.</div>';
      if (errors.length) {
        html += errors.slice(0, 25).map(function (e) { return '<div class="muted">Row ' + e.row + ': ' + esc(e.reason) + '</div>'; }).join('');
        if (errors.length > 25) html += '<div class="muted">…and ' + (errors.length - 25) + ' more.</div>';
      }
      $('biPreview').innerHTML = html;
      $('biConfirm').textContent = 'Confirm import (' + ok.length + ' player' + (ok.length === 1 ? '' : 's') + ')';
      $('biConfirmWrap').classList.toggle('hidden', !biRows || !biRows.length);
      $('biMsg').textContent = '';
    });
  }

  function runBulkImport() {
    if (!biRows || !biRows.length) return;
    $('biMsg').textContent = 'Importing… this may take a moment for a large file.';
    $('biConfirm').disabled = true;
    var sourceLabel = $('biSource').value.trim() || 'FIFA Connect export';
    db.rpc('import_fifa_connect_players', { p_rows: biRows, p_source_label: sourceLabel }).then(function (r) {
      $('biConfirm').disabled = false;
      if (r.error) { $('biMsg').textContent = r.error.message; return; }
      var d = r.data || {};
      $('biMsg').textContent = (d.inserted || 0) + ' new player(s), ' + (d.updated || 0) + ' updated, across ' +
        (d.competitions || 0) + ' competition(s) — ' + (d.rows_processed || biRows.length) + ' row(s) processed.';
      biRows = null; $('biConfirmWrap').classList.add('hidden'); $('biText').value = ''; $('biPreview').innerHTML = ''; $('biFile').value = ''; $('biSource').value = '';
      loadSquadReview();
    });
  }

  // ---------- SUPER ADMIN: player registrations (legacy pending rows) ----------
  function loadSquadReview() {
    db.from('club_squad').select('id, player_name, player_nin, position, club_id, date_of_birth').eq('registration_status', 'Pending').order('created_at', { ascending: true })
      .then(function (r) {
        var rows = r.data || [];
        if (!rows.length) { $('squadReview').innerHTML = 'No players waiting.'; return; }
        db.from('league_clubs').select('id, club_name').then(function (c) {
          var names = {}; (c.data || []).forEach(function (k) { names[k.id] = k.club_name; });
          $('squadReview').innerHTML = rows.map(function (x) {
            return '<div class="post"><strong>' + esc(x.player_name) + '</strong> <span class="muted">' + esc(x.position) + '</span>' +
              '<div class="muted">' + esc(names[x.club_id] || 'Unknown club') + ' · ID ' + esc(x.player_nin) + ' · born ' + esc(x.date_of_birth) + '</div>' +
              '<div class="btns"><button class="primary" data-sq="' + esc(x.id) + '" data-to="Approved">Approve</button><button class="secondary" data-sq="' + esc(x.id) + '" data-to="Rejected">Reject</button></div></div>';
          }).join('');
          document.querySelectorAll('[data-sq]').forEach(function (b) {
            b.addEventListener('click', function () {
              db.from('club_squad').update({ registration_status: b.dataset.to }).eq('id', b.dataset.sq).then(function (res) {
                msg(res.error ? res.error.message : (b.dataset.to === 'Approved' ? 'Player approved.' : 'Player rejected.')); loadSquadReview();
              });
            });
          });
        });
      });
  }

  // ---------- TECHNICAL DIRECTOR: appoint the Super Admin ----------
  // The Developer/Technical Director account manages only the single Super
  // Admin / League Administrator position (appoint, suspend, restore) — the
  // database's set_user_role/set_account_status functions only let a
  // DEVELOPER caller touch that one role. Operational roles (Referee, Media
  // Officer, Team Official, Match Data Operator, Disciplinary Officer) are
  // assigned by the Super Admin in their own panel, below under "Assign a role".
  function developer(p) {
    box().innerHTML =
      '<h2 class="rt">League status</h2><div id="leagueState" class="muted">Checking…</div>' +
      '<div class="btns"><button class="secondary" id="pauseBtn">Freeze league</button><button class="primary" id="resumeBtn">Resume league</button></div>' +
      '<h2 class="rt">Super Admin appointment</h2><p class="muted">Appoint the single Super Admin / League Administrator, or suspend/restore that account. Each change needs a reason and is logged.</p>' +
      '<div id="roleList" class="muted">Loading accounts…</div>' +
      '<h2 class="rt">Recent role changes</h2><div id="roleLog" class="muted">Loading…</div>' +
      '<h2 class="rt">Audit trail</h2><p class="muted">Every account-status, role, league-pause and result-change action across the system, last 90 days.</p>' +
      '<div id="devAuditLog" class="muted">Loading…</div>' +
      '<div class="status" id="roleMsg"></div>';

    loadLeagueState(); loadAccountsDev(p); loadRoleLog(); loadDevAuditLog();

    $('pauseBtn').addEventListener('click', function () { setPause(true); });
    $('resumeBtn').addEventListener('click', function () { setPause(false); });
  }

  function loadDevAuditLog() {
    db.rpc('developer_audit_feed', { p_days: 90, p_limit: 300 }).then(function (r) {
      if (r.error) { $('devAuditLog').innerHTML = '<p class="muted">' + esc(r.error.message) + '</p>'; return; }
      renderAuditFeed('devAuditLog', r.data || []);
    });
  }

  function loadLeagueState() {
    db.from('system_pause').select('paused, reason, changed_at').eq('id', 1).maybeSingle().then(function (r) {
      var st = r.data || { paused: false };
      $('leagueState').innerHTML = st.paused
        ? '<strong class="danger-text">Frozen.</strong> The league is paused. Results and fixtures cannot change.' + (st.reason ? '<br><small>Reason: ' + esc(st.reason) + '</small>' : '')
        : '<strong class="accent-text">Live.</strong> The league is running normally.';
    });
  }
  function setPause(pause) {
    var reason = prompt(pause ? 'Reason for freezing the league (at least 5 characters, kept in the log):' : 'Reason for resuming the league (at least 5 characters, kept in the log):');
    if (reason == null) return;
    if (reason.trim().length < 5) { msg('Give a reason of at least 5 characters.'); return; }
    db.rpc('set_system_pause', { p_paused: pause, p_reason: reason.trim() }).then(function (res) {
      msg(res.error ? res.error.message : (pause ? 'League frozen and logged.' : 'League resumed and logged.'));
      loadLeagueState(); loadRoleLog();
    });
  }

  function loadAccountsDev(p) {
    db.from('user_profiles').select('id, full_name, email, system_role, status, club_id').order('email').limit(300).then(function (r) {
      var rows = r.data || [];
      $('roleList').innerHTML = rows.length ? rows.map(function (u) {
        var isMe = u.id === p.id;
        var role = String(u.system_role).toUpperCase();
        var isDev = role === 'DEVELOPER';
        var isSuperAdmin = role === 'SUPER_ADMIN' || role === 'LEAGUE_ADMIN';
        var active = String(u.status).toLowerCase() === 'active';
        var actions = '';
        if (!isDev && !isMe) {
          actions = isSuperAdmin
            ? '<div class="btns"><button class="small ' + (active ? 'danger' : '') + '" data-status="' + esc(u.id) + '" data-next="' + (active ? 'Suspended' : 'Active') + '">' + (active ? 'Suspend' : 'Restore') + '</button>' +
              '<button class="small danger" data-delete-account="' + esc(u.id) + '">Delete account</button></div>'
            : '<div class="btns"><button class="small" data-appoint="' + esc(u.id) + '">Appoint as Super Admin</button></div>';
        }
        return '<div class="post"><strong>' + esc(u.full_name || u.email) + (isMe ? ' <span class="muted">(you)</span>' : '') + '</strong>' +
          '<div class="muted">' + esc(u.email) + ' · ' + esc(isDev ? 'Technical Director' : (isSuperAdmin ? 'Super Admin / League Administrator' : role)) + ' · ' + esc(u.status) + '</div>' +
          actions + '</div>';
      }).join('') : 'No accounts yet.';

      document.querySelectorAll('[data-appoint]').forEach(function (b) {
        b.addEventListener('click', function () {
          var id = b.dataset.appoint;
          var reason = prompt('Reason for appointing this account as Super Admin (at least 5 characters, kept in the log):');
          if (reason == null) return;
          if (reason.trim().length < 5) { msg('Give a reason of at least 5 characters.'); return; }
          if (!confirm('Only one Super Admin / League Administrator is permitted at a time. Continue?')) return;
          db.rpc('set_user_role', { p_user: id, p_role: 'SUPER_ADMIN', p_reason: reason.trim() }).then(function (res) {
            msg(res.error ? res.error.message : 'Appointed as Super Admin and logged.'); loadAccountsDev(p); loadRoleLog();
          });
        });
      });
      document.querySelectorAll('[data-delete-account]').forEach(function (b) {
        b.addEventListener('click', function () {
          if (!confirm('Permanently delete this Super Admin / League Administrator account? This cannot be undone.')) return;
          if (!confirm('Are you absolutely sure? The account and its sign-in are removed immediately.')) return;
          db.rpc('delete_user_account', { p_user: b.dataset.deleteAccount }).then(function (res) {
            msg(res.error ? res.error.message : res.data); loadAccountsDev(p); loadRoleLog();
          });
        });
      });
      document.querySelectorAll('[data-status]').forEach(function (b) {
        b.addEventListener('click', function () {
          var next = b.dataset.next;
          var reason = prompt(next === 'Suspended' ? 'Reason for suspending (at least 5 characters, kept in the log):' : 'Reason for restoring (at least 5 characters, kept in the log):');
          if (reason == null) return;
          if (reason.trim().length < 5) { msg('Give a reason of at least 5 characters.'); return; }
          db.rpc('set_account_status', { p_user: b.dataset.status, p_status: next, p_reason: reason.trim() }).then(function (res) {
            msg(res.error ? res.error.message : (next === 'Suspended' ? 'Account suspended and logged.' : 'Account restored and logged.'));
            loadAccountsDev(p);
          });
        });
      });
    });
  }

  function loadRoleLog() {
    db.from('role_change_log').select('user_email, previous_role, new_role, reason, changed_at').order('changed_at', { ascending: false }).limit(10).then(function (r) {
      var rows = r.data || [];
      $('roleLog').innerHTML = rows.length ? rows.map(function (x) {
        return '<div class="ev"><span class="etxt">' + esc(x.user_email) + ': ' + esc(x.previous_role || '—') + ' → ' + esc(x.new_role) + '<small>' + esc(x.reason) + '</small></span></div>';
      }).join('') : 'No role changes yet.';
    });
  }

  // ---------- REFEREE ----------
  var refEvents = [];
  function referee(p) {
    var isDev = String(p.system_role).toUpperCase() === 'DEVELOPER';
    box().innerHTML =
      '<h2 class="rt">' + (isDev ? 'All matches' : 'My matches') + '</h2>' +
      '<label for="rfMatch">Match</label><select id="rfMatch"><option value="">Loading matches…</option></select>' +
      '<label for="rfGkHome">Home goalkeeper (kickoff)</label><select id="rfGkHome"><option value="">Choose a match first</option></select>' +
      '<label for="rfGkAway">Away goalkeeper (kickoff)</label><select id="rfGkAway"><option value="">Choose a match first</option></select>' +
      '<div class="scores"><span id="rfScore" class="score-big">0 – 0</span></div>' +
      '<div class="btns"><button class="secondary" id="rfStart">Start match</button><button class="primary" id="rfEnd">End and submit score</button></div>' +
      '<h2 class="rt">Events so far</h2><div id="rfEvents" class="muted">No events yet.</div>' +
      '<div id="rfPanel" class="hidden">' +
        '<label for="rfTeam">Team</label><select id="rfTeam"></select>' +
        input('rfPlayer', 'Player') + input('rfAssist', 'Assist (optional)') + input('rfOff', 'Player off (substitutions only)') +
        '<label for="rfType">Event</label><select id="rfType"><option value="goal">Goal</option><option value="yellow_card">Yellow card</option><option value="red_card">Red card</option><option value="substitution">Substitution</option></select>' +
        input('rfMinute', 'Minute', 'number', 'min="0" max="130"') +
        '<div class="btns"><button class="primary" id="rfAdd">Record event</button></div>' +
      '</div>' +
      '<div id="rfMotmBox" class="hidden">' +
        '<h2 class="rt">Man of the Match</h2>' +
        '<label for="rfMotm">Player</label><select id="rfMotm"><option value="">No Man of the Match</option></select>' +
        '<div class="btns"><button class="primary" id="rfMotmSave">Save</button></div>' +
      '</div>' +
      '<div class="status" id="roleMsg"></div>';

    (isDev
      ? db.from('matches').select('id, home_team, away_team, match_status, match_date').order('match_date', { ascending: true }).then(function (r) { return { data: (r.data || []).map(function (m) { return m.id; }), matches: r.data }; })
      : db.auth.getUser().then(function (u) {
          return db.from('match_referee_assignments').select('match_id').eq('referee_user_id', u.data.user.id).eq('assignment_status', 'ACTIVE').eq('official_role', 'MAIN');
        })
    ).then(function (a) {
      var ids = (a.data || []).map(function (x) { return isDev ? x : x.match_id; });
      if (!ids.length) { $('rfMatch').innerHTML = '<option value="">' + (isDev ? 'No matches yet' : 'No matches assigned to you yet') + '</option>'; return; }
      return db.from('matches').select('id, home_team, away_team, match_status, match_date').in('id', ids).order('match_date', { ascending: true })
        .then(function (r) {
          $('rfMatch').innerHTML = '<option value="">Choose a match…</option>' + (r.data || []).map(function (m) {
            return '<option value="' + esc(m.id) + '">' + esc(m.home_team) + ' v ' + esc(m.away_team) + (m.match_status === 'LIVE' ? ' · LIVE' : '') + '</option>'; }).join('');
        });
    });

    $('rfMatch').addEventListener('change', function () { loadRefMatch(this.value); });
    $('rfStart').addEventListener('click', function () {
      var id = $('rfMatch').value; if (!id) { msg('Choose a match.'); return; }
      db.rpc('set_match_goalkeepers', { p_match_id: Number(id), p_home_gk: $('rfGkHome').value, p_away_gk: $('rfGkAway').value }).then(function () {
        return db.from('matches').update({ match_status: 'LIVE' }).eq('id', id);
      }).then(function (r) {
        msg(r.error ? r.error.message : 'Match is live.'); loadRefMatch(id); });
    });
    $('rfEnd').addEventListener('click', function () {
      var id = $('rfMatch').value; if (!id) { msg('Choose a match.'); return; }
      db.from('matches').select('id, home_team, away_team').eq('id', id).maybeSingle().then(function (r) {
        var m = r.data; var hg = goalsFor(m.home_team), ag = goalsFor(m.away_team);
        if (!confirm('Submit the final score: ' + m.home_team + ' ' + hg + ' – ' + ag + ' ' + m.away_team + '? This publishes it immediately as the official result.')) return;
        db.rpc('referee_submit_match_result', { p_match_id: Number(id), p_home_goals: hg, p_away_goals: ag }).then(function (res) {
          if (res.error) { msg(res.error.message); return; }
          msg('Final score published. The table and stats have updated.'); loadRefMatch(id);
        });
      });
    });
    $('rfAdd').addEventListener('click', function () {
      var id = $('rfMatch').value; if (!id) { msg('Choose a match.'); return; }
      var type = $('rfType').value, player = $('rfPlayer').value.trim(), minute = parseInt($('rfMinute').value, 10);
      if (!player || isNaN(minute)) { msg('Enter the player and the minute.'); return; }
      if (type === 'substitution' && !$('rfOff').value.trim()) { msg('Enter the player coming off.'); return; }
      db.auth.getUser().then(function (u) {
        return db.from('match_events').insert([{ match_id: String(id), event_type: type, team_name: $('rfTeam').value, player_name: player,
          assist_player_name: $('rfAssist').value.trim() || null, player_off_name: $('rfOff').value.trim() || null, minute: minute,
          recorded_by: u.data.user.id, recorded_at: new Date().toISOString(), published_at: new Date().toISOString() }]);
      }).then(function (res) {
        if (res.error) { msg(res.error.message); return; }
        msg('Recorded.'); ['rfPlayer','rfAssist','rfOff','rfMinute'].forEach(function (x) { $(x).value = ''; });
        loadRefMatch(id);
      });
    });
    $('rfMotmSave').addEventListener('click', function () {
      var id = $('rfMatch').value; if (!id) { msg('Choose a match.'); return; }
      var playerId = $('rfMotm').value || null;
      db.rpc('set_match_motm', { p_match_id: Number(id), p_player_id: playerId ? Number(playerId) : null }).then(function (res) {
        msg(res.error ? res.error.message : (playerId ? 'Man of the Match saved.' : 'Man of the Match cleared.'));
      });
    });
  }
  // Shown once a match has a final score, for the main referee or a Super
  // Admin to pick (or clear) the Man of the Match from either club's squad.
  function loadMotmBox(selectId, matchId, homeTeam, awayTeam, currentId) {
    var sel = $(selectId); if (!sel) return;
    db.from('league_clubs').select('id, club_name').in('club_name', [homeTeam, awayTeam]).then(function (r) {
      var clubIds = (r.data || []).map(function (c) { return c.id; });
      var clubName = {}; (r.data || []).forEach(function (c) { clubName[c.id] = c.club_name; });
      if (!clubIds.length) return;
      return db.from('club_squad').select('id, player_name, jersey_number, club_id').in('club_id', clubIds).eq('status', 'Active').order('player_name').then(function (sq) {
        var rows = sq.data || [];
        if (!sel) return;
        var groups = {};
        rows.forEach(function (pl) {
          var key = clubName[pl.club_id] || '';
          (groups[key] = groups[key] || []).push(pl);
        });
        sel.innerHTML = '<option value="">No Man of the Match</option>' + [homeTeam, awayTeam].map(function (team) {
          return (groups[team] || []).length ? '<optgroup label="' + esc(team) + '">' + groups[team].map(function (pl) {
            return '<option value="' + esc(pl.id) + '">' + esc(pl.player_name) + (pl.jersey_number ? ' (#' + esc(pl.jersey_number) + ')' : '') + '</option>';
          }).join('') + '</optgroup>' : '';
        }).join('');
        sel.value = currentId ? String(currentId) : '';
      });
    });
  }
  function goalsFor(team) { return refEvents.filter(function (e) { return e.event_type === 'goal' && e.team_name === team; }).length; }
  function loadRefMatch(id) {
    if (!id) { $('rfPanel').classList.add('hidden'); return; }
    db.from('matches').select('id, home_team, away_team, match_status, motm_player_id').eq('id', id).maybeSingle().then(function (r) {
      var m = r.data; if (!m) return;
      $('rfTeam').innerHTML = '<option>' + esc(m.home_team) + '</option><option>' + esc(m.away_team) + '</option>';
      $('rfPanel').classList.toggle('hidden', m.match_status !== 'LIVE');
      var finished = m.match_status === 'FT' || m.match_status === 'FINISHED';
      $('rfMotmBox').classList.toggle('hidden', !finished);
      if (finished) loadMotmBox('rfMotm', id, m.home_team, m.away_team, m.motm_player_id);
      if (m.match_status !== 'LIVE' && !finished) {
        loadGkOptions(m.home_team, 'rfGkHome'); loadGkOptions(m.away_team, 'rfGkAway');
      }
      db.from('match_events').select('id, event_type, team_name, player_name, player_off_name, minute').eq('match_id', String(id)).order('minute', { ascending: true }).then(function (e) {
        refEvents = e.data || [];
        $('rfScore').textContent = goalsFor(m.home_team) + ' – ' + goalsFor(m.away_team);
        $('rfEvents').innerHTML = refEvents.length ? refEvents.map(function (ev) {
          var label = ev.event_type === 'substitution' ? ev.player_name + ' on, ' + (ev.player_off_name || '') + ' off' : ev.player_name;
          return '<div class="ev"><span class="min">' + esc(ev.minute) + "'</span><span class=\"etxt\">" + esc(String(ev.event_type).replace('_',' ')) + ': ' + esc(label) +
            '<small>' + esc(ev.team_name || '') + '</small></span><button class="small danger" data-rev="' + ev.id + '">Reverse</button></div>';
        }).join('') : 'No events yet.';
        document.querySelectorAll('[data-rev]').forEach(function (b) {
          b.addEventListener('click', function () {
            var reason = prompt('Why is this being reversed? For example: goal disallowed for offside. Kept in the log.');
            if (reason == null) return;
            if (reason.trim().length < 5) { msg('Give a reason of at least 5 characters.'); return; }
            db.rpc('reverse_match_event', { p_event_id: Number(b.dataset.rev), p_reason: reason.trim() }).then(function (res) {
              msg(res.error ? res.error.message : 'Reversed and logged. The score is updated.'); loadRefMatch(id);
            });
          });
        });
      });
    });
  }

  // ---------- MEDIA OFFICER ----------
  function mediaOfficer(p) {
    box().innerHTML =
      '<h2 class="rt">New news post</h2>' +
      '<label for="npCat">Category</label><select id="npCat"><option>News</option><option>Match report</option><option>Announcement</option></select>' +
      input('npTitle', 'Title') +
      '<label for="npBody">Story</label><textarea id="npBody" rows="5"></textarea>' +
      input('npImage', 'Photo link (optional)', 'url') + input('npVideo', 'Video link (optional)', 'url') +
      '<div class="btns"><button class="secondary" id="npDraft">Save draft</button><button class="secondary" id="npSubmit">Submit for approval</button><button class="primary" id="npPublish">Publish now</button></div>' +
      '<h2 class="rt">My posts</h2><div id="myPosts" class="muted">Loading…</div>' +
      '<div class="status" id="roleMsg"></div>';

    function save(status) {
      var t = $('npTitle').value.trim();
      if (!t) { msg('Give the post a title.'); return; }
      db.auth.getUser().then(function (u) {
        return db.from('media_posts').insert([{
          category: $('npCat').value, title: t, body: $('npBody').value.trim(),
          image_url: $('npImage').value.trim() || null, video_url: $('npVideo').value.trim() || null,
          status: status, created_by: u.data.user.id, created_by_name: p.full_name || p.email,
          submitted_at: status === 'SUBMITTED' ? new Date().toISOString() : null,
          published_at: status === 'PUBLISHED' ? new Date().toISOString() : null
        }]);
      }).then(function (r) {
        if (r.error) { msg(r.error.message); return; }
        msg(status === 'SUBMITTED' ? 'Sent to the Super Admin for approval.' : status === 'PUBLISHED' ? 'Published.' : 'Draft saved.');
        $('npTitle').value = ''; $('npBody').value = ''; $('npImage').value = ''; $('npVideo').value = ''; loadMine();
      });
    }
    $('npDraft').addEventListener('click', function () { save('DRAFT'); });
    $('npSubmit').addEventListener('click', function () { save('SUBMITTED'); });
    $('npPublish').addEventListener('click', function () { save('PUBLISHED'); });
    loadMine();
  }
  function loadMine() {
    db.auth.getUser().then(function (u) {
      return db.from('media_posts').select('id, title, status, category').eq('created_by', u.data.user.id).order('created_at', { ascending: false }).limit(30);
    }).then(function (r) {
      var rows = r.data || [];
      $('myPosts').innerHTML = rows.length ? rows.map(function (x) {
        var open = x.status !== 'PUBLISHED';
        return '<div class="post"><strong>' + esc(x.title) + '</strong><div class="muted">' + esc(x.category) + ' · ' + esc(x.status) + '</div>' +
          (open ? '<div class="btns"><button class="small" data-sub="' + esc(x.id) + '">Submit for approval</button><button class="small" data-pub="' + esc(x.id) + '">Publish now</button></div>' : '') + '</div>';
      }).join('') : 'No posts yet.';
      document.querySelectorAll('[data-sub]').forEach(function (b) {
        b.addEventListener('click', function () {
          db.from('media_posts').update({ status: 'SUBMITTED', submitted_at: new Date().toISOString() }).eq('id', b.dataset.sub)
            .then(function (res) { msg(res.error ? res.error.message : 'Sent for approval.'); loadMine(); });
        });
      });
      document.querySelectorAll('[data-pub]').forEach(function (b) {
        b.addEventListener('click', function () {
          db.from('media_posts').update({ status: 'PUBLISHED', published_at: new Date().toISOString() }).eq('id', b.dataset.pub)
            .then(function (res) { msg(res.error ? res.error.message : 'Published.'); loadMine(); });
        });
      });
    });
  }

  // ---------- TEAM OFFICIAL ----------
  // Submits the club's team sheet for its own upcoming fixtures. Goes through
  // submit_match_team_sheet_with_staff, which requires the account to already
  // be an active TEAM_OFFICIAL assigned to a club (set by the Super Admin
  // under "Assign a role"), and requires the fixture's home/away club to
  // match that club (set when the fixture was created).
  var tsClubId = null;
  var tsSuspendedIds = [];
  function teamOfficial(p) {
    tsClubId = p.club_id || null;
    box().innerHTML =
      '<h2 class="rt">Submit a team sheet</h2>' +
      (p.club_id ? '' : '<p class="muted">Your account is not yet assigned to a club. Ask the Super Admin to assign one before you can submit a team sheet.</p>') +
      '<label for="tsMatch">Fixture</label><select id="tsMatch"><option value="">Loading fixtures…</option></select>' +
      '<div id="tsStatus" class="muted"></div>' +
      '<h3>Squad selection</h3><p class="muted">Mark each player Starting XI (exactly 11) or Substitute (up to 9).</p>' +
      '<div id="tsSquad" class="muted">Choose a fixture first.</div>' +
      '<h3>Bench staff</h3>' +
      input('tsCoach', 'Head coach') + input('tsManager', 'Team manager') +
      input('tsAssist', 'Assistant coach (optional)') + input('tsDoctor', 'Team doctor (optional)') + input('tsPhysio', 'Physiotherapist (optional)') +
      '<div class="btns"><button class="primary" id="tsSave">Submit team sheet</button></div>' +
      '<div class="status" id="roleMsg"></div>';

    if (!p.club_id) { $('tsMatch').innerHTML = '<option value="">No club assigned</option>'; return; }
    loadTsFixtures(p.club_id);
    $('tsMatch').addEventListener('change', function () { loadTsSquad(p.club_id, this.value); });
    $('tsSave').addEventListener('click', function () { saveTeamSheet(p.club_id); });
  }

  function loadTsFixtures(clubId) {
    db.from('matches').select('id, home_team, away_team, match_date, match_status')
      .or('home_club_id.eq.' + clubId + ',away_club_id.eq.' + clubId)
      .in('match_status', ['SCHEDULED', 'RESCHEDULED']).order('match_date', { ascending: true }).then(function (r) {
        var rows = r.data || [];
        $('tsMatch').innerHTML = rows.length
          ? '<option value="">Choose a fixture…</option>' + rows.map(function (m) {
              return '<option value="' + esc(m.id) + '">' + esc(m.home_team) + ' v ' + esc(m.away_team) + ' · ' + esc(new Date(m.match_date).toLocaleString()) + '</option>';
            }).join('')
          : '<option value="">No upcoming fixtures for your club</option>';
      });
  }

  function loadTsSquad(clubId, matchId) {
    if (!matchId) { $('tsSquad').innerHTML = 'Choose a fixture first.'; $('tsStatus').textContent = ''; return; }
    $('tsSquad').innerHTML = 'Loading…';
    Promise.all([
      db.from('seasons').select('id').eq('is_current', true).order('id', { ascending: false }).limit(1).maybeSingle(),
      db.from('match_team_sheets').select('id, status, starting_player_ids, substitute_player_ids, head_coach_name, team_manager_name, assistant_coach_name, team_doctor_name, physiotherapist_name, review_notes, reference_code')
        .eq('match_id', matchId).eq('club_id', clubId).maybeSingle(),
      db.from('suspensions').select('player_id, matches_total, matches_served').eq('status', 'ACTIVE')
    ]).then(function (res) {
      var seasonId = res[0].data ? res[0].data.id : null;
      var existing = res[1].data;
      var suspended = {}; (res[2].data || []).forEach(function (s) { suspended[s.player_id] = s; });
      return db.from('club_squad').select('id, player_name, position, jersey_number').eq('club_id', clubId).eq('status', 'Active').eq('registration_status', 'Approved').eq('season_id', seasonId).order('jersey_number')
        .then(function (r) { return { squad: r.data || [], existing: existing, suspended: suspended }; });
    }).then(function (d) {
      var starters = (d.existing && d.existing.starting_player_ids) || [];
      var subs = (d.existing && d.existing.substitute_player_ids) || [];
      tsSuspendedIds = Object.keys(d.suspended).map(Number);
      if (!d.squad.length) { $('tsSquad').innerHTML = 'No approved players registered for your club this season yet.'; return; }
      $('tsSquad').innerHTML = d.squad.map(function (pl) {
        var sel = starters.indexOf(pl.id) !== -1 ? 'starting' : (subs.indexOf(pl.id) !== -1 ? 'sub' : '');
        var susp = d.suspended[pl.id];
        return '<div class="post"><strong>' + esc(pl.player_name) + '</strong> <span class="muted">' + esc(pl.position) + (pl.jersey_number ? ' · #' + pl.jersey_number : '') + '</span>' +
          (susp ? ' <span class="danger-text">Suspended (' + susp.matches_served + '/' + susp.matches_total + ' served) — do not select</span>' : '') +
          '<select data-ts-player="' + pl.id + '">' +
          '<option value=""' + (sel === '' ? ' selected' : '') + '>Not selected</option>' +
          '<option value="starting"' + (sel === 'starting' ? ' selected' : '') + '>Starting XI</option>' +
          '<option value="sub"' + (sel === 'sub' ? ' selected' : '') + '>Substitute</option>' +
          '</select></div>';
      }).join('');
      $('tsCoach').value = d.existing ? (d.existing.head_coach_name || '') : '';
      $('tsManager').value = d.existing ? (d.existing.team_manager_name || '') : '';
      $('tsAssist').value = d.existing ? (d.existing.assistant_coach_name || '') : '';
      $('tsDoctor').value = d.existing ? (d.existing.team_doctor_name || '') : '';
      $('tsPhysio').value = d.existing ? (d.existing.physiotherapist_name || '') : '';
      $('tsStatus').innerHTML = d.existing
        ? 'Status: <strong>' + esc(d.existing.status) + '</strong>' + (d.existing.reference_code ? ' · Ref ' + esc(d.existing.reference_code) : '') +
          (d.existing.status === 'RETURNED' && d.existing.review_notes ? '<br>Note from Super Admin: ' + esc(d.existing.review_notes) : '') +
          (d.existing.status === 'APPROVED' ? '<br>This team sheet is approved and locked.' : '')
        : 'Not yet submitted for this fixture.';
    });
  }
  function saveTeamSheet(clubId) {
    var matchId = $('tsMatch').value;
    if (!matchId) { msg('Choose a fixture.'); return; }
    var starters = [], subs = [];
    document.querySelectorAll('[data-ts-player]').forEach(function (s) {
      var id = Number(s.dataset.tsPlayer);
      if (s.value === 'starting') starters.push(id);
      else if (s.value === 'sub') subs.push(id);
    });
    if (starters.length !== 11) { msg('Select exactly 11 starting players (currently ' + starters.length + ').'); return; }
    if (subs.length > 9) { msg('A maximum of 9 substitutes can be listed.'); return; }
    var pickedSuspended = starters.concat(subs).some(function (id) { return tsSuspendedIds.indexOf(id) !== -1; });
    if (pickedSuspended && !confirm('One or more selected players are currently under a disciplinary suspension. Submit anyway?')) return;
    var coach = $('tsCoach').value.trim(), manager = $('tsManager').value.trim();
    if (!coach || !manager) { msg('Enter the head coach and team manager names.'); return; }
    $('tsSave').disabled = true;
    db.rpc('submit_match_team_sheet_with_staff', {
      p_match_id: Number(matchId), p_starting_player_ids: starters, p_substitute_player_ids: subs,
      p_head_coach_name: coach, p_team_manager_name: manager,
      p_assistant_coach_name: $('tsAssist').value.trim() || null,
      p_team_doctor_name: $('tsDoctor').value.trim() || null,
      p_physiotherapist_name: $('tsPhysio').value.trim() || null
    }).then(function (r) {
      $('tsSave').disabled = false;
      if (r.error) { msg(r.error.message); return; }
      msg('Team sheet submitted' + (r.data && r.data.reference_code ? ' (reference ' + r.data.reference_code + ')' : '') + '. The Super Admin will review it.');
      loadTsSquad(clubId, matchId);
    });
  }

  // ---------- SUPER ADMIN: league administration ----------
  // Seasons, competition divisions/tiers, and promotion/relegation ("league
  // movement") between competitions in the same pyramid. A real multi-admin
  // "League Admin" role/case-referral system exists in the database
  // (league_admin_assignments, league_admin_disciplinary_cases,
  // league_board_members, league_verification_requests) but is permanently
  // unreachable: app_role() always remaps the LEAGUE_ADMIN system role to
  // SUPER_ADMIN, the admin_assign_league_admin/admin_revoke_league_admin
  // RPCs always raise an exception by design, and the board/role/
  // verification tables deny all API access outright. See SECURITY.md.
  function leagueAdminBoxHtml() {
    return '<h2 class="rt">Seasons</h2><div id="seasonList" class="muted">Loading…</div>' +
      input('snName', 'New season name (e.g. 2026/27)') +
      input('snStart', 'Start date', 'date') + input('snEnd', 'End date', 'date') +
      '<div class="btns"><button class="secondary" id="snSave">Add season</button></div>' +
      '<h2 class="rt">Competition divisions</h2>' +
      '<p class="muted">Each competition needs a tier configured here before clubs can be promoted or relegated into or out of it. Only competitions sharing the same pyramid group can exchange clubs.</p>' +
      '<div id="divisionList" class="muted">Loading…</div>' +
      '<label for="dvLeague">Competition</label><select id="dvLeague"><option value="">Loading…</option></select>' +
      '<label for="dvSeason">Season</label><select id="dvSeason"><option value="">Loading…</option></select>' +
      '<label for="dvTierCode">Tier code</label><select id="dvTierCode">' +
        ['PREMIER', 'DIVISION_1', 'DIVISION_2', 'DIVISION_3', 'REGIONAL', 'YOUTH', 'OTHER'].map(function (c) {
          return '<option value="' + c + '">' + c.replace(/_/g, ' ') + '</option>'; }).join('') +
      '</select>' +
      input('dvTierRank', 'Tier rank (1 = top division)', 'number', 'min="1" max="20" value="1"') +
      '<label for="dvPyramid">Pyramid group</label><select id="dvPyramid">' +
        ['MEN', 'WOMEN', 'YOUTH', 'REGIONAL', 'OPEN'].map(function (c) { return '<option value="' + c + '">' + c + '</option>'; }).join('') +
      '</select>' +
      input('dvPromo', 'Automatic promotion spots', 'number', 'min="0" max="30" value="0"') +
      input('dvReleg', 'Automatic relegation spots', 'number', 'min="0" max="30" value="0"') +
      input('dvPlayoff', 'Playoff spots', 'number', 'min="0" max="30" value="0"') +
      '<label><input type="checkbox" id="dvPromoPlayoff"> Promotion playoff enabled</label>' +
      '<label><input type="checkbox" id="dvRelegPlayoff"> Relegation playoff enabled</label>' +
      '<div class="btns"><button class="primary" id="dvSave">Save division settings</button></div>' +
      '<h2 class="rt">Promotion / relegation</h2>' +
      '<label for="mvClub">Club</label><select id="mvClub"><option value="">Loading…</option></select>' +
      '<label for="mvFrom">From competition</label><select id="mvFrom"><option value="">Loading…</option></select>' +
      '<label for="mvTo">To competition</label><select id="mvTo"><option value="">Loading…</option></select>' +
      '<label for="mvType">Movement type</label><select id="mvType"><option value="PROMOTION">Promotion</option><option value="RELEGATION">Relegation</option><option value="PLAYOFF">Playoff</option><option value="TRANSFER">Transfer</option></select>' +
      '<label for="mvReason">Reason</label><textarea id="mvReason" rows="2"></textarea>' +
      '<div class="btns"><button class="secondary" id="mvCreate">Record movement</button></div>' +
      '<h2 class="rt">Movements awaiting application</h2><div id="mvList" class="muted">Loading…</div>' +
      '<h2 class="rt">Historical standings (past seasons)</h2>' +
      '<p class="muted">Paste a past season\'s final table (never the current one, which is always calculated live from match results). Columns, one club per line: pos,club,mp,w,d,l,gf,ga,pts</p>' +
      '<label for="hsSeason">Season</label><select id="hsSeason"><option value="">Loading…</option></select>' +
      '<label for="hsLeague">Competition</label><select id="hsLeague"><option value="">Loading…</option></select>' +
      '<textarea id="hsText" rows="6" placeholder="1,Freetown FC,20,15,3,2,40,12,48"></textarea>' +
      '<div class="btns"><button class="secondary" id="hsSave">Save historical table</button></div>' +
      '<div class="status" id="hsMsg"></div>';
  }

  function wireLeagueAdmin() {
    loadSeasons();
    loadLeagueOptionsForAdmin();
    loadMovementClubOptions();
    loadDivisions();
    loadMovements();
    $('snSave').addEventListener('click', createSeasonHandler);
    $('dvSave').addEventListener('click', saveDivisionHandler);
    $('mvCreate').addEventListener('click', createMovementHandler);
    $('hsSave').addEventListener('click', saveHistoricalHandler);
  }

  function loadSeasons() {
    db.from('seasons').select('id, name, start_date, end_date, is_current').order('id', { ascending: false }).then(function (r) {
      var rows = r.data || [];
      $('seasonList').innerHTML = rows.length ? rows.map(function (s) {
        return '<div class="post"><strong>' + esc(s.name) + '</strong>' + (s.is_current ? ' <span class="accent-text">Current</span>' : '') +
          '<div class="muted">' + esc(s.start_date) + ' to ' + esc(s.end_date) + '</div>' +
          (s.is_current ? '' : '<div class="btns"><button class="secondary" data-make-current="' + s.id + '">Make current</button></div>') +
          '</div>';
      }).join('') : 'No seasons yet.';
      document.querySelectorAll('[data-make-current]').forEach(function (b) {
        b.addEventListener('click', function () {
          if (!confirm('Make this the current season? This recalculates every competition\'s live table and scorers for it.')) return;
          db.rpc('set_current_season', { p_season_id: Number(b.dataset.makeCurrent) }).then(function (res) {
            msg(res.error ? res.error.message : 'Current season updated.'); loadSeasons(); loadMatchesForResult();
          });
        });
      });
      $('dvSeason').innerHTML = rows.map(function (s) {
        return '<option value="' + s.id + '"' + (s.is_current ? ' selected' : '') + '>' + esc(s.name) + (s.is_current ? ' (current)' : '') + '</option>'; }).join('') || '<option value="">No seasons yet</option>';
      var pastRows = rows.filter(function (s) { return !s.is_current; });
      $('hsSeason').innerHTML = pastRows.length ? pastRows.map(function (s) { return '<option value="' + s.id + '">' + esc(s.name) + '</option>'; }).join('') : '<option value="">No past seasons yet</option>';
    });
  }
  function createSeasonHandler() {
    var name = $('snName').value.trim(), start = $('snStart').value, end = $('snEnd').value;
    if (!name || !start || !end) { msg('Enter the season name and both dates.'); return; }
    db.rpc('create_season', { p_name: name, p_start: start, p_end: end }).then(function (r) {
      if (r.error) { msg(r.error.message); return; }
      msg('Season added.'); $('snName').value = ''; $('snStart').value = ''; $('snEnd').value = ''; loadSeasons();
    });
  }

  function loadLeagueOptionsForAdmin() {
    db.from('leagues').select('id, name, is_active').order('name').then(function (r) {
      var rows = r.data || [];
      var opts = rows.map(function (l) { return '<option value="' + l.id + '">' + esc(l.name) + (l.is_active ? '' : ' (inactive)') + '</option>'; }).join('');
      $('dvLeague').innerHTML = opts || '<option value="">No competitions yet</option>';
      $('mvFrom').innerHTML = opts || '<option value="">No competitions yet</option>';
      $('mvTo').innerHTML = opts || '<option value="">No competitions yet</option>';
      $('hsLeague').innerHTML = opts || '<option value="">No competitions yet</option>';
    });
  }
  function loadMovementClubOptions() {
    Promise.all([db.from('league_clubs').select('id, club_name, league_id'), db.from('leagues').select('id, name')]).then(function (res) {
      var leagueNames = {}; (res[1].data || []).forEach(function (l) { leagueNames[l.id] = l.name; });
      $('mvClub').innerHTML = (res[0].data || []).map(function (c) {
        return '<option value="' + esc(c.id) + '">' + esc(c.club_name) + ' (' + esc(leagueNames[c.league_id] || '?') + ')</option>'; }).join('') || '<option value="">No clubs yet</option>';
    });
  }

  function loadDivisions() {
    Promise.all([
      db.from('league_division_settings').select('id, league_id, season_id, tier_code, tier_rank, pyramid_group, promotion_spots, relegation_spots, playoff_spots').order('pyramid_group', { ascending: true }),
      db.from('leagues').select('id, name'),
      db.from('seasons').select('id, name')
    ]).then(function (res) {
      var rows = res[0].data || [];
      var leagueNames = {}; (res[1].data || []).forEach(function (l) { leagueNames[l.id] = l.name; });
      var seasonNames = {}; (res[2].data || []).forEach(function (s) { seasonNames[s.id] = s.name; });
      $('divisionList').innerHTML = rows.length ? rows.map(function (d) {
        return '<div class="post"><strong>' + esc(leagueNames[d.league_id] || 'Unknown competition') + '</strong> <span class="muted">' + esc(seasonNames[d.season_id] || '') + '</span>' +
          '<div class="muted">' + esc(d.pyramid_group) + ' · ' + esc(d.tier_code) + ' (tier ' + d.tier_rank + ') · promotion ' + d.promotion_spots + ', relegation ' + d.relegation_spots + ', playoff ' + d.playoff_spots + '</div></div>';
      }).join('') : 'No competition divisions configured yet — promotion and relegation cannot be applied until at least two competitions in the same pyramid group have divisions set.';
    });
  }
  function saveDivisionHandler() {
    var league = $('dvLeague').value, season = $('dvSeason').value;
    if (!league || !season) { msg('Choose a competition and a season.'); return; }
    db.from('league_division_settings').upsert({
      league_id: league, season_id: Number(season), tier_code: $('dvTierCode').value, tier_rank: Number($('dvTierRank').value || 1),
      pyramid_group: $('dvPyramid').value,
      promotion_spots: Number($('dvPromo').value || 0), relegation_spots: Number($('dvReleg').value || 0), playoff_spots: Number($('dvPlayoff').value || 0),
      promotion_playoff: $('dvPromoPlayoff').checked, relegation_playoff: $('dvRelegPlayoff').checked
    }, { onConflict: 'league_id,season_id' }).then(function (r) {
      if (r.error) { msg(r.error.message); return; }
      msg('Division settings saved.'); loadDivisions();
    });
  }

  function loadMovements() {
    db.from('league_movement_records').select('id, club_id, from_league_id, to_league_id, movement_type, reason, decision_status, created_at')
      .eq('decision_status', 'APPROVED').order('created_at', { ascending: false }).then(function (r) {
        var rows = r.data || [];
        if (!rows.length) { $('mvList').innerHTML = 'No movements waiting to be applied.'; return; }
        Promise.all([db.from('league_clubs').select('id, club_name'), db.from('leagues').select('id, name')]).then(function (res) {
          var clubNames = {}; (res[0].data || []).forEach(function (c) { clubNames[c.id] = c.club_name; });
          var leagueNames = {}; (res[1].data || []).forEach(function (l) { leagueNames[l.id] = l.name; });
          $('mvList').innerHTML = rows.map(function (m) {
            return '<div class="post"><strong>' + esc(clubNames[m.club_id] || 'Unknown club') + '</strong> <span class="muted">' + esc(m.movement_type) + '</span>' +
              '<div class="muted">' + esc(leagueNames[m.from_league_id] || '?') + ' → ' + esc(leagueNames[m.to_league_id] || '?') + '</div>' +
              '<div class="muted">' + esc(m.reason) + '</div>' +
              '<div class="btns"><button class="primary" data-apply-movement="' + m.id + '">Apply</button></div></div>';
          }).join('');
          document.querySelectorAll('[data-apply-movement]').forEach(function (b) {
            b.addEventListener('click', function () {
              if (!confirm('Apply this movement now? The club moves competitions immediately and its current-season record in the old competition is archived.')) return;
              db.rpc('admin_apply_league_movement', { p_movement_id: Number(b.dataset.applyMovement) }).then(function (res) {
                msg(res.error ? res.error.message : 'Movement applied.'); loadMovements(); loadFixtureClubOptions(); loadMovementClubOptions();
              });
            });
          });
        });
      });
  }
  function createMovementHandler() {
    var club = $('mvClub').value, from = $('mvFrom').value, to = $('mvTo').value, type = $('mvType').value, reason = $('mvReason').value.trim();
    if (!club || !from || !to) { msg('Choose the club and both competitions.'); return; }
    if (from === to) { msg('The two competitions must be different.'); return; }
    if (reason.length < 5) { msg('Give a reason of at least 5 characters.'); return; }
    db.from('seasons').select('id').eq('is_current', true).order('id', { ascending: false }).limit(1).maybeSingle().then(function (s) {
      if (!s.data) { msg('No current season is configured.'); return null; }
      return db.from('league_movement_records').insert({
        season_id: s.data.id, club_id: club, from_league_id: Number(from), to_league_id: Number(to), movement_type: type, reason: reason
      });
    }).then(function (r) {
      if (!r) return;
      if (r.error) { msg(r.error.message); return; }
      msg('Movement recorded. Apply it below to move the club now.'); $('mvReason').value = ''; loadMovements();
    });
  }

  function saveHistoricalHandler() {
    var season = $('hsSeason').value, league = $('hsLeague').value, text = $('hsText').value.trim();
    if (!season) { $('hsMsg').textContent = 'Choose a past season — the current season always uses the live table.'; return; }
    if (!league) { $('hsMsg').textContent = 'Choose a competition.'; return; }
    if (!text) { $('hsMsg').textContent = 'Paste the final table.'; return; }
    var lines = text.replace(/\r\n/g, '\n').split('\n').filter(function (l) { return l.trim() !== ''; });
    var rows = [];
    for (var i = 0; i < lines.length; i++) {
      var parts = lines[i].split(',').map(function (s) { return s.trim(); });
      if (parts.length < 9 || isNaN(Number(parts[0]))) continue; // tolerate an optional header row
      rows.push({ pos: Number(parts[0]), club: parts[1], mp: Number(parts[2]), w: Number(parts[3]), d: Number(parts[4]), l: Number(parts[5]), gf: Number(parts[6]), ga: Number(parts[7]), pts: Number(parts[8]) });
    }
    if (!rows.length) { $('hsMsg').textContent = 'No valid rows found. Use: pos,club,mp,w,d,l,gf,ga,pts'; return; }
    db.rpc('admin_save_season_standings', { p_season_id: Number(season), p_league_id: Number(league), p_rows: rows }).then(function (r) {
      if (r.error) { $('hsMsg').textContent = r.error.message; return; }
      $('hsMsg').textContent = r.data + ' row(s) saved for this competition and season.'; $('hsText').value = '';
    });
  }

  // ---------- COMPETITIONS (admin_upsert_competition) ----------
  function competitionsBoxHtml() {
    return '<h2 class="rt">Competitions</h2>' +
      '<p class="muted">The official name, format and category for each league or cup. A competition must exist here, as an active LEAGUE, before fixtures can be added to it in "Add a fixture" above, or as an active CUP before it can have a bracket below.</p>' +
      '<div id="competitionList" class="muted">Loading…</div>' +
      '<input type="hidden" id="cpId">' +
      input('cpName', 'Competition name') +
      '<label for="cpType">Format</label><select id="cpType"><option value="LEAGUE">League</option><option value="CUP">Cup</option><option value="YOUTH">Youth</option><option value="FUTSAL">Futsal</option><option value="OTHER">Other</option></select>' +
      '<label for="cpGender">Category</label><select id="cpGender"><option value="MEN">Men</option><option value="WOMEN">Women</option><option value="MIXED">Mixed</option><option value="OPEN">Open</option></select>' +
      '<label for="cpSeason">Season (optional)</label><select id="cpSeason"><option value="">None</option></select>' +
      input('cpSortOrder', 'Display order', 'number', 'min="0" value="10"') +
      '<label class="check-row" for="cpActive"><input type="checkbox" id="cpActive" checked> Active</label>' +
      input('cpStart', 'Start date (optional)', 'date') + input('cpEnd', 'End date (optional)', 'date') +
      input('cpVenue', 'Venue (optional)') +
      '<label for="cpDesc">Description (optional)</label><textarea id="cpDesc" rows="2"></textarea>' +
      input('cpLogo', 'Logo link (optional)', 'url') +
      '<label for="cpFormat">Format details (optional)</label><textarea id="cpFormat" rows="2"></textarea>' +
      '<div class="btns"><button class="primary" id="cpSave">Save competition</button><button class="secondary hidden" id="cpCancel">Cancel edit</button></div>' +
      '<div class="status" id="cpMsg"></div>';
  }
  function wireCompetitions() {
    loadCompetitionSeasonOptions();
    loadCompetitionList();
    $('cpSave').addEventListener('click', saveCompetitionHandler);
    $('cpCancel').addEventListener('click', resetCompetitionForm);
  }
  function loadCompetitionSeasonOptions() {
    db.from('seasons').select('id, name, is_current').order('id', { ascending: false }).then(function (r) {
      $('cpSeason').innerHTML = '<option value="">None</option>' + (r.data || []).map(function (s) {
        return '<option value="' + s.id + '">' + esc(s.name) + (s.is_current ? ' (current)' : '') + '</option>'; }).join('');
    });
  }
  function loadCompetitionList() {
    db.from('leagues').select('id, name, competition_type, gender_category, is_active, sort_order').order('sort_order').then(function (r) {
      var rows = r.data || [];
      $('competitionList').innerHTML = rows.length ? rows.map(function (c) {
        return '<div class="post"><strong>' + esc(c.name) + '</strong>' + (c.is_active ? '' : ' <span class="muted">(inactive)</span>') +
          '<div class="muted">' + esc(c.competition_type) + ' · ' + esc(c.gender_category) + ' · order ' + esc(c.sort_order) + '</div>' +
          '<div class="btns"><button class="small" data-edit-comp="' + esc(c.id) + '">Edit</button></div></div>';
      }).join('') : 'No competitions yet.';
      document.querySelectorAll('[data-edit-comp]').forEach(function (b) {
        b.addEventListener('click', function () { loadCompetitionIntoForm(b.dataset.editComp); });
      });
    });
  }
  function loadCompetitionIntoForm(id) {
    db.from('leagues').select('id, name, competition_type, gender_category, description, logo_url, sort_order, is_active, season_id, start_date, end_date, venue, format_details').eq('id', id).maybeSingle().then(function (r) {
      var c = r.data; if (!c) return;
      $('cpId').value = c.id; $('cpName').value = c.name || ''; $('cpType').value = c.competition_type || 'LEAGUE';
      $('cpGender').value = c.gender_category || 'MEN'; $('cpSeason').value = c.season_id || '';
      $('cpSortOrder').value = c.sort_order || 10; $('cpActive').checked = !!c.is_active;
      $('cpStart').value = c.start_date || ''; $('cpEnd').value = c.end_date || ''; $('cpVenue').value = c.venue || '';
      $('cpDesc').value = c.description || ''; $('cpLogo').value = c.logo_url || ''; $('cpFormat').value = c.format_details || '';
      $('cpCancel').classList.remove('hidden');
      $('cpMsg').textContent = 'Editing "' + c.name + '" — save to update it, or cancel to add a new competition instead.';
    });
  }
  function resetCompetitionForm() {
    ['cpId','cpName','cpSortOrder','cpStart','cpEnd','cpVenue','cpDesc','cpLogo','cpFormat'].forEach(function (x) { $(x).value = ''; });
    $('cpSortOrder').value = 10; $('cpType').value = 'LEAGUE'; $('cpGender').value = 'MEN'; $('cpSeason').value = '';
    $('cpActive').checked = true; $('cpCancel').classList.add('hidden'); $('cpMsg').textContent = '';
  }
  function saveCompetitionHandler() {
    var name = $('cpName').value.trim();
    if (!name) { $('cpMsg').textContent = 'Enter the competition name.'; return; }
    db.rpc('admin_upsert_competition', {
      p_id: $('cpId').value ? Number($('cpId').value) : null, p_name: name, p_type: $('cpType').value, p_gender: $('cpGender').value,
      p_description: $('cpDesc').value.trim() || null, p_logo_url: $('cpLogo').value.trim() || null,
      p_sort_order: Number($('cpSortOrder').value || 10), p_is_active: $('cpActive').checked,
      p_season_id: $('cpSeason').value ? Number($('cpSeason').value) : null,
      p_start_date: $('cpStart').value || null, p_end_date: $('cpEnd').value || null,
      p_venue: $('cpVenue').value.trim() || null, p_format_details: $('cpFormat').value.trim() || null
    }).then(function (r) {
      if (r.error) { $('cpMsg').textContent = r.error.message; return; }
      resetCompetitionForm(); $('cpMsg').textContent = 'Competition saved.';
      loadCompetitionList(); loadLeagueOptionsForAdmin(); loadFixtureClubOptions();
    });
  }

  // ---------- DISCIPLINARY OFFICER ----------
  // Records fines, bans, protest rulings and notes via disciplinary_decide,
  // and overturns an active suspension via overturn_suspension. Both RPCs
  // also accept a Super Admin caller, so this same block is mounted both as
  // its own role screen and as a section inside the Super Admin panel.
  // Automatic card-based suspensions (3 yellows, a red) are handled entirely
  // by database triggers (discipline_on_event/discipline_on_full_time) when
  // the Referee/Super Admin records match events — nothing to wire for that.
  function disciplinaryOfficer(p) {
    box().innerHTML = disciplinaryBoxHtml() + '<div class="status" id="roleMsg"></div>';
    wireDisciplinary();
  }

  function disciplinaryBoxHtml() {
    return '<h2 class="rt">Record a disciplinary decision</h2>' +
      '<label for="dcClub">Club</label><select id="dcClub"><option value="">Loading clubs…</option></select>' +
      '<label for="dcPlayer">Player</label><select id="dcPlayer"><option value="">Choose a club first</option></select>' +
      '<label for="dcAction">Decision</label><select id="dcAction">' +
        '<option value="FINE">Fine</option><option value="BAN">Ban (matches)</option>' +
        '<option value="PROTEST">Protest ruling</option><option value="RULING">Ruling</option><option value="NOTE">Note</option>' +
      '</select>' +
      '<div id="dcAmountWrap">' + input('dcAmount', 'Fine amount (SLE)', 'number', 'min="1" step="0.01"') + '</div>' +
      '<div id="dcMatchesWrap" class="hidden">' + input('dcMatches', 'Matches banned', 'number', 'min="1" max="20"') + '</div>' +
      '<label for="dcMatch">Related match (optional)</label><select id="dcMatch"><option value="">None</option></select>' +
      '<label for="dcReason">Reason</label><textarea id="dcReason" rows="3"></textarea>' +
      '<label><input type="checkbox" id="dcPublish" checked> Publish publicly</label>' +
      '<div class="btns"><button class="primary" id="dcSave">Record decision</button></div>' +
      '<h2 class="rt">Active suspensions</h2><div id="dcSuspensions" class="muted">Loading…</div>' +
      '<h2 class="rt">Recent disciplinary decisions</h2><div id="dcLog" class="muted">Loading…</div>';
  }

  function wireDisciplinary() {
    loadDcClubOptions();
    loadDcMatchOptions();
    loadDcSuspensions();
    loadDcLog();
    $('dcClub').addEventListener('change', function () { loadDcPlayerOptions(this.value); });
    $('dcAction').addEventListener('change', updateDcFields);
    updateDcFields();
    $('dcSave').addEventListener('click', saveDecision);
  }

  function updateDcFields() {
    var a = $('dcAction').value;
    $('dcAmountWrap').classList.toggle('hidden', a !== 'FINE');
    $('dcMatchesWrap').classList.toggle('hidden', a !== 'BAN');
  }

  function loadDcClubOptions() {
    db.from('league_clubs').select('id, club_name').order('club_name').then(function (c) {
      var rows = c.data || [];
      $('dcClub').innerHTML = '<option value="">Choose a club…</option>' + rows.map(function (x) {
        return '<option value="' + esc(x.id) + '">' + esc(x.club_name) + '</option>'; }).join('');
    });
  }
  function loadDcPlayerOptions(clubId) {
    if (!clubId) { $('dcPlayer').innerHTML = '<option value="">Choose a club first</option>'; return; }
    db.from('club_squad').select('id, player_name, jersey_number').eq('club_id', clubId).order('player_name').then(function (r) {
      var rows = r.data || [];
      $('dcPlayer').innerHTML = rows.length
        ? rows.map(function (x) { return '<option value="' + esc(x.id) + '">' + esc(x.player_name) + (x.jersey_number ? ' · #' + x.jersey_number : '') + '</option>'; }).join('')
        : '<option value="">No players for this club</option>';
    });
  }
  function loadDcMatchOptions() {
    db.from('matches').select('id, home_team, away_team, match_date').order('match_date', { ascending: false }).limit(60).then(function (r) {
      $('dcMatch').innerHTML = '<option value="">None</option>' + (r.data || []).map(function (m) {
        return '<option value="' + esc(m.id) + '">' + esc(m.home_team) + ' v ' + esc(m.away_team) + '</option>'; }).join('');
    });
  }
  function saveDecision() {
    var player = $('dcPlayer').value, action = $('dcAction').value, reason = $('dcReason').value.trim(),
      amount = $('dcAmount').value, matchesBanned = $('dcMatches').value, matchId = $('dcMatch').value, publish = $('dcPublish').checked;
    if (!player) { msg('Choose a player.'); return; }
    if (!reason || reason.length < 5) { msg('Give a reason of at least 5 characters.'); return; }
    if (action === 'FINE' && (!amount || Number(amount) <= 0)) { msg('Enter the fine amount.'); return; }
    if (action === 'BAN' && (!matchesBanned || Number(matchesBanned) < 1)) { msg('Enter how many matches the ban lasts.'); return; }
    db.rpc('disciplinary_decide', {
      p_player_id: Number(player), p_action: action,
      p_amount: action === 'FINE' ? Number(amount) : null,
      p_reason: reason, p_matches: action === 'BAN' ? Number(matchesBanned) : null,
      p_match_id: matchId ? Number(matchId) : null, p_publish: publish
    }).then(function (r) {
      if (r.error) { msg(r.error.message); return; }
      msg('Decision recorded.'); $('dcReason').value = ''; $('dcAmount').value = ''; $('dcMatches').value = '';
      loadDcSuspensions(); loadDcLog();
    });
  }
  function loadDcSuspensions() {
    db.from('suspensions').select('id, player_id, reason, matches_total, matches_served, status, created_at').eq('status', 'ACTIVE').order('created_at', { ascending: false }).then(function (r) {
      var rows = r.data || [];
      if (!rows.length) { $('dcSuspensions').innerHTML = 'No active suspensions.'; return; }
      var ids = rows.map(function (x) { return x.player_id; });
      db.from('club_squad').select('id, player_name').in('id', ids).then(function (ps) {
        var names = {}; (ps.data || []).forEach(function (pl) { names[pl.id] = pl.player_name; });
        $('dcSuspensions').innerHTML = rows.map(function (x) {
          return '<div class="post"><strong>' + esc(names[x.player_id] || ('Player #' + x.player_id)) + '</strong> <span class="muted">' + esc(x.reason) + '</span>' +
            '<div class="muted">' + x.matches_served + ' of ' + x.matches_total + ' match(es) served</div>' +
            '<div class="btns"><button class="secondary" data-overturn="' + x.id + '">Overturn</button></div></div>';
        }).join('');
        document.querySelectorAll('[data-overturn]').forEach(function (b) {
          b.addEventListener('click', function () {
            var reasonText = prompt('Reason for overturning this suspension (at least 5 characters, kept in the log):');
            if (reasonText == null) return;
            if (reasonText.trim().length < 5) { msg('Give a reason of at least 5 characters.'); return; }
            db.rpc('overturn_suspension', { p_id: Number(b.dataset.overturn), p_reason: reasonText.trim() }).then(function (res) {
              msg(res.error ? res.error.message : 'Suspension overturned.'); loadDcSuspensions(); loadDcLog();
            });
          });
        });
      });
    });
  }
  function loadDcLog() {
    db.from('disciplinary_actions').select('id, player_id, action_type, amount, reason, published, decided_at').order('decided_at', { ascending: false }).limit(30).then(function (r) {
      var rows = r.data || [];
      if (!rows.length) { $('dcLog').innerHTML = 'No decisions recorded yet.'; return; }
      var ids = rows.map(function (x) { return x.player_id; });
      db.from('club_squad').select('id, player_name').in('id', ids).then(function (ps) {
        var names = {}; (ps.data || []).forEach(function (pl) { names[pl.id] = pl.player_name; });
        $('dcLog').innerHTML = rows.map(function (x) {
          return '<div class="post"><strong>' + esc(names[x.player_id] || ('Player #' + x.player_id)) + '</strong> <span class="muted">' + esc(x.action_type) + (x.amount ? ' · SLE ' + x.amount : '') + (x.published ? '' : ' · unpublished') + '</span>' +
            '<div class="muted">' + esc(x.reason) + '</div></div>';
        }).join('');
      });
    });
  }

  db.auth.onAuthStateChange(function () { setTimeout(render, 0); });
  render();

  // LIVE ADMIN: lists update when a result, news post, event or assignment changes
  var adminTimer = null;
  function refreshAdmin() {
    if ($('pendingResults')) loadPendingResults();
    if ($('reviewList')) loadReview();
    if ($('squadReview')) loadSquadReview();
    if ($('teamSheetReview')) loadTeamSheetReview();
    if ($('matchOpsList')) loadMatchOpsAlerts();
    if ($('roleAccessList')) loadRoleAccessRequests();
    if ($('myPosts')) loadMine();
    if ($('rfMatch') && $('rfMatch').value) loadRefMatch($('rfMatch').value);
    if ($('lvMatch') && $('lvMatch').value) loadLiveMatch($('lvMatch').value);
    if ($('tsMatch') && $('tsMatch').value && tsClubId) loadTsSquad(tsClubId, $('tsMatch').value);
    if ($('dcSuspensions')) { loadDcSuspensions(); loadDcLog(); }
  }
  db.channel('admin-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'match_results' }, function () { clearTimeout(adminTimer); adminTimer = setTimeout(refreshAdmin, 400); })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'media_posts' }, function () { clearTimeout(adminTimer); adminTimer = setTimeout(refreshAdmin, 400); })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'match_events' }, function () { clearTimeout(adminTimer); adminTimer = setTimeout(refreshAdmin, 400); })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'match_team_sheets' }, function () { clearTimeout(adminTimer); adminTimer = setTimeout(refreshAdmin, 400); })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'suspensions' }, function () { clearTimeout(adminTimer); adminTimer = setTimeout(refreshAdmin, 400); })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'disciplinary_actions' }, function () { clearTimeout(adminTimer); adminTimer = setTimeout(refreshAdmin, 400); })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'match_ops_notifications' }, function () { clearTimeout(adminTimer); adminTimer = setTimeout(refreshAdmin, 400); })
    .subscribe();
})();
