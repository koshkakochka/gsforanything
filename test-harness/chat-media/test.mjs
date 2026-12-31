// Audio/video validation, OpenAI request shaping, and Sol fallback.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	AV_UNSUPPORTED_MESSAGE,
	applyAvToMessages,
	backendSupportsAv,
	classifyAv,
	messagesHaveAv,
	openaiAudioPart,
	openaiVideoPart,
	openaiVideoTool,
	rejectAvIfUnsupported,
	validateAvUpload,
	withVideoTool,
} from '../../site-source/chatMedia.js';
import { responsesRequest } from '../../site-source/mcpChat.js';
import { prepareChatbotTurn } from '../../worker/chatbots.js';

test('only GPT 6.3 Astra accepts native audio and video', () => {
	assert.equal(backendSupportsAv('openai-astra'), true);
	assert.equal(backendSupportsAv('openai-sol'), false);
	assert.equal(backendSupportsAv('agent'), false);
});

test('audio and video types and sizes are validated', () => {
	assert.equal(classifyAv('clip.wav', 'audio/wav'), 'audio');
	assert.equal(classifyAv('clip.mp3', 'audio/mpeg'), 'audio');
	assert.equal(classifyAv('clip.webm', 'audio/webm'), 'audio');
	assert.equal(classifyAv('clip.mp4', 'video/mp4'), 'video');
	assert.equal(classifyAv('clip.webm', 'video/webm'), 'video');
	assert.equal(classifyAv('clip.aac', 'audio/aac'), 'audio-unsupported');
	assert.equal(classifyAv('clip.mov', 'video/quicktime'), 'video-unsupported');
	assert.equal(validateAvUpload({ name: 'a.wav', type: 'audio/wav', size: 1200, kind: 'audio' }).ok, true);
	assert.match(validateAvUpload({ name: 'a.wav', type: 'audio/wav', size: 0, kind: 'audio' }).error, /empty/i);
	assert.match(validateAvUpload({ name: 'a.wav', type: 'audio/wav', size: 101 * 1024 * 1024, kind: 'audio' }).error, /100 MiB/);
	assert.match(validateAvUpload({ name: 'a.mp4', type: 'video/mp4', size: 81 * 1024 * 1024, kind: 'video' }).error, /80 MiB/);
	assert.match(validateAvUpload({ name: 'a.aac', type: 'audio/aac', size: 100, kind: 'audio' }).error, /supported audio/);
});

test('Astra request parts match the OpenAI Responses docs', () => {
	assert.deepEqual(openaiAudioPart('file-abc123'), { type: 'input_audio', file_id: 'file-abc123' });
	assert.deepEqual(openaiVideoPart('file-vid123'), { type: 'input_video_reference', execution: 'server', file_id: 'file-vid123' });
	assert.deepEqual(openaiVideoTool(), { type: 'video_read', execution: 'server' });
	const messages = applyAvToMessages([{
		role: 'user',
		content: 'What happened?',
		attachments: [
			{ kind: 'audio', fileId: 'file-abc123', name: 'clip.wav' },
			{ kind: 'video', fileId: 'file-vid123', name: 'clip.mp4' },
		],
	}]);
	assert.equal(messagesHaveAv(messages), true);
	const shaped = responsesRequest('sys', messages, []);
	const user = shaped.input.find((row) => row.role === 'user');
	assert.deepEqual(user.content, [
		{ type: 'input_text', text: 'What happened?' },
		{ type: 'input_audio', file_id: 'file-abc123' },
		{ type: 'input_video_reference', execution: 'server', file_id: 'file-vid123' },
	]);
	assert.deepEqual(withVideoTool([], messages), [{ type: 'video_read', execution: 'server' }]);
});

test('Sol rejects audio and video instead of sending them', () => {
	const messages = applyAvToMessages([{
		role: 'user',
		content: 'listen',
		attachments: [{ kind: 'audio', fileId: 'file-abc123', name: 'clip.wav' }],
	}]);
	assert.equal(rejectAvIfUnsupported('openai-sol', messages), AV_UNSUPPORTED_MESSAGE);
	assert.equal(rejectAvIfUnsupported('openai-astra', messages), null);
	const prepared = prepareChatbotTurn({}, {
		systemPrompt: 'Be brief.',
		model: 'openai-sol',
		messages: [{
			role: 'user',
			content: 'listen',
			attachments: [{ kind: 'audio', fileId: 'file-abc123', name: 'clip.wav' }],
		}],
	}, '9.9.9.9');
	assert.equal(prepared.error.status, 400);
	assert.equal(prepared.error.body.error, AV_UNSUPPORTED_MESSAGE);
});

test('Astra chatbot turns keep uploaded audio and video ids', () => {
	const prepared = prepareChatbotTurn({}, {
		systemPrompt: 'Be brief.',
		model: 'openai-astra',
		messages: [{
			role: 'user',
			content: 'watch this',
			attachments: [{ kind: 'video', fileId: 'file-vid123', name: 'clip.mp4' }],
		}],
	}, '8.8.8.8');
	assert.equal(prepared.backend, 'openai-astra');
	assert.equal(prepared.messages[0].content.some((part) => part.type === 'input_video_reference' && part.file_id === 'file-vid123'), true);
});
