# SLFA League App

Public league app for the Sierra Leone Football Association, with three panels:
the public viewers panel (default), the league administrators panel, and the developer panel.

Connected to the SLFA Supabase project (White lion Tech Solutions, eu-west-1).
Settings are in `config.js`. Only the publishable key is used in the browser.

## Files

- `index.html` / `styles.css` — markup and styling.
- `config.js` — public connection settings (Supabase URL, publishable key, VAPID key).
- `app-boot.js` — creates the single shared Supabase client (`window.slfaDb`), loaded before every other script.
- `install.js` — "Install app" / Add to Home Screen handling.
- `sky-theme.js` — the dawn/afternoon/dusk/night background theme.
- `public.js` — the public viewer (live, matches, table, teams, players, news, alerts, match predictions, and a "My data" panel to view or delete the predictions/poll-votes/comments/reports linked to this device). Favourite clubs are always remembered on this device, and also sync to the account when signed in.
- `admin.js` — role-based tools for the Super Admin (including seasons, competition divisions and promotion/relegation, competition CRUD, the match-operations alert queue, Match Official applications, platform broadcasts and the audit log), Referee (including Man of the Match), Media Officer, Team Official, Disciplinary Officer, and Technical Director (Developer, including the developer audit trail and account deletion). Every signed-in account also gets a "My data" box to download its own data or request account deletion.
- `auth-ui.js` — sign in, create account (with an optional application to become a Match Official), sign out, and the signed-in name/role display.
- `sw.js` / `manifest.json` — offline app shell and push notifications.

See [SECURITY.md](SECURITY.md) for the security policy and [LICENSE](LICENSE) for usage terms.
