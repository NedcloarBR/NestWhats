import { startAudio } from "./audio.js";
import { BridgeClient, MediaKind } from "./bridge.js";
import { canUseVideo, RemoteVideo, startCamera } from "./video.js";

const VIDEO_SIZE = { width: 640, height: 480, fps: 15 };
const STATUS_TEXT = {
	offering: "Calling…",
	ringing: "Ringing…",
	connecting: "Connecting…",
	waiting: "Waiting to be let in…",
};

const $ = (id) => document.getElementById(id);
const bridge = new BridgeClient();
const stage = document.querySelector(".stage");
const remote = new RemoteVideo($("remote"), {
	onKeyframeNeeded: () =>
		call &&
		bridge.request({ type: "keyframe", callId: call.callId }).catch(() => {}),
	onPicture: () => {
		stage.dataset.remote = "on";
	},
});

/** The call this page holds: `{ callId, stream, peer, label }`. */
let call;
/** The incoming call ringing now. */
let offer;
let audio;
let camera;
let startedAt;
let clock;
let reportedGaps = 0;

// --- what the page shows ---------------------------------------------------

function setState(state) {
	document.body.dataset.state = state;
}

function show(who, detail) {
	$("who").textContent = who;
	$("detail").textContent = detail;
}

function note(text) {
	const item = document.createElement("li");
	const time = document.createElement("time");
	time.textContent = new Date().toLocaleTimeString();
	item.append(time, text);
	$("log").prepend(item);
	while ($("log").children.length > 200) $("log").lastChild.remove();
}

/** A phone number for an account id, or a plain label when WhatsApp hides it. */
function label(id, name) {
	if (name) return name;
	const [user, server] = id.split("@");
	return server === "user" || server === "s.whatsapp.net"
		? `+${user}`
		: "WhatsApp contact";
}

function idle(message = "Dial a number, or wait for a call.") {
	setState(bridge.connected ? "idle" : "offline");
	show(
		bridge.connected ? "Ready" : "Not connected",
		bridge.connected ? message : "Sign in with your operator token.",
	);
}

function setLevel(id, level) {
	// Speech sits around 0.02–0.2 RMS: a square root spreads it across the bar.
	$(id).style.transform = `scaleX(${Math.min(1, Math.sqrt(level * 4))})`;
}

function tick() {
	const seconds = Math.floor((Date.now() - startedAt) / 1000);
	const mm = String(Math.floor(seconds / 60)).padStart(2, "0");
	$("detail").textContent = `${mm}:${String(seconds % 60).padStart(2, "0")}`;
}

// --- the backend's API ------------------------------------------------------

let token = sessionStorage.getItem("softphone-token") ?? "";
$("token").value = token;

async function api(path) {
	const response = await fetch(path, {
		headers: { authorization: `Bearer ${token}` },
	});
	if (response.status === 401) throw new Error("No operator has that token");
	if (!response.ok) throw new Error(`The API answered ${response.status}`);
	return response.json();
}

function lineUrl() {
	const url = new URL("/api/phone", location.href);
	url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
	url.searchParams.set("token", token);
	return url;
}

function formatDuration(ms) {
	const seconds = Math.round(ms / 1000);
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

async function loadHistory() {
	const calls = await api("/api/calls").catch(() => []);
	const list = $("history");
	list.replaceChildren(
		...calls.map((record) => {
			const item = document.createElement("li");
			const who = document.createElement("span");
			who.className = "history-who";
			who.textContent = label(record.peer);
			const what = document.createElement("span");
			what.className = "history-what";
			const kind = record.direction === "incoming" ? "Incoming" : "Outgoing";
			const length = record.endedAt
				? formatDuration(record.endedAt - record.startedAt)
				: "in progress";
			what.textContent = `${kind}, ${length}`;
			const when = document.createElement("time");
			when.textContent = new Date(record.startedAt).toLocaleTimeString([], {
				hour: "2-digit",
				minute: "2-digit",
			});
			item.dataset.direction = record.direction;
			item.append(who, what, when);
			return item;
		}),
	);
	$("historyEmpty").hidden = calls.length > 0;
}

$("login").addEventListener("submit", async (event) => {
	event.preventDefault();
	token = $("token").value;
	show("Connecting…", "");
	try {
		const me = await api("/api/me");
		await bridge.connect(lineUrl());
		sessionStorage.setItem("softphone-token", token);
		$("link").textContent =
			`${me.name} on ${me.phone ? `+${me.phone}` : me.line}`;
		note(`Signed in as ${me.name}, line ${me.line}`);
		if (me.status !== "ready") {
			note(`The line is ${me.status}: link its number from the app's terminal`);
		}
		idle();
		loadHistory();
	} catch (err) {
		show("Not connected", err.message);
	}
});

bridge.addEventListener("close", ({ detail }) => {
	endCall();
	$("link").textContent = "Offline";
	note(`Disconnected (${detail.code})`);
	setState("offline");
	show("Not connected", "The line closed. Sign in again to continue.");
});

// --- placing and answering -------------------------------------------------

async function place(video) {
	const to = $("number").value.trim();
	if (!to) return $("number").focus();
	setState("calling");
	show(to, "Calling…");
	try {
		const { call: info } = await bridge.request({ type: "call", to, video });
		await begin(info, to, video);
	} catch (err) {
		note(`Call to ${to} failed: ${err.message}`);
		idle(err.message);
	}
}

async function answer(video) {
	const ringing = offer;
	offer = undefined;
	setState("calling");
	show(label(ringing.from, ringing.name), "Answering…");
	try {
		const { call: info } = await bridge.request({
			type: "accept",
			callId: ringing.callId,
			video,
		});
		await begin(info, label(ringing.from, ringing.name), video);
	} catch (err) {
		note(`Could not answer: ${err.message}`);
		idle(err.message);
	}
}

async function begin(info, who, video) {
	call = { ...info, label: who };
	show(who, STATUS_TEXT[info.status] ?? "Connecting…");
	try {
		audio = await startAudio({
			onFrame: (pcm, timestamp) =>
				call &&
				bridge.sendMedia(MediaKind.Audio, call.stream, pcm, { timestamp }),
			onLevels: ({ mic, peer }) => {
				setLevel("micLevel", mic);
				setLevel("peerLevel", peer);
			},
			onStats: ({ gaps }) => {
				if (gaps - reportedGaps >= 5) {
					note(`The other side's audio ran dry ${gaps} times so far`);
					reportedGaps = gaps;
				}
			},
		});
	} catch (err) {
		bridge.request({ type: "hangup", callId: info.callId }).catch(() => {});
		call = undefined;
		throw new Error(`Microphone: ${err.message}`);
	}
	onStatus(info.status);
	if (video) await toggleCamera(true);
}

function onStatus(status) {
	if (status === "active") {
		if (document.body.dataset.state !== "active") {
			setState("active");
			startedAt = Date.now();
			tick();
			clock = setInterval(tick, 1000);
			note(`In call with ${call.label}`);
		}
		return;
	}
	setState("calling");
	$("detail").textContent = STATUS_TEXT[status] ?? status;
}

function describeEnd(reason) {
	if (!reason) return "Call ended";
	if (reason.by === "local") return "You hung up";
	if (reason.by === "peer")
		return reason.reason ? `They hung up (${reason.reason})` : "They hung up";
	if (reason.by === "media") return `The connection dropped (${reason.reason})`;
	return "The WhatsApp connection closed";
}

function endCall(reason) {
	if (!call) return;
	const duration = startedAt ? ` after ${$("detail").textContent}` : "";
	note(`${describeEnd(reason)}${duration}`);
	camera?.stop();
	camera = undefined;
	audio?.stop();
	audio = undefined;
	remote.reset();
	clearInterval(clock);
	call = undefined;
	startedAt = undefined;
	reportedGaps = 0;
	stage.dataset.remote = "off";
	stage.dataset.local = "off";
	for (const id of ["mute", "camera"])
		$(id).setAttribute("aria-pressed", "false");
	setLevel("micLevel", 0);
	setLevel("peerLevel", 0);
	idle(describeEnd(reason));
	loadHistory();
}

// --- during a call ---------------------------------------------------------

async function toggleCamera(on) {
	if (!call) return;
	if (!canUseVideo)
		return note("This browser cannot send video: use Chrome or Edge");
	if (!on) {
		camera?.stop();
		camera = undefined;
		stage.dataset.local = "off";
		$("camera").setAttribute("aria-pressed", "false");
		await bridge
			.request({ type: "video", callId: call.callId, enabled: false })
			.catch((err) => note(err.message));
		return;
	}
	try {
		camera = await startCamera(
			$("local"),
			VIDEO_SIZE,
			({ data, keyframe, timestamp }) =>
				call &&
				bridge.sendMedia(MediaKind.Video, call.stream, data, {
					keyframe,
					timestamp,
				}),
		);
		stage.dataset.local = "on";
		$("camera").setAttribute("aria-pressed", "true");
		await bridge.request({
			type: "video",
			callId: call.callId,
			enabled: true,
			...VIDEO_SIZE,
		});
	} catch (err) {
		note(`Camera: ${err.message}`);
	}
}

$("dial").addEventListener("submit", (event) => {
	event.preventDefault();
	place(false);
});
$("videoCall").addEventListener("click", () => place(true));
$("answer").addEventListener("click", () => answer(false));
$("answerVideo").addEventListener("click", () => answer(true));
$("decline").addEventListener("click", () => {
	bridge
		.request({ type: "reject", callId: offer.callId })
		.catch((err) => note(err.message));
	note(`Declined ${label(offer.from, offer.name)}`);
	offer = undefined;
	idle();
});
$("hangup").addEventListener("click", () => {
	if (call)
		bridge
			.request({ type: "hangup", callId: call.callId })
			.catch((err) => note(err.message));
});
$("mute").addEventListener("click", () => {
	const muted = $("mute").getAttribute("aria-pressed") !== "true";
	$("mute").setAttribute("aria-pressed", String(muted));
	bridge
		.request({ type: "mute", callId: call.callId, muted })
		.catch((err) => note(err.message));
});
$("camera").addEventListener("click", () => toggleCamera(!camera));

// --- what the bridge reports ----------------------------------------------

const handlers = {
	incoming(event) {
		if (call || offer)
			return note(
				`${label(event.from, event.name)} called while you were busy`,
			);
		offer = event;
		setState("ringing");
		show(
			label(event.from, event.name),
			event.video ? "Incoming video call" : "Incoming call",
		);
		$("answerVideo").hidden = !event.video;
	},
	state(event) {
		if (call?.callId !== event.callId) return;
		if (event.status === "ended") endCall(event.reason);
		else onStatus(event.status);
	},
	missed: (event) => offerGone(event, "Missed call"),
	elsewhere: (event) => offerGone(event, "Answered on another device"),
	refused: (event) => offerGone(event, "Call turned away: no line free"),
	videoRequest() {
		note("They want to turn on video: turn on your camera to accept");
	},
	keyframeNeeded() {
		camera?.requestKeyframe();
	},
	error(event) {
		note(`Line: ${event.message}`);
	},
};

function offerGone(event, text) {
	note(`${text} from ${label(event.from)}`);
	if (offer?.callId !== event.callId) return;
	offer = undefined;
	idle(text);
}

bridge.addEventListener("event", ({ detail }) =>
	handlers[detail.type]?.(detail),
);

bridge.addEventListener("media", ({ detail }) => {
	if (!call || detail.stream !== call.stream) return;
	if (detail.kind === MediaKind.Audio) audio?.play(detail.payload);
	else remote.push(detail);
});
