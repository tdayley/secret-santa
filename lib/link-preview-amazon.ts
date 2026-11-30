// Amazon product pages have no Open Graph tags and no schema.org data, so the
// generic link preview only finds the page title. These read Amazon's own
// markup instead: the product title, the main photo and the buy-box price.
// Short links (a.co, amzn.to) redirect to these same pages.

export function isAmazonPage(url: URL) {
	return /(^|\.)amazon\.[a-z]{2,3}(\.[a-z]{2})?$/i.test(url.hostname);
}

function escapeRe(s: string) {
	return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function decodeEntities(s: string) {
	return s.replace(/&(#x[0-9a-f]+|#[0-9]+|amp|quot|apos|lt|gt|nbsp);/gi, (_, e: string) => {
		const lower = e.toLowerCase();
		if (lower.startsWith('#x')) return String.fromCodePoint(parseInt(lower.slice(2), 16));
		if (lower.startsWith('#')) return String.fromCodePoint(parseInt(lower.slice(1), 10));
		return ({ amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' } as Record<string, string>)[lower];
	});
}

// The opening tag of the first element whose `attr` is exactly `value`.
// Quoted attribute values may contain ">" (Amazon's onload scripts do).
function tagWith(html: string, attr: string, value: string): string | null {
	const inTag = `(?:[^>"]|"[^"]*")*`;
	const re = new RegExp(`<[a-z]${inTag}\\s${attr}="${escapeRe(value)}"${inTag}>`, 'i');
	return re.exec(html)?.[0] ?? null;
}

function attrOf(tag: string | null, name: string): string | null {
	if (!tag) return null;
	const m = new RegExp(`\\s${escapeRe(name)}="([^"]*)"`, 'i').exec(tag);
	return m ? decodeEntities(m[1]).trim() || null : null;
}

function title(html: string): string | null {
	const m = /\sid="productTitle"[^>]*>([^<]*)</i.exec(html);
	const text = m ? decodeEntities(m[1]).replace(/\s+/g, ' ').trim() : '';
	return text ? text.slice(0, 200) : null;
}

function image(html: string): string | null {
	for (const id of ['landingImage', 'imgBlkFront', 'ebooksImgBlkFront']) {
		const tag = tagWith(html, 'id', id);
		if (!tag) continue;
		const hires = attrOf(tag, 'data-old-hires');
		if (hires) return hires;
		// {"https://...SY355_.jpg": [355, 222], ...}: take the biggest.
		try {
			const sizes = JSON.parse(attrOf(tag, 'data-a-dynamic-image') ?? '{}') as Record<string, [number, number]>;
			const biggest = Object.entries(sizes).sort(([, a], [, b]) => b[0] * b[1] - a[0] * a[1])[0];
			if (biggest) return biggest[0];
		} catch {
			// fall through to src
		}
		const src = attrOf(tag, 'src');
		if (src && !src.startsWith('data:')) return src;
	}
	return null;
}

// "1.299,00 €" (European style) -> "1299.00"; "$1,299.00" is left for toCents.
function normalizePrice(text: string): string {
	const n = text.replace(/[^0-9.,]/g, '');
	return /^\d{1,3}(\.\d{3})*,\d{2}$|^\d+,\d{2}$/.test(n) ? n.replace(/\./g, '').replace(',', '.') : n;
}

// The price of the item itself. The page lists dozens of other prices
// (other formats, related items), so only the buy box is trusted.
function price(html: string): string | null {
	const fromInput =
		attrOf(tagWith(html, 'id', 'twister-plus-price-data-price'), 'value') ??
		attrOf(tagWith(html, 'name', 'items[0.base][customerVisiblePrice][amount]'), 'value') ??
		attrOf(tagWith(html, 'id', 'attach-base-product-price'), 'value');
	if (fromInput) return fromInput;
	const m = /priceToPay[^"]*"[^>]*>\s*<span class="a-offscreen">\s*([^<]*\d[^<]*)</i.exec(html);
	return m ? normalizePrice(decodeEntities(m[1])) : null;
}

export function fromAmazon(html: string): { title: string | null; image: string | null; price: string | null } {
	return { title: title(html), image: image(html), price: price(html) };
}
