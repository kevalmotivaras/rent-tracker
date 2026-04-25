# SplitNest (Rent + WiFi Tracker)

A lightweight web app to track monthly rent and WiFi bill splitting with fixed members.

## Features

- Add and remove household members.
- Keep one shared member list across all months.
- Set room-based rent due per member.
- Set monthly WiFi total and view automatic per-person split.
- Mark each member as paid or unpaid.
- Store payment date for each member and bill type.
- One-click "Create Next Month from Previous" to copy monthly amounts and reset all payment statuses.
- Open or create any month (including previous months) from the month picker.
- Data is saved locally in the browser using `localStorage`.
- Optional Supabase cloud sync (manual Save to Cloud / Load from Cloud).

## Run

Open `index.html` in any modern browser.

## Notes

- Currency display is generic `$`.
- Data remains on the same browser profile/device.
- If Supabase is connected, the app auto-loads cloud data and auto-saves local changes.

## Supabase Setup

The app already has this project URL configured:

- `https://haqbwcjqveibyshfzmzs.supabase.co`

To enable cloud sync, use your Supabase anon key in the app UI and create this table in SQL editor:

```sql
create table if not exists public.splitnest_state (
	id text primary key,
	payload jsonb not null,
	updated_at timestamptz default now()
);

alter table public.splitnest_state enable row level security;

create policy "Allow anon read/write split state"
on public.splitnest_state
for all
to anon
using (true)
with check (true);
```

If you prefer stricter security, replace the policy with authenticated-only access and add sign-in later.
