/* Mattermost unread counts — pure model (no DOM, no network, no credentials).
 * Version-pinned to Mattermost Team Edition 12.2.0 (CollapsedThreads=always_on).
 */
(function (root) {
    'use strict';

    var PLUGIN_ID = 'io.github.rpvita.unreadcounts';
    var STATE_KEY = 'plugins-' + PLUGIN_ID;
    var STORAGE_KEY = 'unreadCounts.enabled';
    var SUPPORTED_VERSION = '12.2.0';
    var PER_PAGE = 200;
    var MAX_PAGES = 100;
    var API = '/api/v4';

    // Action types
    var ACTION_SET_ENABLED = 'UNREAD_COUNTS_SET_ENABLED';
    var ACTION_SET_THREADS = 'UNREAD_COUNTS_SET_THREADS';
    var ACTION_UPSERT_THREAD = 'UNREAD_COUNTS_UPSERT_THREAD';
    var ACTION_UPDATE_THREAD_READ = 'UNREAD_COUNTS_UPDATE_THREAD_READ';
    var ACTION_CLEAR_THREADS = 'UNREAD_COUNTS_CLEAR_THREADS';
    var ACTION_REMOVE_THREAD = 'UNREAD_COUNTS_REMOVE_THREAD';
    var ACTION_ERROR = 'UNREAD_COUNTS_ERROR';

    function toNonNegInt(value) {
        var n = Number(value);
        if (!isFinite(n) || n <= 0) {
            return 0;
        }
        return Math.floor(n);
    }

    function normalizeThread(thread) {
        if (!thread || !thread.id) {
            return null;
        }
        var channelId = '';
        if (thread.post && thread.post.channel_id) {
            channelId = String(thread.post.channel_id);
        } else if (thread.channel_id) {
            channelId = String(thread.channel_id);
        } else if (thread.ch) {
            channelId = String(thread.ch);
        }
        if (!channelId) {
            return null;
        }
        var rawUr = thread.unread_replies != null ? thread.unread_replies : thread.ur;
        var rawUm = thread.unread_mentions != null ? thread.unread_mentions : thread.um;
        var rawLr = thread.last_reply_at != null ? thread.last_reply_at : thread.lr;
        var rawLv = thread.last_viewed_at != null ? thread.last_viewed_at : thread.lv;
        return {
            id: String(thread.id),
            ch: channelId,
            ur: toNonNegInt(rawUr),
            um: toNonNegInt(rawUm),
            lr: toNonNegInt(rawLr),
            lv: toNonNegInt(rawLv),
        };
    }

    function mapFromThreads(list) {
        var map = {};
        if (!Array.isArray(list)) {
            return map;
        }
        list.forEach(function (raw) {
            var t = normalizeThread(raw);
            if (t) {
                map[t.id] = t;
            }
        });
        return map;
    }

    function rebuild(threads) {
        var byChannel = {};
        var totalReplies = 0;
        var totalMentions = 0;
        var totalThreads = 0;
        var keys = Object.keys(threads);
        keys.forEach(function (id) {
            var t = threads[id];
            if (!t) {
                return;
            }
            var ur = toNonNegInt(t.ur);
            var um = toNonNegInt(t.um);
            if (ur > 0 || um > 0) {
                totalThreads += 1;
            }
            if (ur > 0) {
                totalReplies += ur;
                if (t.ch) {
                    byChannel[t.ch] = (byChannel[t.ch] || 0) + ur;
                }
            }
            if (um > 0) {
                totalMentions += um;
            }
        });
        return {
            threads: threads,
            byChannel: byChannel,
            totalReplies: totalReplies,
            totalMentions: totalMentions,
            totalThreads: totalThreads,
        };
    }

    function initialState(enabled) {
        return {
            enabled: enabled !== false,
            threads: {},
            byChannel: {},
            totalReplies: 0,
            totalMentions: 0,
            totalThreads: 0,
            loaded: false,
            complete: false,
            lastRefreshAt: 0,
            error: null,
        };
    }

    function cloneThreads(threads) {
        var out = {};
        Object.keys(threads || {}).forEach(function (key) {
            var t = threads[key];
            if (t) {
                out[key] = {
                    id: t.id,
                    ch: t.ch,
                    ur: toNonNegInt(t.ur),
                    um: toNonNegInt(t.um),
                    lr: toNonNegInt(t.lr),
                    lv: toNonNegInt(t.lv),
                };
            }
        });
        return out;
    }

    function reducer(state, action) {
        if (!state) {
            state = initialState(true);
        }
        if (!action || !action.type) {
            return state;
        }
        switch (action.type) {
        case ACTION_SET_ENABLED:
            return Object.assign({}, state, {enabled: action.enabled !== false});
        case ACTION_SET_THREADS: {
            var map = mapFromThreads(action.threads);
            return Object.assign({}, state, rebuild(map), {
                loaded: true,
                complete: action.complete !== false,
                lastRefreshAt: toNonNegInt(action.at),
                error: action.error || null,
            });
        }
        case ACTION_UPSERT_THREAD: {
            var t = normalizeThread(action.thread);
            if (!t) {
                return state;
            }
            var next = cloneThreads(state.threads);
            if (t.ur === 0 && t.um === 0) {
                delete next[t.id];
            } else {
                next[t.id] = t;
            }
            return Object.assign({}, state, rebuild(next));
        }
        case ACTION_UPDATE_THREAD_READ: {
            var tid = action.threadId ? String(action.threadId) : '';
            if (!tid) {
                return state;
            }
            var ur = toNonNegInt(action.unreadReplies);
            var um = toNonNegInt(action.unreadMentions);
            var thr = cloneThreads(state.threads);
            if (ur === 0 && um === 0) {
                delete thr[tid];
            } else if (thr[tid]) {
                thr[tid] = Object.assign({}, thr[tid], {ur: ur, um: um});
            } else if (action.channelId) {
                thr[tid] = {id: tid, ch: String(action.channelId), ur: ur, um: um, lr: 0, lv: 0};
            } else {
                return state;
            }
            return Object.assign({}, state, rebuild(thr));
        }
        case ACTION_CLEAR_THREADS: {
            var cleared = cloneThreads(state.threads);
            if (action.channelId) {
                var ch = String(action.channelId);
                Object.keys(cleared).forEach(function (key) {
                    if (cleared[key] && cleared[key].ch === ch) {
                        delete cleared[key];
                    }
                });
            } else {
                cleared = {};
            }
            return Object.assign({}, state, rebuild(cleared));
        }
        case ACTION_REMOVE_THREAD: {
            if (!action.threadId) {
                return state;
            }
            var removed = cloneThreads(state.threads);
            delete removed[String(action.threadId)];
            return Object.assign({}, state, rebuild(removed));
        }
        case ACTION_ERROR:
            return Object.assign({}, state, {error: String(action.error || 'error')});
        default:
            return state;
        }
    }

    function isSupportedState(state) {
        var cfg = state && state.entities && state.entities.general && state.entities.general.config;
        if (!cfg || cfg.Version !== SUPPORTED_VERSION) {
            return false;
        }
        return cfg.CollapsedThreads === 'always_on' || cfg.CollapsedThreads === 'true';
    }

    function getPluginState(state) {
        var p = state && state[STATE_KEY];
        return p || initialState(true);
    }

    function isEnabled(state) {
        return isSupportedState(state) && getPluginState(state).enabled !== false;
    }

    function isChannelMuted(member) {
        return Boolean(member && member.notify_props && member.notify_props.mark_unread === 'mention');
    }

    function computeChannelUnread(state, channelId) {
        if (!channelId || !isSupportedState(state)) {
            return 0;
        }
        var plugin = getPluginState(state);
        if (plugin.enabled === false) {
            return 0;
        }
        var channels = state.entities.channels || {};
        var channel = channels.channels && channels.channels[channelId];
        var member = channels.myMembers && channels.myMembers[channelId];
        if (!channel || !member || toNonNegInt(channel.delete_at) !== 0) {
            return 0;
        }
        // Preserve native mute convention: muted channels keep only the native mention badge.
        if (isChannelMuted(member)) {
            return 0;
        }
        var mc = channels.messageCounts && channels.messageCounts[channelId];
        var totalRoot = mc && typeof mc.root === 'number' ? mc.root : toNonNegInt(channel.total_msg_count_root);
        var readRoot = Number(member.msg_count_root);
        if (!isFinite(readRoot) || readRoot < 0) {
            readRoot = 0;
        }
        var rootUnread = Math.max(0, toNonNegInt(totalRoot) - Math.floor(readRoot));
        var threadUnread = 0;
        if (plugin.complete && plugin.byChannel) {
            threadUnread = toNonNegInt(plugin.byChannel[channelId]);
        }
        return rootUnread + threadUnread;
    }

    function computeThreadsTotal(state) {
        if (!isSupportedState(state)) {
            return 0;
        }
        var plugin = getPluginState(state);
        if (plugin.enabled === false || !plugin.complete) {
            return 0;
        }
        return toNonNegInt(plugin.totalReplies);
    }

    function threadsUrl(basePath, userId, teamId, before) {
        var url = (basePath || '') + API + '/users/' + encodeURIComponent(userId) +
            '/teams/' + encodeURIComponent(teamId) + '/threads' +
            '?unread=true&extended=true&per_page=' + PER_PAGE;
        if (before) {
            url += '&before=' + encodeURIComponent(before);
        }
        return url;
    }

    function apiBaseFromConfig(config, origin) {
        var site = config && config.SiteURL ? String(config.SiteURL) : '';
        if (!site || !origin) {
            return '';
        }
        site = site.replace(/\/+$/, '');
        origin = String(origin).replace(/\/+$/, '');
        if (site.indexOf(origin) === 0) {
            return site.slice(origin.length).replace(/\/+$/, '');
        }
        return '';
    }

    function aggregateFoundThreads(list) {
        var map = mapFromThreads(list || []);
        return rebuild(map);
    }

    var api = {
        PLUGIN_ID: PLUGIN_ID,
        STATE_KEY: STATE_KEY,
        STORAGE_KEY: STORAGE_KEY,
        SUPPORTED_VERSION: SUPPORTED_VERSION,
        PER_PAGE: PER_PAGE,
        MAX_PAGES: MAX_PAGES,
        ACTION_SET_ENABLED: ACTION_SET_ENABLED,
        ACTION_SET_THREADS: ACTION_SET_THREADS,
        ACTION_UPSERT_THREAD: ACTION_UPSERT_THREAD,
        ACTION_UPDATE_THREAD_READ: ACTION_UPDATE_THREAD_READ,
        ACTION_CLEAR_THREADS: ACTION_CLEAR_THREADS,
        ACTION_REMOVE_THREAD: ACTION_REMOVE_THREAD,
        ACTION_ERROR: ACTION_ERROR,
        toNonNegInt: toNonNegInt,
        normalizeThread: normalizeThread,
        initialState: initialState,
        reducer: reducer,
        isSupportedState: isSupportedState,
        isEnabled: isEnabled,
        isChannelMuted: isChannelMuted,
        computeChannelUnread: computeChannelUnread,
        computeThreadsTotal: computeThreadsTotal,
        threadsUrl: threadsUrl,
        apiBaseFromConfig: apiBaseFromConfig,
        aggregateFoundThreads: aggregateFoundThreads,
    };

    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    }
    if (root) {
        root.UnreadCountsModel = api;
    }
}(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this)));
