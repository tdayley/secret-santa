-- Claims are anonymous. Until now, everyone who could see a claim could also
-- see who made it, and the wish list page showed "Bobby is getting this".
-- Since you mostly buy for the person you drew, that gave the draw away.
--
-- Now nobody reads the claims table directly. Three functions stand in for it,
-- and none of them ever says who marked an item:
--   visible_claims(items) -> which of these items are marked, and whether by you
--   claim_item(item)      -> "I'm getting this"
--   unclaim_item(item)    -> undo your own mark
-- The rules are the same as before: not on your own list, only on lists of
-- people you share an exchange with, one claim per item, undo only your own.

drop policy "See claims on other people's items, never your own" on public.claims;
drop policy "Claim an item on someone else's list" on public.claims;
drop policy "Undo your own claim" on public.claims;
-- Row level security stays on with no policies, so the table is closed even if
-- a privilege is granted back by mistake.
revoke all on public.claims from public, anon, authenticated;

create function public.visible_claims(items uuid[])
returns table (item_id uuid, mine boolean)
language sql stable security definer set search_path = ''
as $$
	select c.item_id, c.claimed_by = (select auth.uid())
	from public.claims c
	where c.item_id = any (items)
		and public.can_see_claims(c.item_id);
$$;

create function public.claim_item(item uuid)
returns void
language plpgsql volatile security definer set search_path = ''
as $$
begin
	if (select auth.uid()) is null or not public.can_see_claims(item) then
		raise exception 'You can''t mark this item' using errcode = '42501';
	end if;
	-- A second claim on the same item fails with unique_violation (23505),
	-- which the app shows as "Someone just beat you to it!".
	insert into public.claims (item_id, claimed_by) values (item, (select auth.uid()));
end;
$$;

create function public.unclaim_item(item uuid)
returns void
language sql volatile security definer set search_path = ''
as $$
	delete from public.claims
	where item_id = item and claimed_by = (select auth.uid());
$$;

revoke execute on function public.visible_claims(uuid[]) from public, anon;
revoke execute on function public.claim_item(uuid) from public, anon;
revoke execute on function public.unclaim_item(uuid) from public, anon;
grant execute on function public.visible_claims(uuid[]) to authenticated;
grant execute on function public.claim_item(uuid) to authenticated;
grant execute on function public.unclaim_item(uuid) to authenticated;
