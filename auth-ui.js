// Administration panel: sign in, create an account, sign out, and show who is
// signed in. Role-specific tools (fixtures, results, referee, media, accounts)
// are built separately by admin.js once a signed-in, active account is found.
(function () {
  var db = window.slfaDb;
  function $(id) { return document.getElementById(id); }

  // A 12-character minimum (NIST 800-63B style) applies only when a new
  // password is being set (sign-up), never on sign-in — so it never locks
  // out an existing account that was created with a shorter password.
  function setCreateMode(on) {
    $('createBox').classList.toggle('hidden', !on);
    $('password').minLength = on ? 12 : 0;
  }

  $('showCreateBtn').addEventListener('click', function () {
    setCreateMode($('createBox').classList.contains('hidden'));
    $('authStatus').textContent = '';
  });

  var applyReferee = $('applyReferee');
  if (applyReferee) {
    applyReferee.addEventListener('change', function () {
      $('refereeApplyBox').classList.toggle('hidden', !applyReferee.checked);
    });
  }

  $('signinBtn').addEventListener('click', function () {
    var email = $('email').value.trim(), password = $('password').value;
    if (!email || !password) { $('authStatus').textContent = 'Enter your email and password.'; return; }
    $('authStatus').textContent = 'Signing in…';
    db.auth.signInWithPassword({ email: email, password: password }).then(function (res) {
      if (res.error) { $('authStatus').textContent = 'Sign-in failed. Check your email and password.'; return; }
      $('password').value = '';
      return showAdmin();
    });
  });

  $('createBtn').addEventListener('click', function () {
    var email = $('email').value.trim();
    var password = $('password').value;
    if (!email || password.length < 12) { $('authStatus').textContent = 'Enter an email and a password of at least 12 characters above.'; return; }
    $('authStatus').textContent = 'Creating account…';
    var meta = { full_name: $('fullName').value.trim() };
    if (applyReferee && applyReferee.checked) {
      meta.registration_type = 'role_request';
      meta.requested_role = 'REFEREE';
      meta.contact_phone = $('refereePhone').value.trim();
      meta.application_notes = $('refereeNotes').value.trim();
    }
    db.auth.signUp({ email: email, password: password, options: { data: meta } })
      .then(function (res) {
        if (res.error) { $('authStatus').textContent = res.error.message; return; }
        $('authStatus').textContent = (applyReferee && applyReferee.checked)
          ? 'Account created and your Match Official application was sent. Check your email to confirm your account, then sign in.'
          : 'Account created. Check your email to confirm it, then sign in.';
        $('password').value = '';
      });
  });

  $('signoutBtn').addEventListener('click', function () {
    db.auth.signOut().then(showSignedOut);
  });

  function showSignedOut() {
    $('signedOut').classList.remove('hidden');
    $('signedIn').classList.add('hidden');
    setCreateMode(false);
    $('authStatus').textContent = '';
  }

  function showAdmin() {
    return db.auth.getUser().then(function (u) {
      if (!u.data || !u.data.user) return showSignedOut();
      return db.from('user_profiles').select('system_role, status, full_name, email').eq('id', u.data.user.id).maybeSingle()
        .then(function (res) {
          var p = res.data;
          if (!p || String(p.status).toLowerCase() !== 'active') {
            $('authStatus').textContent = 'This account is not active. Ask the Technical Director to check it.';
            return db.auth.signOut().then(showSignedOut);
          }
          $('signedOut').classList.add('hidden');
          $('signedIn').classList.remove('hidden');
          $('whoName').textContent = p.full_name || p.email;
          $('whoRole').textContent = String(p.system_role).replace(/_/g, ' ');
        });
    });
  }

  db.auth.onAuthStateChange(function (event) {
    if (event === 'SIGNED_OUT') showSignedOut();
  });
  showAdmin();
})();
