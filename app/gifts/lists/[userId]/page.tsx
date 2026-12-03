import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import ClaimableList, { type Claim } from '@/components/gifts/ClaimableList';
import { withPhotoUrls } from '@/lib/photos';
import { createClient } from '@/lib/supabase/server';
import { ITEM_COLUMNS, UUID, type WishlistItem } from '@/lib/wishlist';
import { giftsBase } from '@/lib/gifts-base';
import { at } from '@/lib/gifts-path';

export const metadata: Metadata = {
	title: 'Wish list · Secret Santa',
};

type Props = {
	params: Promise<{ userId: string }>;
	// The exchange page this list was opened from, so "Back" can return there.
	searchParams: Promise<{ from?: string }>;
};

// Someone else's wish list. The database only returns it if you share an exchange with them.
export default async function MemberWishlist({ params, searchParams }: Props) {
	const base = await giftsBase();
	const { userId } = await params;
	const { from } = await searchParams;
	if (!UUID.test(userId)) notFound();

	const supabase = await createClient();
	const { data: auth } = await supabase.auth.getClaims();
	const me = auth?.claims?.sub;
	if (!me) redirect(at(base, '/login'));
	if (userId === me) redirect(at(base, '/wishlist'));

	const { data: profile } = await supabase.from('profiles').select('display_name').eq('id', userId).maybeSingle();
	if (!profile) notFound();

	const { data } = await supabase
		.from('wishlist_items')
		.select(ITEM_COLUMNS)
		.eq('user_id', userId)
		.order('position')
		.order('created_at');
	const items = await withPhotoUrls(supabase, (data ?? []) as WishlistItem[]);

	// What's been marked. The database only says whether each mark is yours,
	// never who made it, and never returns claims on your own items. This page
	// is never shown to the list's owner anyway (they're redirected above).
	const claims: Record<string, Claim> = {};
	if (items.length > 0) {
		const { data: claimRows, error } = await supabase.rpc('visible_claims', { items: items.map((i) => i.id) });
		if (error) console.error('visible_claims failed:', error.message);
		(claimRows ?? []).forEach((c: { item_id: string; mine: boolean }) => {
			claims[c.item_id] = { mine: c.mine };
		});
	}

	// Where "Back" goes: the exchange this list was opened from, or else the one
	// exchange you share with this person. The database only returns memberships
	// of exchanges you're in, so these are exactly the exchanges you share.
	const { data: shared } = await supabase.from('memberships').select('group_id, groups(name)').eq('user_id', userId);
	const exchanges = (shared ?? []).map((m) => ({
		id: m.group_id as string,
		name: (m.groups as unknown as { name: string } | null)?.name ?? null,
	}));
	const backTo = exchanges.find((g) => g.id === from) ?? (exchanges.length === 1 ? exchanges[0] : null);

	return (
		<div className="gx-page">
			{backTo ? (
				<Link className="gx-back" href={at(base, `/groups/${backTo.id}`)}>
					<span aria-hidden="true">←</span> {backTo.name ?? 'Back to the exchange'}
				</Link>
			) : (
				<Link className="gx-back" href={at(base, '/')}>
					<span aria-hidden="true">←</span> All exchanges
				</Link>
			)}
			<h1 className="gx-title">{profile.display_name}&apos;s wish list</h1>
			{items.length === 0 ? (
				<div className="gx-empty">
					<span className="emoji" aria-hidden="true">🤷</span>
					<strong>Nothing here yet</strong>
					<p>{profile.display_name} hasn&apos;t added anything. Maybe give them a nudge?</p>
				</div>
			) : (
				<>
					<p className="gx-lead">Their favorites are at the top. Mark what you&apos;re getting so nobody doubles up.</p>
					<ClaimableList items={items} claims={claims} listUserId={userId} ownerName={profile.display_name} />
				</>
			)}
		</div>
	);
}
