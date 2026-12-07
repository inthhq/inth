/* oxlint-disable no-bitwise -- mulberry32 is defined on unsigned 32-bit words. */
/** A small seeded PRNG (mulberry32) for reproducible permutations in tests. */
export const seeded = function seeded(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d_2b_79_f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
	};
};

/** A shuffled copy (Fisher–Yates) driven by `random`. */
export const shuffle = function shuffle<T>(
	items: readonly T[],
	random: () => number
): T[] {
	const out = [...items];
	for (let i = out.length - 1; i > 0; i -= 1) {
		const j = Math.floor(random() * (i + 1));
		const a = out[i] as T;
		out[i] = out[j] as T;
		out[j] = a;
	}
	return out;
};
