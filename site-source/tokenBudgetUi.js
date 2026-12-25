// Token-usage labels for the model-menu pill, provider popup, and optgroups.
// The count is the tokens each provider API has reported. There is no local cap.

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
	const used = Number(row.used);
	if (!Number.isFinite(used) || used < 0) return '';
	return `${formatTokenCount(used)} used`;
}

export function tokenPillView(row) {
	if (!row) return { text: 'Tokens…', empty: false };
	const status = tokenStatusText(row);
	if (!status) return { text: `${row.label}: tokens`, empty: false };
	return { text: `${row.label}: ${status}`, empty: false };
}
