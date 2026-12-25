// Remaining-amount labels for the model-menu pill, provider popup, and optgroups.
// The number is whatever the provider API reported. A /min value is the current
// rate-limit window, not an account balance. There is no local cap.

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

export function formatUsd(n) {
	const v = Number(n);
	if (!Number.isFinite(v)) return '';
	return `$${v.toFixed(2)}`;
}

export function tokenStatusText(row) {
	if (!row) return '';
	if (row.remaining == null) return row.remainingChecked ? 'not reported' : '';
	if (row.remainingUnit === 'usd') return `${formatUsd(row.remaining)} left`;
	const count = formatTokenCount(row.remaining);
	if (!count) return '';
	if (row.remainingKind === 'rate-limit') {
		return row.remainingWindow === 'minute' ? `${count} left/min` : `${count} left in window`;
	}
	return `${count} left`;
}

export function tokenPillView(row) {
	if (!row) return { text: 'Tokens…', empty: false };
	const status = tokenStatusText(row);
	if (!status) return { text: `${row.label}: tokens`, empty: false };
	return { text: `${row.label}: ${status}`, empty: false };
}
