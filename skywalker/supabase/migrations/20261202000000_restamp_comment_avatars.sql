-- Changing your avatar on the Account page re-stamps your comments.
-- `stamp_section_comment` copies the avatar into `author_avatar` only on
-- insert, so without this, other readers kept seeing a member's old avatar on
-- their older comments (the client already shows your own comments with your
-- current pick, see `commentAvatarFor` in src/lib/avatars.js).
--
-- Updating `author_avatar` directly is safe: the stamp trigger is
-- `before insert` only, so it doesn't re-run and touch the other columns.

create or replace function public.restamp_comment_avatars()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if new.raw_user_meta_data ->> 'avatar' is distinct from old.raw_user_meta_data ->> 'avatar' then
    update public.section_comments
       set author_avatar = new.raw_user_meta_data ->> 'avatar'
     where user_id = new.id
       and not is_guest
       and author_avatar is distinct from new.raw_user_meta_data ->> 'avatar';
  end if;
  return new;
end;
$$;

-- Trigger functions only; nobody calls it directly (as in advisor_fixes).
revoke execute on function public.restamp_comment_avatars() from public, anon, authenticated;

drop trigger if exists on_auth_user_avatar_change on auth.users;
create trigger on_auth_user_avatar_change
  after update of raw_user_meta_data on auth.users
  for each row execute function public.restamp_comment_avatars();

-- Backfill comments stamped before an avatar change.
update public.section_comments c
   set author_avatar = u.raw_user_meta_data ->> 'avatar'
  from auth.users u
 where u.id = c.user_id
   and not c.is_guest
   and c.author_avatar is distinct from u.raw_user_meta_data ->> 'avatar';
