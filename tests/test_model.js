'use strict';
const assert = require('assert');
const M = require('../src/model.js');

const TEAM = 'team1';
const CH = 'ch1';
const DM = 'dm1';
const MUTED = 'chm';
const DELETED = 'chdel';

function supportedConfig(overrides = {}) {
    return Object.assign({Version: '12.2.0', CollapsedThreads: 'always_on', SiteURL: 'https://mm.example.test'}, overrides);
}

function baseNative(config = supportedConfig()) {
    return {
        entities: {
            general: {config},
            users: {currentUserId: 'me'},
            teams: {teams: {[TEAM]: {id: TEAM, delete_at: 0}}, myMembers: {[TEAM]: {team_id: TEAM}}},
            channels: {
                channels: {
                    [CH]: {id: CH, team_id: TEAM, type: 'O', delete_at: 0, total_msg_count: 9, total_msg_count_root: 4},
                    [DM]: {id: DM, team_id: '', type: 'D', delete_at: 0, total_msg_count: 6, total_msg_count_root: 3},
                    [MUTED]: {id: MUTED, team_id: TEAM, type: 'O', delete_at: 0, total_msg_count: 2, total_msg_count_root: 2},
                    [DELETED]: {id: DELETED, team_id: TEAM, type: 'O', delete_at: 123, total_msg_count: 2, total_msg_count_root: 2},
                },
                myMembers: {
                    [CH]: {channel_id: CH, msg_count: 2, msg_count_root: 1, mention_count: 0, mention_count_root: 0, notify_props: {mark_unread: 'all'}},
                    [DM]: {channel_id: DM, msg_count: 0, msg_count_root: 0, mention_count: 2, mention_count_root: 2, notify_props: {mark_unread: 'all'}},
                    [MUTED]: {channel_id: MUTED, msg_count: 0, msg_count_root: 0, mention_count: 0, mention_count_root: 0, notify_props: {mark_unread: 'mention'}},
                    [DELETED]: {channel_id: DELETED, msg_count: 0, msg_count_root: 0, mention_count: 0, mention_count_root: 0, notify_props: {mark_unread: 'all'}},
                },
                messageCounts: {
                    [CH]: {root: 4, total: 9},
                    [DM]: {root: 3, total: 6},
                    [MUTED]: {root: 2, total: 2},
                    [DELETED]: {root: 2, total: 2},
                },
            },
        },
    };
}

function applyState(state, action) {
    const current = state[M.STATE_KEY] || M.initialState(true);
    const next = M.reducer(current, action);
    return Object.assign({}, state, {[M.STATE_KEY]: next});
}

let tests = 0;
function test(name, fn) {
    fn();
    tests += 1;
    console.log('PASS', name);
}

test('supported version/config guard', () => {
    assert.strictEqual(M.isSupportedState(baseNative()), true);
    assert.strictEqual(M.isSupportedState(baseNative(supportedConfig({Version: '12.3.0'}))), false);
    assert.strictEqual(M.isSupportedState(baseNative(supportedConfig({CollapsedThreads: 'disabled'}))), false);
    assert.strictEqual(M.isSupportedState({entities: {}}), false);
});

test('root unread count uses native CRT formula', () => {
    let s = baseNative();
    s = applyState(s, {type: M.ACTION_SET_ENABLED, enabled: true});
    assert.strictEqual(M.computeChannelUnread(s, CH), 3); // 4 root - 1 read root
    assert.strictEqual(M.computeChannelUnread(s, DM), 3);
    assert.strictEqual(M.computeChannelUnread(s, DELETED), 0);
});

test('unread thread replies add to per-channel count without double counting', () => {
    let s = baseNative();
    s = applyState(s, {type: M.ACTION_SET_ENABLED, enabled: true});
    s = applyState(s, {type: M.ACTION_SET_THREADS, threads: [
        {id: 't1', post: {channel_id: CH}, unread_replies: 2, unread_mentions: 1, last_reply_at: 100},
        {id: 't2', post: {channel_id: DM}, unread_replies: 4, unread_mentions: 0, last_reply_at: 200},
        {id: 't3', post: {channel_id: CH}, unread_replies: 0, unread_mentions: 0, last_reply_at: 50},
    ], complete: true, at: 1000});
    assert.strictEqual(M.computeChannelUnread(s, CH), 3 + 2);
    assert.strictEqual(M.computeChannelUnread(s, DM), 3 + 4);
    assert.strictEqual(M.computeThreadsTotal(s), 6);
    const plugin = s[M.STATE_KEY];
    assert.deepStrictEqual(plugin.byChannel, {[CH]: 2, [DM]: 4});
    assert.strictEqual(plugin.totalMentions, 1);
    // mentions are counted in total contents, but no second additive badge in model
    assert.strictEqual(plugin.totalReplies, 6);
});

test('mute convention hides numeric count; deleted channel hides; disabled hides all', () => {
    let s = baseNative();
    s = applyState(s, {type: M.ACTION_SET_ENABLED, enabled: true});
    s = applyState(s, {type: M.ACTION_SET_THREADS, threads: [{id: 'tm', post: {channel_id: MUTED}, unread_replies: 1}], complete: true});
    assert.strictEqual(M.computeChannelUnread(s, MUTED), 0);
    // muted channel reply is still part of native server threads aggregate
    assert.strictEqual(M.computeThreadsTotal(s), 1);

    let off = applyState(s, {type: M.ACTION_SET_ENABLED, enabled: false});
    assert.strictEqual(M.computeChannelUnread(off, CH), 0);
    assert.strictEqual(M.computeThreadsTotal(off), 0);
    assert.strictEqual(M.isEnabled(off), false);
});

test('incomplete thread fetch falls back to root-only counts', () => {
    let s = baseNative();
    s = applyState(s, {type: M.ACTION_SET_ENABLED, enabled: true});
    s = applyState(s, {type: M.ACTION_SET_THREADS, threads: [{id: 't1', post: {channel_id: CH}, unread_replies: 2}], complete: false});
    assert.strictEqual(M.computeChannelUnread(s, CH), 3);
    assert.strictEqual(M.computeThreadsTotal(s), 0);
    s = applyState(s, {type: M.ACTION_SET_THREADS, threads: [{id: 't1', post: {channel_id: CH}, unread_replies: 2}], complete: true});
    assert.strictEqual(M.computeChannelUnread(s, CH), 5);
    assert.strictEqual(M.computeThreadsTotal(s), 2);
});

test('event updates: upsert, read change, follow removal, channel clear, all clear', () => {
    let s = baseNative();
    s = applyState(s, {type: M.ACTION_SET_ENABLED, enabled: true});
    s = applyState(s, {type: M.ACTION_SET_THREADS, threads: [
        {id: 't1', post: {channel_id: CH}, unread_replies: 2, unread_mentions: 1},
        {id: 't2', post: {channel_id: DM}, unread_replies: 1, unread_mentions: 0},
    ], complete: true});
    s = applyState(s, {type: M.ACTION_UPSERT_THREAD, thread: {id: 't1', post: {channel_id: CH}, unread_replies: 3, unread_mentions: 1}});
    assert.strictEqual(s[M.STATE_KEY].byChannel[CH], 3);
    s = applyState(s, {type: M.ACTION_UPDATE_THREAD_READ, threadId: 't1', unreadReplies: 0, unreadMentions: 0});
    assert.strictEqual(s[M.STATE_KEY].byChannel[CH] || 0, 0);
    assert.strictEqual(M.computeThreadsTotal(s), 1);
    s = applyState(s, {type: M.ACTION_UPSERT_THREAD, thread: {id: 't2', post: {channel_id: DM}, unread_replies: 0, unread_mentions: 0}});
    assert.strictEqual(M.computeThreadsTotal(s), 0);
    // synthetic read change for a previously unknown unread thread
    s = applyState(s, {type: M.ACTION_UPDATE_THREAD_READ, threadId: 't9', channelId: DM, unreadReplies: 2, unreadMentions: 0});
    assert.strictEqual(M.computeThreadsTotal(s), 2);
    s = applyState(s, {type: M.ACTION_CLEAR_THREADS, channelId: DM});
    assert.strictEqual(M.computeThreadsTotal(s), 0);
    s = applyState(s, {type: M.ACTION_SET_THREADS, threads: [{id: 't1', post: {channel_id: CH}, unread_replies: 1}, {id: 't2', post: {channel_id: DM}, unread_replies: 1}], complete: true});
    s = applyState(s, {type: M.ACTION_REMOVE_THREAD, threadId: 't1'});
    assert.strictEqual(M.computeThreadsTotal(s), 1);
    s = applyState(s, {type: M.ACTION_CLEAR_THREADS});
    assert.strictEqual(M.computeThreadsTotal(s), 0);
});

test('normalizer is idempotent for already normalized threads', () => {
    const n = M.normalizeThread({id: 't1', ch: 'ch1', ur: 2, um: 1});
    assert.deepStrictEqual({id: n.id, ch: n.ch, ur: n.ur, um: n.um}, {id: 't1', ch: 'ch1', ur: 2, um: 1});
});

test('thread URL is scoped to current user/team and encodes params', () => {
    const url = M.threadsUrl('', 'me id', 'team/a', 'thread id');
    assert.strictEqual(url, '/api/v4/users/me%20id/teams/team%2Fa/threads?unread=true&extended=true&per_page=200&before=thread%20id');
    assert.strictEqual(M.apiBaseFromConfig({SiteURL: 'https://mm.example.test'}, 'https://mm.example.test'), '');
    assert.strictEqual(M.apiBaseFromConfig({SiteURL: 'https://mm.example.test/sub/vault'}, 'https://mm.example.test'), '/sub/vault');
});

console.log(`MODEL TESTS PASSED: ${tests}`);
