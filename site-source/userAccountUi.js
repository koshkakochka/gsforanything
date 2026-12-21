/**
 * Compact account button, sign-in modal, and My Scenes list.
 * Desktop header always; the VR dock button is shown only while presenting.
 */

const state = {
	user: null,
	providers: { google: false, x: false },
	googleClientId: "",
	scenes: [],
};

function el(tag, attrs = {}, children = []) {
	const node = document.createElement(tag);
	for (const [key, value] of Object.entries(attrs)) {
		if (key === "className") node.className = value;
		else if (key === "text") node.textContent = value;
		else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value);
		else if (value != null) node.setAttribute(key, value);
	}
	for (const child of children) node.append(child);
	return node;
}

async function api(path, options = {}) {
	const res = await fetch(path, { credentials: "include", ...options });
	const data = await res.json().catch(() => ({}));
	if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
	return data;
}

function ensureModal() {
	let modal = document.getElementById("gs-account-modal");
	if (modal) return modal;
	modal = el("div", { id: "gs-account-modal", "aria-hidden": "true" });
	modal.innerHTML = `
		<div id="gs-account-card" role="dialog" aria-labelledby="gs-account-title">
			<div class="gs-account-head">
				<h3 id="gs-account-title">Account</h3>
				<button type="button" id="gs-account-close">Close</button>
			</div>
			<div id="gs-account-body"></div>
		</div>`;
	document.body.appendChild(modal);
	modal.addEventListener("click", (event) => { if (event.target === modal) closeAccount(); });
	modal.querySelector("#gs-account-close").addEventListener("click", closeAccount);
	return modal;
}

function closeAccount() {
	const modal = document.getElementById("gs-account-modal");
	if (!modal) return;
	modal.classList.remove("visible");
	modal.setAttribute("aria-hidden", "true");
}

function providerNote() {
	const missing = [];
	if (!state.providers.google) missing.push("Google");
	if (!state.providers.x) missing.push("X");
	if (!missing.length) return "";
	return `${missing.join(" and ")} sign-in ${missing.length > 1 ? "are" : "is"} not configured on this server yet.`;
}

async function refreshAccount() {
	const data = await api("/api/auth/me");
	state.user = data.user;
	state.providers = data.providers || { google: false, x: false };
	state.googleClientId = data.googleClientId || "";
	if (state.user) {
		const mine = await api("/api/my-scenes");
		state.scenes = mine.scenes || [];
	} else {
		state.scenes = [];
	}
	paintButtons();
	paintShareChoice();
	if (document.getElementById("gs-account-modal")?.classList.contains("visible")) renderModal();
	window.gsAccountScenes?.refreshCommunity?.();
	return state;
}

function paintButtons() {
	for (const btn of document.querySelectorAll("[data-account-open]")) {
		btn.textContent = state.user ? (state.user.name || "Account") : "Sign in";
		btn.title = state.user ? "Account and my scenes" : "Sign in";
	}
	const vr = document.getElementById("gs-account-vr");
	if (vr) vr.hidden = !document.body.classList.contains("gs-xr-presenting") && !window.renderer?.xr?.isPresenting;
}

function loadGoogleScript() {
	if (window.google?.accounts?.id) return Promise.resolve();
	return new Promise((resolve, reject) => {
		const existing = document.querySelector("script[data-gs-google]");
		if (existing) {
			existing.addEventListener("load", () => resolve());
			existing.addEventListener("error", () => reject(new Error("Google sign-in failed to load")));
			return;
		}
		const script = document.createElement("script");
		script.src = "https://accounts.google.com/gsi/client";
		script.async = true;
		script.dataset.gsGoogle = "1";
		script.onload = () => resolve();
		script.onerror = () => reject(new Error("Google sign-in failed to load"));
		document.head.appendChild(script);
	});
}

async function signInGoogle() {
	if (!state.providers.google || !state.googleClientId) throw new Error("Google sign-in is not configured");
	await loadGoogleScript();
	window.google.accounts.id.initialize({
		client_id: state.googleClientId,
		callback: async (response) => {
			try {
				await api("/api/auth/google", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ credential: response.credential }),
				});
				await refreshAccount();
			} catch (err) {
				const note = document.getElementById("gs-account-note");
				if (note) note.textContent = err.message;
			}
		},
	});
	const host = document.getElementById("gs-google-btn");
	if (host) {
		host.replaceChildren();
		window.google.accounts.id.renderButton(host, { theme: "outline", size: "large", text: "signin_with" });
	}
}

async function signOut() {
	await api("/api/auth/logout", { method: "POST" });
	await refreshAccount();
}

function renderModal() {
	const body = document.getElementById("gs-account-body");
	if (!body) return;
	body.replaceChildren();
	if (!state.user) {
		body.append(el("p", { className: "gs-account-note", text: "Sign in to keep your scenes on your account." }));
		if (state.providers.google) {
			const google = el("div", { id: "gs-google-btn" });
			body.append(google);
			signInGoogle().catch((err) => {
				google.textContent = err.message;
			});
		}
		if (state.providers.x) {
			body.append(el("a", { className: "gs-account-x", href: "/api/auth/x/start", text: "Sign in with X" }));
		}
		const note = providerNote();
		if (note) body.append(el("p", { id: "gs-account-note", className: "gs-account-note", text: note }));
		return;
	}
	const profile = el("div", { className: "gs-account-profile" });
	if (state.user.avatarUrl) profile.append(el("img", { src: state.user.avatarUrl, alt: "" }));
	const who = el("div");
	who.append(el("b", { text: state.user.name || "GS user" }));
	who.append(el("span", { text: `${state.user.handle ? "@" + state.user.handle + " · " : ""}${state.user.provider || "account"}` }));
	profile.append(who);
	profile.append(el("button", { type: "button", text: "Sign out", onClick: () => signOut().catch(() => {}) }));
	body.append(profile);
	body.append(el("h4", { text: "My Scenes" }));
	if (!state.scenes.length) body.append(el("p", { className: "gs-account-note", text: "No scenes on this account yet." }));
	for (const scene of state.scenes) {
		const row = el("div", { className: "gs-account-scene" });
		row.append(el("b", { text: scene.name || "Untitled" }));
		const actions = el("div", { className: "gs-account-actions" });
		actions.append(el("a", { href: scene.editorUrl || `/e/${scene.id}`, text: "Open" }));
		actions.append(el("button", { type: "button", text: "Update with current scene", onClick: () => updateScene(scene) }));
		actions.append(el("button", { type: "button", text: "Copy link", onClick: () => navigator.clipboard?.writeText(scene.viewUrl || `${location.origin}/s/${scene.id}`) }));
		actions.append(el("button", { type: "button", text: "Delete", onClick: () => deleteScene(scene) }));
		row.append(actions);
		body.append(row);
	}
}

async function updateScene(scene) {
	const apiScenes = window.gsAccountScenes;
	if (!apiScenes?.update) return;
	await apiScenes.update(scene);
	await refreshAccount();
}

async function deleteScene(scene) {
	const name = scene.name || "this scene";
	const message = `Delete "${name}" from Community? The share link will stop working.`;
	const ok = typeof window.gsConfirm === "function"
		? await window.gsConfirm(message, { title: "Delete scene", okLabel: "Delete", cancelLabel: "Cancel", danger: true })
		: false;
	if (!ok) return;
	try {
		await api(`/api/community-scenes/${encodeURIComponent(scene.id)}`, { method: "DELETE" });
		await refreshAccount();
		window.gsAccountScenes?.refreshCommunity?.();
	} catch (err) {
		const text = (err && err.message) || "Could not delete this scene";
		if (typeof window.gsAlert === "function") window.gsAlert(text, { title: "Could not delete scene" });
	}
}

function paintShareChoice() {
	const host = document.getElementById("gs-share-account");
	if (!host) return;
	host.replaceChildren();
	if (!state.user) return;
	const currentId = window.gsAccountScenes?.currentId?.();
	const ownsCurrent = currentId && state.scenes.some((scene) => scene.id === currentId);
	host.append(el("p", { className: "gs-account-note", text: ownsCurrent ? "This scene is on your account." : "Upload as a new scene, or update one of yours." }));
	if (ownsCurrent) {
		host.append(el("button", { type: "button", text: "Update existing scene", onClick: () => window.gsAccountScenes.update({ id: currentId, name: window.gsAccountScenes.currentName?.() }) }));
	} else if (state.scenes.length) {
		const select = el("select", { id: "gs-share-update-target" });
		for (const scene of state.scenes) select.append(el("option", { value: scene.id, text: scene.name || scene.id }));
		host.append(select);
		host.append(el("button", { type: "button", text: "Update existing scene", onClick: () => {
			const id = select.value;
			const scene = state.scenes.find((item) => item.id === id);
			if (scene) window.gsAccountScenes.update(scene);
		} }));
	}
	host.append(el("button", { type: "button", text: "Upload as new scene", onClick: () => window.gsAccountScenes.uploadNew?.() }));
}

export function openAccount() {
	const modal = ensureModal();
	modal.classList.add("visible");
	modal.setAttribute("aria-hidden", "false");
	renderModal();
	refreshAccount().catch(() => renderModal());
}

export function accountOwns(id) {
	return !!(state.user && id && state.scenes.some((scene) => scene.id === id));
}

export function installAccountUi() {
	if (document.getElementById("gs-account-style")) return;
	const style = document.createElement("style");
	style.id = "gs-account-style";
	style.textContent = `
		#gs-account-btn, #gs-account-vr { border: 0; border-radius: 8px; padding: 6px 8px; background: rgba(255,255,255,0.1); color: #fff; cursor: pointer; font: inherit; white-space: nowrap; flex: 0 0 auto; }
		#desktop-chat-header-buttons #gs-account-btn { width: auto; max-width: 88px; height: 24px; padding: 0 8px; font-size: 12px; overflow: hidden; text-overflow: ellipsis; }
		html.gs-phone #desktop-chat-header-buttons #gs-account-btn { width: auto; max-width: 120px; height: 44px; padding: 0 12px; font-size: 14px; }
		#desktop-chat-header:has(#gs-account-btn) #gs-menu-nav { max-width: calc(100% - 168px); }
		/* Query the chat window, not the header: a container cannot restyle
		   itself. Default 380px cannot fit Sign in beside Re-run and VR, so
		   the dock drops to its own row and Sign in stays with the window buttons. */
		@container desktop-chat (max-width: 460px) {
			#desktop-chat-header:has(#gs-account-btn) { flex-wrap: wrap; }
			#desktop-chat-header:has(#gs-account-btn) #gs-menu-nav { margin-right: 0; }
			#desktop-chat-header:has(#gs-account-btn) #desktop-chat-header-buttons { margin-left: auto; }
			#desktop-chat-header:has(#gs-account-btn) #gs-dock {
				order: 3;
				flex: 1 0 100%;
				margin: 4px 0 0 !important;
				justify-content: flex-start;
				flex-wrap: wrap;
			}
		}
		#gs-menu-current-tab { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
		#gs-account-vr[hidden] { display: none !important; }
		#gs-account-modal { display: none; position: fixed; inset: 0; background: rgba(0,0,0,0.45); z-index: 4000; align-items: center; justify-content: center; }
		#gs-account-modal.visible { display: flex; }
		#gs-account-card { width: min(440px, 92vw); max-height: 86vh; overflow: auto; background: #1c1e2a; color: #fff; border-radius: 14px; padding: 16px; }
		.gs-account-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
		.gs-account-head h3, #gs-account-body h4 { margin: 0 0 8px; }
		.gs-account-note { color: rgba(255,255,255,0.72); font-size: 13px; line-height: 1.4; }
		.gs-account-profile { display: flex; gap: 10px; align-items: center; margin-bottom: 12px; }
		.gs-account-profile img { width: 40px; height: 40px; border-radius: 50%; }
		.gs-account-profile span { display: block; color: rgba(255,255,255,0.7); font-size: 12px; }
		.gs-account-x, #gs-account-body button, #gs-share-account button { display: inline-flex; margin: 6px 6px 0 0; border: 0; border-radius: 8px; padding: 8px 10px; background: #3a3c4e; color: #fff; text-decoration: none; cursor: pointer; font: inherit; }
		.gs-account-scene { border-top: 1px solid rgba(255,255,255,0.08); padding: 8px 0; }
		#gs-share-account { margin-top: 8px; }
		#gs-share-account select { width: 100%; margin-top: 6px; }
	`;
	document.head.appendChild(style);
	const header = document.getElementById("desktop-chat-header-buttons");
	if (header && !document.getElementById("gs-account-btn")) {
		const btn = el("button", { type: "button", id: "gs-account-btn", "data-account-open": "1", text: "Sign in" });
		btn.addEventListener("click", openAccount);
		header.prepend(btn);
	}
	const dock = document.getElementById("gs-dock");
	if (dock && !document.getElementById("gs-account-vr")) {
		const vr = el("button", { type: "button", id: "gs-account-vr", className: "gs-dock-btn", "data-account-open": "1", text: "Account", hidden: "true" });
		vr.addEventListener("click", openAccount);
		dock.append(vr);
	}
	const share = document.getElementById("dchat-share");
	if (share && !document.getElementById("gs-share-account")) {
		const box = el("div", { id: "gs-share-account" });
		share.prepend(box);
	}
	window.gsAccount = { refresh: refreshAccount, owns: accountOwns, open: openAccount, user: () => state.user };
	refreshAccount().catch(() => paintButtons());
	setInterval(() => {
		const vr = document.getElementById("gs-account-vr");
		if (!vr) return;
		const presenting = document.body.classList.contains("gs-xr-presenting") || !!window.renderer?.xr?.isPresenting;
		vr.hidden = !presenting;
	}, 1500);
}
