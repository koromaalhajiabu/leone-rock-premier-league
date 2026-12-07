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

## Known, tracked gaps

This is a small, actively developed app rather than a hardened enterprise
system. At the time of writing:

- Supabase's built-in leaked-password protection (HaveIBeenPwned check) has
  not been confirmed enabled on this project.
- There is no independent penetration test of this app or its backend.
- No automated dependency/SCA (software composition analysis) scanning is
  configured yet for the single pinned front-end dependency
  (`@supabase/supabase-js`, loaded from jsDelivr).
- As a static site, GitHub Pages cannot add custom HTTP response headers, so
  `X-Frame-Options`/`frame-ancestors` clickjacking protection is not set by
  this app itself (the Content-Security-Policy `<meta>` tag cannot set
  `frame-ancestors` either; only a real HTTP response header can).

## Coordinated disclosure

We ask that you give us a reasonable window to address a reported issue
before discussing it publicly, and that you avoid accessing, modifying, or
deleting data belonging to real clubs, players, or league administrators
while investigating.
