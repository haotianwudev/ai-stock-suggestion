-- Reply notifications: a row per "someone replied to you", shown in the
-- header bell, plus an optional email (sent by the server through Resend).
--
-- Who gets one (see notifyOnReply in server/src/notifications.js):
--   * the author of the post being replied to, and
--   * for a top-level reply in a forum thread, the thread's starter.
-- Never the person who wrote the reply.

create table if not exists public.notifications (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  type text not null default 'reply',
  thread_id bigint not null references public.forum_threads(id) on delete cascade,
  post_id bigint references public.forum_posts(id) on delete cascade,
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create index if not exists notifications_user_created_idx
  on public.notifications (user_id, created_at desc);

alter table public.notifications enable row level security;

create policy "Users can read their own notifications"
  on public.notifications for select
  using (user_id = auth.uid());

create policy "Users can mark their own notifications read"
  on public.notifications for update
  using (user_id = auth.uid());

grant select, insert, update, delete on public.notifications to app_server;
grant usage, select on sequence public.notifications_id_seq to app_server;

-- Per-user opt-out for reply emails (the bell is always on).
alter table public.profiles
  add column if not exists email_reply_notifications boolean not null default true;

-- app_server cannot read auth.users (by design). This hands it exactly one
-- thing: the email of one user id, so the server can send a reply email.
create or replace function public.notification_email(target uuid)
returns text
language sql
security definer
set search_path = ''
as $$
  select email from auth.users where id = target;
$$;

revoke all on function public.notification_email(uuid) from public, anon, authenticated;
grant execute on function public.notification_email(uuid) to app_server;
