# Security Policy

## Reporting a vulnerability

Please report suspected vulnerabilities privately rather than opening a
public GitHub issue, by emailing **koromaalhajiabu0@gmail.com**. Include:

- What you found and why it's a security concern
- Steps to reproduce (or a proof of concept)
- The impact you believe it has

We'll acknowledge reports as soon as practical and work with you on a fix
before any public disclosure.

## Scope

**In scope:** the SLFA League App front end (`index.html` and the JavaScript
files in this repository) and its use of the project's Supabase backend
(database, authentication, Row Level Security policies, RPC functions,
Edge Functions) as configured for this app.

**Out of scope:** the underlying Supabase platform itself, the user's own
device/browser security, and social engineering against individual account
holders.

## Automated checks

Every push and pull request to `main` runs:

- **Validate** (`.github/workflows/validate.yml`) — `node --check` on every
  `.js` file, plus `scripts/security-release-checks.mjs`, which asserts the
  Content-Security-Policy is present and has no `unsafe-inline`, that there
  are no inline `<script>` bodies, event-handler attributes, inline
  `style=""` attributes or `.style.*` mutations anywhere in the app, that
  `app-boot.js` loads first and every script correctly shares its single
  `window.slfaDb` client, and that the service worker's offline cache list
  matches the files `index.html` actually loads. These are exactly the
  categories of bug (a missing shared client, functions that were called
  but never defined) that previously broke the public viewer and every
  admin tool silently.
- **CodeQL** (`.github/workflows/codeql.yml`) — static analysis
  (`security-and-quality` query pack) on every push/PR and weekly.

## Known, tracked gaps

This is a small, actively developed app rather than a hardened enterprise
system. At the time of writing:

- **Supabase's leaked-password protection (HaveIBeenPwned check) is
  confirmed disabled** on this project (via the Supabase security
  advisories). This can only be turned on from the Supabase dashboard, not
  from this repository: **Authentication → Policies → Password → Leaked
  Password Protection**, on project `ticcaervmjdzbprdpxxv` ("SLFA League
  App"). Please enable it there.
- This project's database also exposes a large number of `SECURITY
  DEFINER` RPC functions (team sheets, disciplinary actions, invitations,
  and more) that go well beyond what this repository's front end calls.
  They were flagged by Supabase's own security advisor as worth a manual
  review to confirm each one checks the caller's role itself (a `SECURITY
  DEFINER` function bypasses Row Level Security, so if one of them doesn't
  check who's calling it, any signed-in — or in some cases anonymous —
  user could call it directly). `import_fifa_connect_players` (bulk player
  import from FIFA Connect), `submit_match_team_sheet_with_staff` /
  `review_match_team_sheet` (Team Official team-sheet submission and Super
  Admin approval), `set_user_role` / `set_account_status` /
  `set_team_official_club` (operational role assignment), and
  `disciplinary_decide` / `overturn_suspension` (Disciplinary Officer
  fines/bans/rulings and suspension appeals), `create_season` /
  `set_current_season` (season management), direct Super-Admin-only table
  access to `league_division_settings` and `league_movement_records`
  together with `admin_apply_league_movement` (competition tiers and
  promotion/relegation), and `admin_save_season_standings` (entering a
  past season's final table) have now been reviewed and wired in — each
  checks the caller's role and account status itself before doing
  anything. The automatic card-based suspension triggers
  (`discipline_on_event`, `discipline_on_full_time`, `sync_suspension_ban`,
  `club_alert_on_card`) and the live-table recalculation trigger
  (`on_match_result_recalculate_standings`) were already firing correctly
  on the existing live-match/result tools and needed no frontend change.
  Two more dead/disabled code paths were found and deliberately left
  unused, matching the earlier `submit_team_sheet`/`CLUB_ADMIN` pattern:
  (a) `league_admin_disciplinary_cases` and `league_admin_assignments` are
  gated on `app_role() = 'LEAGUE_ADMIN'`, but `app_role()` always remaps
  the `LEAGUE_ADMIN` system role to `SUPER_ADMIN`, so that condition can
  never be true for any account; and (b) `admin_assign_league_admin` /
  `admin_revoke_league_admin` always raise an exception by design ("League
  Administrator is the Super Admin role"), and `league_board_members` /
  `league_role_responsibilities` / `league_verification_requests` deny all
  API access outright (`qual: false` for every role) — these tables are
  reachable only with direct database/service-role access, never from this
  app. Push notifications (`get_push_preferences` / `set_push_preferences`
  / `set_push_clubs` / `set_push_match_reminder`, and the Super Admin's
  match-operations alert queue via `list_match_ops_notifications_admin` /
  `resend_match_ops_notification`) have now been reviewed and wired in.
  Actual push *delivery* (the Web Push HTTP request, signed with the VAPID
  private key per RFC 8291) already existed before this change, as two
  Edge Functions (`send-alerts`, `send-league-alerts`) driven by
  `pg_cron` jobs every 2–5 minutes; the private key is read from the
  `push_vapid_keys` table only inside those server-side functions (via the
  service-role key) and is never sent to the browser — only the public key
  in `config.js` is client-side. This repo's job was therefore to build the
  missing subscriber-facing preferences UI (alert categories, followed
  clubs, per-match one-hour reminders) and the admin review queue on top
  of delivery infrastructure that was already running. `queue_club_alert`
  / `queue_league_alert` / `alert_user` / `alert_role` / `alert_club_admins`
  / `alert_super_admins` and the `trg_alert_*` / `club_alert_on_*` triggers
  that call them are internal, trigger-invoked helpers (e.g. on a new
  fixture, goal, card, or kickoff) and fire automatically with no frontend
  wiring needed, the same pattern already confirmed for the disciplinary
  and standings triggers above. Platform broadcasts beyond these,
  audit/reporting and data-rights-request functions are still unreviewed
  and untouched by this repo's code; wiring them in is tracked here as
  ongoing work, one feature area at a time.
- A further review turned up a second class of gap, distinct from dead
  code: features that are only **half-built** on the database side, where
  a write-side `SECURITY DEFINER` function exists but there is no
  corresponding read path a legitimate caller could use. Match predictions
  (`submit_prediction` / `prediction_leaderboard`) were complete on both
  sides and have now been wired into the public viewer. Fan polls
  (`cast_poll_vote` / `poll_results`), match comments
  (`submit_match_comment`), and fan misconduct reports
  (`submit_fan_report`) are not: their tables (`polls`, `poll_options`,
  `poll_votes`, `match_comments`, `fan_reports`) all deny every row to
  both `anon` and `authenticated` directly (`qual: false`), and no
  `SECURITY DEFINER` function exists to list open polls with their
  options, list a match's approved comments, or list submitted fan
  reports for review. `poll_results` only works if the caller already
  knows a `poll_id`, which nothing in this app can discover; the same is
  true of `match_disputes` (the Super Admin's `decide_match_dispute`
  correctly checks `app_role() in ('SUPER_ADMIN','DEVELOPER')` and would
  work, but there is no function to list open disputes to decide on, and
  the table's only RLS read policy is gated on the same always-false
  `LEAGUE_ADMIN` condition documented above). These are left unbuilt
  rather than worked around, since a safe fix needs a new, carefully
  scoped read-only database function — a backend change, not a frontend
  wiring job — and is tracked here for a deliberate follow-up.
- Separately, this review confirmed that **`CLUB_ADMIN` is a structurally
  dead system role**, not just the one dead code path found earlier
  (`submit_team_sheet`'s forbidden `CLUB_ADMIN` branch). Both role-granting
  functions in this app — `set_user_role`'s allowed-role list
  (`SUPER_ADMIN, REFEREE, MEDIA_OFFICER, DISCIPLINARY_OFFICER,
  MATCH_COMMISSIONER, TEAM_OFFICIAL, MATCH_DATA_OPERATOR`) and
  `invite_user`'s identical list — omit `CLUB_ADMIN` entirely, so no
  account can ever be given that role through this app. That makes every
  function gated on `app_role() = 'CLUB_ADMIN'` permanently unreachable:
  `raise_match_dispute`, `respond_to_player_report`, and
  `club_player_reports`. These are documented here rather than wired up,
  since building UI for a role nobody can hold would be dead UI; if
  `CLUB_ADMIN` is meant to exist, it needs its own appointment path first
  (a backend decision, not a frontend one).
- Both player-transfer systems in this database are dead code for the same
  reason. `player_transfer_requests` (the richer of the two, with a
  current-club confirmation, a receiving-club confirmation, then a Super
  Admin decision) can never receive a first row:
  `submit_player_transfer_request` requires `system_role = 'CLUB_ADMIN'`,
  and so does the current-club/receiving-club branch of
  `confirm_player_transfer_request` — all permanently unreachable, same as
  above. `complete_player_transfer_request` always raises by design
  ("transfers complete automatically once the Super Admin approves them")
  — it is a guard, not something meant to be called. `squad_transfers`
  (an older, simpler table with just a from/to club and a pending
  decision) is even less complete: its own RLS denies every row to both
  `anon` and `authenticated`, and there is no insert/request function for
  it at all, only `decide_transfer` to approve or reject a row that
  nothing can ever create. `auto_return_expired_loans` (the existing
  `return-expired-loans` cron job) and the Super-Admin-callable
  `return_expired_loans` are correctly guarded and already wired at the
  database level, but have nothing to ever act on while submission is
  blocked. None of this was built into the UI, since there is nothing a
  real caller could do with it yet; re-opening either transfer pipeline
  needs a backend decision (most likely giving `CLUB_ADMIN` an
  appointment path, or adding a request function for `squad_transfers`)
  before a frontend screen would do anything.
- A further group of functions turned out to be fully complete and
  correctly guarded on both the write and read side, and have now been
  wired in: `admin_audit_feed`/`developer_audit_feed`/
  `admin_activity_audit_feed` (an audit log covering account-status,
  role, league-pause, result-change, league-verification, club-profile
  and export activity, shown to the Super Admin and separately to the
  Developer), `publish_platform_broadcast`/`get_platform_broadcast_history`
  (a Super Admin/Developer broadcast tool that reaches a chosen audience
  role in-app and reuses the Phase 4 push-delivery pipeline), and
  `review_role_access_request` (approves or rejects a pending role
  application and assigns the role itself). That last one needed a
  missing half completing: the review side and its `role_access_requests`
  read policy were ready, but nothing in this app ever created a request
  — `capture_role_access_request` only fires when a new Supabase Auth
  account's signup metadata carries `registration_type: 'role_request'`
  and `requested_role: 'REFEREE'`, and the sign-up form never sent that.
  The public sign-up form now has an "Apply to become a Match Official"
  option that sends it, completing the loop end to end.
- `analytics_summary` (usage counts from `app_events`) and
  `match_audit_entries`/`match_audit_trail` (a per-match drill-down, as
  distinct from the system-wide feeds above) remain unwired. The former
  needs `log_app_event` calls added at the events it already has a
  whitelist for (tab switches, predictions, favourites, match detail
  views) before it would show anything; the latter would sit naturally
  as a "history" view on an individual match once a screen exists to pick
  one match out for review. Both are tracked here as small, contained
  follow-ups rather than built into this pass.
- `submit_match_team_sheet` does not itself check whether a selected
  player is currently serving a disciplinary suspension — only that the
  player is an active, approved squad member for the right club and
  season. The team-sheet screen now flags suspended players and asks the
  Team Official to confirm before submitting one, but this is a
  client-side warning only; a fix at the database level (rejecting
  suspended players in the RPC itself) is tracked here as unfinished,
  since it changes a live, security-definer function and deserves its
  own careful change rather than a same-session patch.
- This review also found and fixed a GDPR self-service defect: `getVoterKey()`
  (the per-device anonymous identifier used for predictions, poll votes,
  match comments and fan reports) generated a random UUID or a
  timestamp-based fallback string, but `fan_my_data`/`fan_delete_my_data`
  (the fan-facing "view/delete my data" RPCs) require the key to match
  `^v2_[0-9a-f]{64}$`. A fan's own voter key would never have matched that
  pattern, silently making their data invisible and undeletable to them
  through those two functions, even though the functions themselves were
  complete and correctly guarded. `getVoterKey()` now generates a
  `v2_`-prefixed 64-character hex key from `crypto.getRandomValues`. With
  that fixed, a "My data" panel is now wired into the public app (view a
  summary of, or delete by category, the predictions/poll-votes/comments/
  reports tied to this device's key) and a parallel "My data" box is wired
  into every signed-in staff account's admin tools, covering
  `staff_my_data` (download a JSON export) and `staff_request_deletion`
  (submit an account-deletion request for a Technical Director to review).
  The one account that `staff_request_deletion` explicitly refuses to
  queue — the Super Admin / League Administrator mailbox
  `koromaalhajiabu0@gmail.com` — instead gets a direct
  `owner_delete_my_account` button with no review step, matching that
  function's own narrower, hardcoded scope. Separately, the Developer's
  account list now exposes `delete_user_account` (Developer-only; can only
  target the single Super Admin/League Administrator account) as a
  "Delete account" button next to Suspend/Restore.
- Wiring the above surfaced a real bug in `admin.js`: the helpers that
  inject each role's tools (`box()`, `devTabsBox()`, the new `myDataBox()`)
  all anchored themselves with
  `$('signedIn').insertBefore(el, $('signedIn').querySelector('.btns'))`.
  Once any injected section's own markup contained a nested element with
  class `btns` (as the new "My data" box's button row does),
  `querySelector('.btns')` could match that nested element instead of the
  page's fixed Sign-out row, and `insertBefore` throws when the reference
  node isn't a direct child of the node it's called on — breaking the
  entire admin tools panel for every signed-in role, not just Developer.
  Fixed by giving the Sign-out row a stable `id="signOutRow"` in
  `index.html` and anchoring all three helpers to that id instead of a
  class match.
- `club_registration_applications` and `club_profile_change_requests` are a
  further instance of the "half-built" pattern already documented above for
  polls/match comments/fan reports/match disputes/squad transfers:
  `review_club_registration_application` and `review_club_profile_change`
  are correctly guarded (`SUPER_ADMIN`/`DEVELOPER`) and would act correctly
  on a known row id, but both tables carry a blanket `deny_api_roles` RLS
  policy (`qual: false` for both `anon` and `authenticated`, with no
  exception for any role, Super Admin included) and neither has a listing
  RPC. Nobody — not even the Super Admin — can discover what rows exist to
  review. Nothing in this app could ever call `capture_club_registration_application`
  either, since (per the earlier `CLUB_ADMIN` finding) no account can hold
  a club-manager role to submit one. Left undocumented-but-dead rather than
  wired, pending a backend decision on how these rows would ever be
  created or listed.
- A further group of smaller fixes: `set_match_motm` (Man of the Match,
  previously only ever displayed via `motm_name`/`motm_jersey_number` on the
  match card, with nothing to set it) is now wired as a picker, grouped by
  club squad, shown to the main referee once their match has a final score
  and to the Super Admin from the live-match panel — matching the
  function's own guard, which refuses a Match Commissioner and any role
  other than the assigned referee or Super Admin. `toggle_favorite_club`
  (an account-level favourite club, as opposed to the existing
  device-only favourite) is now wired into the public app: favouriting
  still always writes to this device's local storage first, since most
  visitors use the app anonymously, but a signed-in account's favourites
  are now also synced to the server and pulled back in on sign-in, so a
  favourite set on one device appears on another. `admin_upsert_competition`
  (full competition CRUD — name, format, category, season, dates, venue)
  had no screen at all; competitions could previously only be created by
  direct database access. A "Competitions" section is now wired into the
  Super Admin tools, and this surfaced a real bug while testing it: the
  save handler cleared its own success message immediately after setting
  it, because `resetCompetitionForm()` (which blanks the status line
  as part of clearing the form for a new entry) ran *after* the message
  was set rather than before — fixed by reordering so the message is set
  last.
- `cup_ties` turned out to be the same "half-built" pattern documented
  above for polls/match comments/fan reports/match disputes/squad
  transfers/club registration applications: `admin_save_cup_tie` and
  `admin_advance_cup_tie` are correctly guarded (`SUPER_ADMIN`-only) and
  work correctly against a known tie id, but the table itself carries a
  blanket `deny_api_roles` RLS policy (`qual: false` for both `anon` and
  `authenticated`, no exception for any role) and there is no listing RPC.
  A cup-bracket admin screen was drafted and then deliberately not shipped
  once this was found: without any way to list existing ties, a Super
  Admin would have no way to see which brackets already exist, pick a
  "next tie" to chain a round into, or find the id needed to advance a
  tie's winner — the screen would always show "no ties yet" even after
  ties were saved, which is worse than not building it. Wiring this
  properly needs a listing RPC (or an RLS exception for Super Admin reads)
  added at the database level first.
- **A full sweep of every database function against every frontend call site
  found the most serious defect of this whole review: recording a match
  result had never actually worked.** `admin.js` called three RPC names —
  `record_match_result` (the Super Admin's "Enter a result" form and the
  "Live match" panel's "End match" button), `referee_submit_match_result`
  (the Referee's "End and submit score" button) and `approve_match_result`
  (the Super Admin's "Final scores awaiting approval" review queue) — and
  **none of the three exists in the database.** Every earlier round of
  Playwright testing in this project passed anyway, because the stub
  Supabase client used for those tests returns a generic success for any
  RPC name that isn't explicitly canned, so a call to a function that does
  not exist looks identical, in that harness, to one that succeeds. Only
  checking each call against the real database's function list (done for
  the first time in this pass) surfaced it. In production this would have
  made every one of those three buttons fail outright with a
  "function not found" error from Supabase.
  - For the Referee, this was a pure naming bug with a real, working
    function sitting right next to it: `referee_submit_final(p_match_id,
    p_home, p_away)` does exactly what "End and submit score" needs, and is
    correctly guarded to the match's active assigned main referee. Fixed by
    calling that function (with its real parameter names) instead.
  - For the Super Admin, there was no bug to fix — by design, the database
    does not let a Super Admin set a match's score or Full Time status at
    all. `guard_referee_scores` (trigger on `matches`) raises "A final
    score and Full Time status can only be set by the assigned main
    referee submission workflow" for any write to `home_score`/
    `away_score`/FT status outside of `apply_match_scores`, which itself is
    only ever invoked from inside the referee-only `referee_submit_final`/
    `change_match_result`/`reverse_match_result`. `guard_super_admin_match_clock`
    separately blocks a Super Admin from setting `match_status` to
    `LIVE`/`HT` or touching `match_minute` at all ("Only the referee
    starts, pauses and resumes a match."), and there is no `INSERT` policy
    on `match_events` for `SUPER_ADMIN` either, so the "Record event" form
    in that same panel could never have inserted a row. `approve_match_result`
    and the "Final scores awaiting approval" queue were reading for a
    `match_results.status = 'PENDING'` row that nothing can ever produce:
    `referee_submit_final` writes a result straight to `'CONFIRMED'`, with
    no pending stage (the `trg_alert_result_pending`/`trg_alert_result_returned`
    triggers still reference a PENDING/REJECTED flow, suggesting one
    existed at an earlier point in this project's history and was replaced
    by the instant-confirm referee workflow without the admin screen
    catching up). None of this is a gap that a new frontend wire-up can
    close — it is the system correctly enforcing one accountable source
    for every result. The "Enter a result" form, the "Final scores
    awaiting approval" queue, and the "Start match" / "Record event" /
    "End match" controls were removed from the Super Admin screen and
    replaced with a read-only live-match viewer (status, score, event
    list) plus the two backup actions the database does grant a Super
    Admin: setting the starting goalkeepers before kickoff
    (`set_match_goalkeepers`, which explicitly allows `SUPER_ADMIN`) and
    Man of the Match once a final score exists.
  - This is logged here as a reminder for any future backend change: a
    Playwright test against the stub harness proves the frontend code
    runs without throwing, not that the RPC it calls exists or is
    reachable by the role calling it. From here on, a new or changed RPC
    call should also be checked against the real function list (and its
    own guard conditions) before being considered wired, the way this
    sweep did, not just exercised against the stub.
- **Match audit trail and data exports were wired up for the Super Admin
  screen.** `match_audit_trail`/`match_audit_entries` and `export_data`
  already existed and already worked (both `SECURITY DEFINER`, both
  checking `app_role() = 'SUPER_ADMIN'` themselves) — nothing in the
  frontend ever called them. The Super Admin screen now has a "Match audit
  trail" box (pick a match, or leave it blank for the most recent changes
  across every match) and a "Data exports" box (matches / standings /
  suspensions / full backup, each downloaded as a JSON file via the
  browser's own download mechanism — no new network egress, no new table
  access beyond what `export_data` itself already reads). Every export
  call is itself logged by `export_data` to `export_audit`, same as
  before.
- **CLUB_ADMIN has been re-enabled and built out, by explicit product
  decision.** The database had a `CHECK` constraint
  (`user_profiles_no_club_admin_role`) that outright forbade any account
  from ever holding the `CLUB_ADMIN` role — a deliberate guard, not an
  oversight: the surrounding infrastructure (an RLS policy letting a club
  admin update their own `league_clubs` row, `raise_match_dispute`,
  `respond_to_player_report`, `submit_player_transfer_request`,
  `confirm_player_transfer_request`, `club_player_reports`,
  `decide_match_dispute`, `apply_approved_transfer`) was fully built and
  waiting behind it. The product owner explicitly asked for the guard to be
  removed and the feature completed. This also surfaced, and closed, two
  real gaps the guard had been masking:
  - **No one could ever list `match_disputes` or `player_transfer_requests`
    rows.** `decide_match_dispute` and `confirm_player_transfer_request`
    (the decision-side functions) already existed and worked, but nothing
    could list the rows to decide on — the only RLS SELECT policy on
    `match_disputes` checks `app_role() = 'LEAGUE_ADMIN'`, which `app_role()`
    can never return (it always remaps `LEAGUE_ADMIN` to `SUPER_ADMIN`), and
    `player_transfer_requests` denies all direct API access by design (its
    functions bypass RLS as `SECURITY DEFINER`, same pattern used
    throughout this app). Added `admin_match_disputes()` /
    `my_match_disputes()` and `admin_transfer_requests()` /
    `list_my_transfer_requests()` so the Super Admin and the raising/
    involved Club Admin can actually see what they're deciding on.
  - **`player_reports` had no way for anything to create a row in the first
    place.** `respond_to_player_report`/`club_player_reports` existed only
    for the club's side of a conversation that nothing could start. Added
    `admin_file_player_report` (Super Admin logs a report),`
    admin_share_player_report` (moves it to `SHARED_WITH_CLUB`, which the
    existing `stamp_player_report_times` trigger stamps and
    `trg_alert_report_shared` emails the club about), and
    `admin_close_player_report` (closes it with an outcome once the club
    has responded).
  - `set_user_role` now allows `CLUB_ADMIN` as an assignable role, and
    `set_team_official_club` was widened to also assign a club to a
    `CLUB_ADMIN` account (it already did this for `TEAM_OFFICIAL`).
  - The Super Admin screen gained three review panels — Match disputes,
    Player reports, Player transfer requests — and a new "Club Admin" role
    option with the same club-assignment control `TEAM_OFFICIAL` already
    had. A new Club Admin screen lets that role edit its own club's public
    profile, raise and track a match dispute, respond to reports shared
    about its club, and submit/confirm player transfers with the other
    club involved.
  - The transfer flow (`submit_player_transfer_request` →
    `confirm_player_transfer_request` by each club in turn →
    `confirm_player_transfer_request` by the Super Admin → the
    `apply_approved_transfer` trigger moves the player and completes the
    request automatically) was already fully designed; `
    complete_player_transfer_request` deliberately always raises an
    exception by design ("Transfers complete automatically once the Super
    Admin approves them") and was correctly left unused.
  - `league_admin_assignments`/the `LEAGUE_ADMIN` system role remain
    permanently dead by design (see the League administration note
    elsewhere in this file and in `admin.js`) — this work did not touch
    that; the `match_disputes` SELECT policy referencing it is dead code of
    the same kind and was worked around with a `SECURITY DEFINER` function
    rather than relied upon.
- Fan polls, match comment moderation, club registration/profile-change
  review, and direct squad transfers were wired up for the Super Admin
  screen, by explicit product decision (finish the dead-write-path
  features rather than remove them).
  - New `SECURITY DEFINER` functions (same pattern as every other RPC in
    this app — `SET search_path TO 'public'`, explicit
    `app_role() in ('SUPER_ADMIN','DEVELOPER')` checks inside the body,
    bypassing each table's blanket `deny_api_roles` `ALL`/`qual:false` RLS
    policy by design): `admin_create_poll`, `admin_close_poll`,
    `admin_list_polls`, `admin_list_match_comments`,
    `moderate_match_comment`, `admin_list_club_registration_applications`,
    `admin_list_club_profile_change_requests`, `request_squad_transfer`,
    `admin_list_squad_transfers`. Two functions are intentionally public
    (no role check, read-only, used by the fan-facing frontend):
    `open_polls` and `public_match_comments` — both already existed in the
    pattern of the pre-existing `poll_results`/`cast_poll_vote`/
    `submit_match_comment` functions they complement.
  - The Super Admin screen gained five new panels: Club applications
    (approve/reject/request-changes via the pre-existing
    `review_club_registration_application`, which deliberately does not
    auto-create a Club Admin account — club data stays centrally run by
    the Super Admin, sourced from FIFA Connect, so granting a Club Admin
    login after approval remains a separate manual step on the existing
    role-assignment screen), Club profile changes (approve/return via the
    pre-existing `review_club_profile_change`), "Move a player directly"
    (a Super-Admin-only correction tool — distinct from the
    club-to-club Player transfer requests flow — that calls
    `request_squad_transfer` then immediately `decide_transfer` with
    `p_approve:true` to complete the move in one action), Polls (create
    with free-text options, see live vote counts, close), and Match
    comments (approve/reject fan comments before they appear publicly).
- Single-elimination Cup Brackets were built out, by explicit product
  decision, closing the last roadmap item that needed a design choice.
  - The pre-existing `admin_save_cup_tie`, `admin_list_cup_ties`,
    `admin_advance_cup_tie`, and the public, read-only `cup_bracket`
    functions are now used by the frontend for the first time. No new
    database objects were needed for this piece.
  - The Super Admin screen gained a "Cup brackets" box: pick an active
    CUP competition (and optional season), see its ties round by round,
    add/edit a tie (round name, tie number, the fixture it's attached to,
    and optionally the next tie + HOME/AWAY slot the winner advances
    into), advance a winner once that fixture has a final score, and
    delete a tie. All validation (fixture belongs to the competition, the
    next tie belongs to the same cup/season, the winner name matches one
    of the two teams) is enforced inside the `SECURITY DEFINER` functions
    themselves, not just the UI.
  - The public app gained a read-only "Cup" tab: pick a competition, see
    the bracket grouped by round, with the recorded score and winner once
    the tie has been advanced.
- Fan polls and match comments were finished end-to-end (the admin side
  closed in the previous entry above): the public app now has a "Polls"
  tab (vote once per device via the existing anonymous voter-key, see
  live results after voting, using the pre-existing `open_polls` and
  `cast_poll_vote`) and a comments thread inside each match's expandable
  detail view (approved comments via the pre-existing `public_match_comments`,
  with a form to submit a new one via the pre-existing `submit_match_comment`,
  which is itself already rate-limited to 5 comments/hour per device and
  enforces a 1–280 character length server-side). No new database
  objects were needed for this piece either — these functions existed but
  had no caller until now.
- `log_app_event`/`analytics_summary` were wired up, closing the final
  roadmap item. `log_app_event` only accepts a fixed allow-list of event
  names and is rate-limited to 600 inserts/minute globally (both
  pre-existing, enforced server-side); the frontend now calls it for the
  subset of that allow-list with a real corresponding UI action in this
  app: `app_open` (page load), `tab_matches`/`tab_table`/`tab_teams`/
  `tab_players`/`tab_news` (tab switches — `tab_live`, `tab_cup`, and
  `tab_polls` have no slot in the fixed allow-list, so those tab switches
  are not logged), `favourite_club`, `match_details`, `prediction`, and
  `fan_comment`. `language_en`/`language_fr`/`language_kri`,
  `theme_light`/`theme_dark`, `tab_videos`, `tab_predict`, and
  `fan_report` remain unused because this app has no language switcher,
  theme toggle, videos tab, dedicated predictions tab, or fan-facing
  report-submission flow yet. The Super Admin screen gained an
  "Analytics" box showing daily event counts for a chosen window (7/30/90
  days) via `analytics_summary`, which was already Super-Admin/Developer
  -only and already aggregated `app_events` by day — it simply had no
  caller and therefore always showed zero data until now.
- There is no independent penetration test of this app or its backend.
- No automated dependency/SCA (software composition analysis) scanning is
  configured, because this app has no `package.json`/npm dependencies to
  scan — its only third-party code is the single pinned
  `@supabase/supabase-js` build loaded from jsDelivr in `index.html`.
- As a static site, GitHub Pages cannot add custom HTTP response headers, so
  `X-Frame-Options`/`frame-ancestors` clickjacking protection is not set by
  this app itself (the Content-Security-Policy `<meta>` tag cannot set
  `frame-ancestors` either; only a real HTTP response header can).

## Coordinated disclosure

We ask that you give us a reasonable window to address a reported issue
before discussing it publicly, and that you avoid accessing, modifying, or
deleting data belonging to real clubs, players, or league administrators
while investigating.
