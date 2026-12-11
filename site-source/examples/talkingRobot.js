// Example scene: a robot you type to. Loaded from Scenes → Example: Talking robot.
// The same source is published to the dev community. No network, storage, or eval.

export const TALKING_ROBOT_CODE = `const robot = new THREE.Group();
robot.position.set(0, 0, 0);
robot.scale.setScalar(0.72);
scene.add(robot);

scene.add(new THREE.AmbientLight(0xffffff, 0.75));
const sun = new THREE.DirectionalLight(0xffffff, 1.05);
sun.position.set(2.2, 4, 3);
scene.add(sun);

const floor = new THREE.Mesh(
	new THREE.CircleGeometry(2.4, 40),
	new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.95 })
);
floor.rotation.x = -Math.PI / 2;
scene.add(floor);

const body = new THREE.Mesh(
	new THREE.BoxGeometry(0.72, 0.78, 0.42),
	new THREE.MeshStandardMaterial({ color: 0x2563eb, metalness: 0.25, roughness: 0.45 })
);
body.position.y = 0.72;
robot.add(body);

const head = new THREE.Group();
head.position.set(0, 1.38, 0);
robot.add(head);
head.add(new THREE.Mesh(
	new THREE.BoxGeometry(0.56, 0.42, 0.4),
	new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.4 })
));

const faceCanvas = document.createElement('canvas');
faceCanvas.width = 256;
faceCanvas.height = 160;
const faceCtx = faceCanvas.getContext('2d');
const faceTex = new THREE.CanvasTexture(faceCanvas);
const screen = new THREE.Mesh(
	new THREE.PlaneGeometry(0.44, 0.28),
	new THREE.MeshBasicMaterial({ map: faceTex })
);
screen.position.z = 0.21;
head.add(screen);

const bubbleCanvas = document.createElement('canvas');
bubbleCanvas.width = 640;
bubbleCanvas.height = 280;
const bubbleCtx = bubbleCanvas.getContext('2d');
const bubbleTex = new THREE.CanvasTexture(bubbleCanvas);
const bubbleMat = new THREE.SpriteMaterial({ map: bubbleTex, transparent: true, depthTest: false });
const bubble = new THREE.Sprite(bubbleMat);
bubble.position.set(0, 0.48, 0);
bubble.scale.set(2.15, 0.94, 1);
bubble.visible = false;
head.add(bubble);

let emotion = 'neutral';
let fullText = '';
let shown = 0;
let mouth = 0;
let talkLeft = 0;
let bubbleAlpha = 0;
let blink = 0;
let nextBlink = 2.2;

function wrapLines(text) {
	bubbleCtx.font = '600 32px sans-serif';
	const words = String(text || '').split(/\\s+/).filter(Boolean);
	const lines = [];
	let line = '';
	for (const word of words) {
		const trial = line ? line + ' ' + word : word;
		if (bubbleCtx.measureText(trial).width > 560 && line) {
			lines.push(line);
			line = word;
		} else {
			line = trial;
		}
	}
	if (line) lines.push(line);
	return lines.slice(0, 4);
}

function drawBubble() {
	bubbleCtx.clearRect(0, 0, 640, 280);
	if (!fullText || bubbleAlpha <= 0) return;
	bubbleCtx.font = '600 32px sans-serif';
	const visible = fullText.slice(0, Math.floor(shown));
	const lines = wrapLines(visible);
	const boxH = 36 + lines.length * 42;
	bubbleCtx.fillStyle = 'rgba(15, 23, 42, 0.94)';
	bubbleCtx.beginPath();
	bubbleCtx.roundRect(12, 10, 616, boxH, 22);
	bubbleCtx.fill();
	bubbleCtx.fillStyle = '#f8fafc';
	lines.forEach((row, i) => bubbleCtx.fillText(row, 32, 52 + i * 42));
	bubbleTex.needsUpdate = true;
}

function drawFace() {
	const eyeScale = blink > 0 ? 0.12 : 1;
	faceCtx.fillStyle = '#0f172a';
	faceCtx.fillRect(0, 0, 256, 160);
	const lookY = emotion === 'thinking' ? -8 : emotion === 'sad' ? 6 : 0;
	function eye(x) {
		faceCtx.fillStyle = '#f8fafc';
		faceCtx.beginPath();
		faceCtx.ellipse(x, 62, 28, 22 * eyeScale, 0, 0, Math.PI * 2);
		faceCtx.fill();
		if (eyeScale > 0.4) {
			faceCtx.fillStyle = '#111827';
			faceCtx.beginPath();
			faceCtx.arc(x + (emotion === 'thinking' ? 8 : 0), 64 + lookY, 8, 0, Math.PI * 2);
			faceCtx.fill();
		}
	}
	eye(78);
	eye(178);
	if (emotion === 'angry') {
		faceCtx.strokeStyle = '#f8fafc';
		faceCtx.lineWidth = 6;
		faceCtx.beginPath();
		faceCtx.moveTo(48, 28);
		faceCtx.lineTo(108, 42);
		faceCtx.moveTo(208, 28);
		faceCtx.lineTo(148, 42);
		faceCtx.stroke();
	}
	faceCtx.strokeStyle = emotion === 'angry' || emotion === 'sad' ? '#fb7185' : '#86efac';
	faceCtx.fillStyle = faceCtx.strokeStyle;
	faceCtx.lineWidth = 6;
	faceCtx.lineCap = 'round';
	const open = mouth;
	faceCtx.beginPath();
	if (emotion === 'surprised') {
		faceCtx.ellipse(128, 118, 16, 10 + open * 12, 0, 0, Math.PI * 2);
		faceCtx.stroke();
	} else if (emotion === 'sad' || emotion === 'angry') {
		faceCtx.moveTo(88, 128);
		faceCtx.quadraticCurveTo(128, 108 - open * 10, 168, 128);
		faceCtx.stroke();
	} else if (emotion === 'thinking') {
		faceCtx.moveTo(96, 118);
		faceCtx.lineTo(160, 118);
		faceCtx.stroke();
	} else {
		faceCtx.moveTo(88, 112);
		faceCtx.quadraticCurveTo(128, 132 + open * 16, 168, 112);
		faceCtx.stroke();
	}
	faceTex.needsUpdate = true;
}

function moodFrom(info) {
	let next = info && info.emotion ? info.emotion : 'neutral';
	if (next === 'neutral') {
		const low = String(info && info.text || '').toLowerCase();
		if (low.includes('sad') || low.includes('sorry')) next = 'sad';
		else if (low.includes('surpris') || low.includes('wow')) next = 'surprised';
		else if (low.includes('angry') || low.includes('mad')) next = 'angry';
		else if (low.includes('think') || low.includes('hmm')) next = 'thinking';
		else if (low.includes('happy') || low.includes('glad') || low.includes('great')) next = 'happy';
	}
	return next;
}

const bot = await gs.chatbots.create({
	name: 'Robot',
	systemPrompt: 'You are a small friendly robot standing in a room. Begin every reply with exactly one tag, then one or two short sentences and no other markup. Tags: [happy] [sad] [surprised] [thinking] [angry] [neutral]. Pick the tag that matches the feeling of the reply.'
});
bot.attach(head);
bot.on('thinking', () => {
	if (window.GS && window.GS.tts) window.GS.tts.stop();
	emotion = 'thinking';
	fullText = '…';
	shown = 1;
	talkLeft = 0;
	mouth = 0;
	bubbleAlpha = 1;
	window.__robotEmotion = emotion;
	window.__robotBubble = '';
});
bot.on('token', (info) => {
	emotion = moodFrom(info);
	fullText = String(info && info.text || '');
	shown = fullText.length;
	talkLeft = Math.max(talkLeft, 0.45);
	bubbleAlpha = 1;
	window.__robotEmotion = emotion;
	window.__robotBubble = fullText;
});
bot.on('reply', (info) => {
	emotion = moodFrom(info);
	const next = String(info && info.text || '').trim();
	const same = next === fullText;
	fullText = next;
	shown = same ? fullText.length : 0;
	talkLeft = same ? Math.max(talkLeft, 0.6) : Math.min(4.5, 0.9 + fullText.length * 0.045);
	bubbleAlpha = 1;
	window.__robotEmotion = emotion;
	window.__robotBubble = fullText;
	if (window.GS && window.GS.tts && fullText) window.GS.tts.speak(fullText);
});
gs.onDispose(() => { if (window.GS && window.GS.tts) window.GS.tts.stop(); });

let lastTick = performance.now();
gs.onUpdate(() => {
	const now = performance.now();
	const dt = Math.min(0.05, (now - lastTick) / 1000);
	lastTick = now;
	const t = now / 1000;
	head.position.y = 1.38 + Math.sin(t * 2) * 0.03;
	nextBlink -= dt;
	if (nextBlink <= 0) {
		blink = 0.12;
		nextBlink = 2.2 + Math.random() * 2.2;
	}
	if (blink > 0) blink -= dt;
	if (talkLeft > 0) {
		talkLeft -= dt;
		mouth = 0.2 + 0.8 * Math.abs(Math.sin(t * 16));
		shown = Math.min(fullText.length, shown + dt * 32);
	} else {
		mouth *= 0.85;
		if (fullText) bubbleAlpha = Math.max(0, bubbleAlpha - dt * 0.28);
	}
	bubbleMat.opacity = bubbleAlpha;
	bubble.visible = bubbleAlpha > 0.02;
	drawFace();
	drawBubble();
});

const form = document.createElement('form');
form.style.cssText = 'position:fixed;left:50%;bottom:max(18px, env(safe-area-inset-bottom));transform:translateX(-50%);display:flex;gap:8px;z-index:40;width:min(520px,92vw);box-sizing:border-box;';
const field = document.createElement('input');
field.type = 'text';
field.placeholder = 'Talk to the robot';
field.setAttribute('enterkeyhint', 'send');
field.autocomplete = 'off';
field.style.cssText = 'flex:1;min-width:0;min-height:44px;font-size:16px;padding:8px 12px;border-radius:12px;border:1px solid #6d7088;background:#1c1e2a;color:#fff;';
const go = document.createElement('button');
go.type = 'submit';
go.textContent = 'Send';
go.style.cssText = 'min-height:44px;min-width:72px;padding:0 16px;border-radius:12px;border:0;background:#4f46e5;color:#fff;font-weight:700;';
form.append(field, go);
gs.ui.mount(form, { id: 'robot-chat-bar' });
let busy = false;
form.addEventListener('submit', (event) => {
	event.preventDefault();
	const text = field.value.trim();
	if (!text || busy) return;
	field.value = '';
	busy = true;
	bot.send(text).finally(() => { busy = false; });
});
`;
