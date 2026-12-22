// Token-budget labels for the model-menu pill, provider popup, and optgroups.
// Remaining is the community pool. "Out of credits" is only the provider flag:
// a pool that has been used up still shows "0 left".

export function formatTokenCount(n) {
	const v = Number(n);
	if (!Number.isFinite(v)) return '';
	if (v >= 1_000_000) {
		const m = v / 1_000_000;
		return `${m >= 10 ? Math.round(m) : Math.round(m * 10) / 10}M`.replace(/\.0M$/, 'M');
	}
	if (v >= 1000) {
		const k = v / 1000;
		return `${k >= 10 ? Math.round(k) : Math.round(k * 10) / 10}k`.replace(/\.0k$/, 'k');
	}
	return String(Math.round(v));
}

export function tokenStatusText(row) {
	if (!row) return '';
	if (row.outOfCredits) return 'out of credits';
	if (row.remaining == null) return '';
	if (row.remaining <= 0) return '0 left';
	return `${formatTokenCount(row.remaining)} left`;
}

export function tokenPillView(row) {
	if (!row) return { text: 'Tokens…', empty: false };
	if (row.outOfCredits) return { text: `${row.label}: out of credits`, empty: true };
	if (row.remaining == null) return { text: `${row.label}: tokens`, empty: false };
	return {
		text: `${row.label}: ${formatTokenCount(row.remaining)} left`,
		empty: Number(row.remaining) <= 0,
	};
}

export function tokenRowIsEmpty(row) {
	return !!(row && (row.outOfCredits || row.remaining === 0));
}
