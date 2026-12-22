/* Mattermost unread counts — webapp-only plugin (Mattermost Team Edition 12.2.0).
 * Registers:
 *   - registerSidebarChannelLinkLabelComponent (INTERNAL API in 12.2.0) for per-channel/DM numeric count
 *   - registerGlobalComponent (INTERNAL API in 12.2.0) to augment the native Threads link with aggregate count
 *   - registerMainMenuAction for a per-browser user-local toggle
 * Data: current user's own Redux unread state + same-origin GET of the user's own unread threads.
 * No credentials, no polling, no external services, no admin calls.
 */
(function () {
    'use strict';

    if (typeof window === 'undefined' || typeof document === 'undefined') {
        return;
    }
    var M = window.UnreadCountsModel;
    if (!M) {
        console.error('[unread-counts] model missing');
        return;
    }
    var React = window.React;
    var ReactRedux = window.ReactRedux;
    if (!React || !ReactRedux || !ReactRedux.useSelector) {
        console.error('[unread-counts] React globals unavailable');
        return;
    }

    var BADGE_CLASS = 'mm-unread-counts-badge';
    var THREADS_BADGE_CLASS = 'mm-unread-counts-threads-badge';
    var BADGE_STYLE = {
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        minWidth: '16px',
        height: '16px',
        padding: '0 4px',
        marginLeft: '4px',
        borderRadius: '8px',
        fontSize: '11px',
        fontWeight: 600,
        lineHeight: '16px',
        color: 'inherit',
        opacity: 0.82,
        backgroundColor: 'rgba(128, 128, 128, 0.22)',
        verticalAlign: 'middle',
        flexShrink: 0,
        fontVariantNumeric: 'tabular-nums',
    };

    var S = {
        store: null,
        registry: null,
        refreshTimer: null,
        fetching: false,
        requestSeq: 0,
        eventSeq: 0,
        disposed: false,
        observer: null,
        rafPending: false,
        currentTotal: 0,
        currentEnabled: true,
    };

    function readStoredEnabled() {
        try {
            return window.localStorage.getItem(M.STORAGE_KEY) !== '0';
        } catch (e) {
            return true;
        }
    }

    function writeStoredEnabled(value) {
        try {
            window.localStorage.setItem(M.STORAGE_KEY, value ? '1' : '0');
        } catch (e) {
            // localStorage may be disabled; the in-memory toggle still works this session.
        }
    }

    function applyBadgeStyle(el) {
        Object.keys(BADGE_STYLE).forEach(function (key) {
            el.style[key] = BADGE_STYLE[key];
        });
    }

    function messageLabel(count) {
        return count + (count === 1 ? ' unread message' : ' unread messages');
    }

    function ChannelUnreadCount(props) {
        var channelId = props && props.channel ? props.channel.id : '';
        var count = ReactRedux.useSelector(function (state) {
            return channelId ? M.computeChannelUnread(state, channelId) : 0;
        });
        if (!count) {
            return null;
        }
        return React.createElement('span', {
            className: BADGE_CLASS,
            'data-testid': 'mm-unread-counts-badge',
            'data-channel-id': channelId,
            title: messageLabel(count),
            'aria-label': messageLabel(count),
            style: BADGE_STYLE,
        }, String(count));
    }

    function renderThreadsBadge(total, enabled) {
        if (typeof document === 'undefined' || !document.getElementById) {
            return;
        }
        var link = document.getElementById('sidebarItem_threads');
        if (!link) {
            return;
        }
        var wrapper = link.querySelector('.SidebarChannelLinkLabel_wrapper');
        if (!wrapper) {
            return;
        }
        var badge = wrapper.querySelector('.' + THREADS_BADGE_CLASS);
        if (!enabled || !total) {
            if (badge && badge.parentNode) {
                badge.parentNode.removeChild(badge);
            }
            return;
        }
        if (!badge) {
            badge = document.createElement('span');
            badge.className = BADGE_CLASS + ' ' + THREADS_BADGE_CLASS;
            badge.setAttribute('data-testid', 'mm-unread-counts-threads-badge');
            applyBadgeStyle(badge);
            wrapper.appendChild(badge);
        }
        var text = String(total);
        if (badge.textContent !== text) {
            badge.textContent = text;
        }
        var label = 'Unread thread replies: ' + total;
        if (badge.title !== label) {
            badge.title = label;
            badge.setAttribute('aria-label', label);
        }
    }

    function scheduleThreadsBadgeRender() {
        if (S.rafPending) {
            return;
        }
        S.rafPending = true;
        var raf = window.requestAnimationFrame || function (cb) {
            return window.setTimeout(cb, 16);
        };
        raf(function () {
            S.rafPending = false;
            renderThreadsBadge(S.currentTotal, S.currentEnabled);
        });
    }

    function setupObserver() {
        if (typeof MutationObserver === 'undefined' || !document.body) {
            return;
        }
        if (S.observer) {
            S.observer.disconnect();
        }
        S.observer = new MutationObserver(function () {
            scheduleThreadsBadgeRender();
        });
        S.observer.observe(document.body, {childList: true, subtree: true});
    }

    function apiBaseFromState(state) {
        var cfg = state && state.entities && state.entities.general && state.entities.general.config;
        var origin = '';
        try {
            origin = window.location.origin;
        } catch (e) {
            origin = '';
        }
        return M.apiBaseFromConfig(cfg, origin);
    }

    function fetchAllUnreadForTeam(base, userId, teamId) {
        var threads = [];
        var seen = {};
        var before = '';
        var pages = 0;

        function nextPage() {
            if (pages >= M.MAX_PAGES) {
                return Promise.resolve({threads: threads, complete: false});
            }
            pages += 1;
            var url = M.threadsUrl(base, userId, teamId, before);
            return window.fetch(url, {
                method: 'GET',
                credentials: 'same-origin',
                headers: {
                    'Accept': 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                },
            }).then(function (res) {
                if (!res || !res.ok) {
                    throw new Error('threads_http_' + (res ? res.status : 'network'));
                }
                return res.json();
            }).then(function (data) {
                var arr = data && Array.isArray(data.threads) ? data.threads : [];
                var totalRaw = data && data.total_unread_threads != null ? data.total_unread_threads : data && data.total;
                var total = M.toNonNegInt(totalRaw);
                if (!arr.length) {
                    return {threads: threads, complete: total === 0 || threads.length >= total};
                }
                var added = 0;
                var lastId = '';
                arr.forEach(function (raw) {
                    var t = M.normalizeThread(raw);
                    if (raw && raw.id) {
                        lastId = String(raw.id);
                    }
                    if (t && !seen[t.id]) {
                        seen[t.id] = true;
                        threads.push(t);
                        added += 1;
                    }
                });
                if (total > 0 && threads.length >= total) {
                    return {threads: threads, complete: true};
                }
                if (!lastId || lastId === before || added === 0) {
                    return {threads: threads, complete: total === 0 || threads.length >= total};
                }
                before = lastId;
                return nextPage();
            });
        }
        return nextPage();
    }

    function currentTeamIds(state) {
        var teamsState = state && state.entities && state.entities.teams ? state.entities.teams : {};
        var teams = teamsState.teams || {};
        var memberships = teamsState.myMembers || {};
        var ids = Object.keys(memberships).filter(function (id) {
            return !teams[id] || M.toNonNegInt(teams[id].delete_at) === 0;
        });
        if (!ids.length) {
            ids = Object.keys(teams).filter(function (id) {
                return teams[id] && M.toNonNegInt(teams[id].delete_at) === 0;
            });
        }
        return ids;
    }

    function refreshUnreadThreads(store) {
        if (!store || S.disposed || S.fetching) {
            return;
        }
        var state = store.getState();
        if (!M.isSupportedState(state)) {
            return;
        }
        var users = state.entities && state.entities.users ? state.entities.users : {};
        var userId = users.currentUserId;
        if (!userId) {
            return;
        }
        var teamIds = currentTeamIds(state);
        if (!teamIds.length) {
            return;
        }
        var base = apiBaseFromState(state);
        var seqAtStart = S.eventSeq;
        var req = ++S.requestSeq;
        S.fetching = true;
        var all = {};
        var complete = true;
        var firstError = null;
        var chain = Promise.resolve();
        teamIds.forEach(function (teamId) {
            chain = chain.then(function () {
                return fetchAllUnreadForTeam(base, userId, teamId).then(function (result) {
                    if (!result.complete) {
                        complete = false;
                    }
                    result.threads.forEach(function (t) {
                        all[t.id] = t;
                    });
                }).catch(function (err) {
                    complete = false;
                    if (!firstError) {
                        firstError = err && err.message ? err.message : 'fetch_failed';
                    }
                });
            });
        });
        chain.then(function () {
            S.fetching = false;
            if (S.disposed || req !== S.requestSeq) {
                return;
            }
            if (!complete) {
                console.warn('[unread-counts] thread unread refresh incomplete:', firstError || 'pagination_cap');
            }
            var items = Object.keys(all).map(function (id) {
                return all[id];
            });
            store.dispatch({
                type: M.ACTION_SET_THREADS,
                threads: items,
                complete: complete,
                at: Date.now(),
                error: complete ? null : (firstError || 'pagination_cap'),
            });
            if (S.eventSeq !== seqAtStart) {
                scheduleRefresh(store, 300);
            }
        });
    }

    function scheduleRefresh(store, delay) {
        if (!store || S.disposed) {
            return;
        }
        if (S.refreshTimer) {
            window.clearTimeout(S.refreshTimer);
        }
        S.refreshTimer = window.setTimeout(function () {
            S.refreshTimer = null;
            refreshUnreadThreads(store);
        }, Math.max(0, delay || 0));
    }

    function onThreadUpdated(msg) {
        var data = msg && msg.data;
        if (!data || !data.thread || !S.store) {
            return;
        }
        var thread;
        try {
            thread = JSON.parse(data.thread);
        } catch (e) {
            return;
        }
        S.eventSeq += 1;
        S.store.dispatch({type: M.ACTION_UPSERT_THREAD, thread: thread});
    }

    function onThreadReadChanged(msg) {
        if (!S.store) {
            return;
        }
        var data = msg && msg.data ? msg.data : {};
        var broadcast = msg && msg.broadcast ? msg.broadcast : {};
        S.eventSeq += 1;
        if (data.thread_id) {
            S.store.dispatch({
                type: M.ACTION_UPDATE_THREAD_READ,
                threadId: data.thread_id,
                channelId: data.channel_id || broadcast.channel_id || '',
                unreadReplies: data.unread_replies,
                unreadMentions: data.unread_mentions,
            });
        } else if (broadcast.channel_id) {
            S.store.dispatch({type: M.ACTION_CLEAR_THREADS, channelId: broadcast.channel_id});
        } else {
            S.store.dispatch({type: M.ACTION_CLEAR_THREADS});
            scheduleRefresh(S.store, 250);
        }
    }

    function onThreadFollowChanged(msg) {
        if (!S.store) {
            return;
        }
        var data = msg && msg.data ? msg.data : {};
        S.eventSeq += 1;
        if (data.thread_id && data.state === false) {
            S.store.dispatch({type: M.ACTION_REMOVE_THREAD, threadId: data.thread_id});
        }
        scheduleRefresh(S.store, 300);
    }

    function onMultipleChannelsViewed(msg) {
        if (!S.store) {
            return;
        }
        var state = S.store.getState();
        var me = state && state.entities && state.entities.users ? state.entities.users.currentUserId : '';
        var broadcast = msg && msg.broadcast ? msg.broadcast : {};
        if (broadcast.user_id && broadcast.user_id !== me) {
            return;
        }
        S.eventSeq += 1;
        scheduleRefresh(S.store, 400);
    }

    function toggleEnabled() {
        if (!S.store) {
            return;
        }
        var next = !M.isEnabled(S.store.getState());
        writeStoredEnabled(next);
        S.store.dispatch({type: M.ACTION_SET_ENABLED, enabled: next});
    }

    function GlobalEnhancer() {
        var total = ReactRedux.useSelector(function (state) {
            return M.computeThreadsTotal(state);
        });
        var enabled = ReactRedux.useSelector(function (state) {
            return M.isEnabled(state);
        });
        var userId = ReactRedux.useSelector(function (state) {
            return state && state.entities && state.entities.users ? state.entities.users.currentUserId : '';
        });
        var teamKey = ReactRedux.useSelector(function (state) {
            var myMembers = state && state.entities && state.entities.teams ? state.entities.teams.myMembers : null;
            return myMembers ? Object.keys(myMembers).sort().join(',') : '';
        });

        S.currentTotal = total;
        S.currentEnabled = enabled;

        React.useEffect(function () {
            if (userId) {
                scheduleRefresh(S.store, 0);
            }
        }, [userId, teamKey]);

        React.useEffect(function () {
            renderThreadsBadge(total, enabled);
        }, [total, enabled]);

        return null;
    }

    function initialize(registry, store) {
        S.registry = registry;
        S.store = store;
        S.disposed = false;
        registry.registerReducer(M.reducer);
        store.dispatch({type: M.ACTION_SET_ENABLED, enabled: readStoredEnabled()});
        registry.registerSidebarChannelLinkLabelComponent(ChannelUnreadCount);
        registry.registerGlobalComponent(GlobalEnhancer);
        registry.registerMainMenuAction({
            text: 'Toggle unread message counts',
            action: toggleEnabled,
            mobileIcon: React.createElement('span', {'aria-hidden': 'true'}, '#'),
        });
        registry.registerWebSocketEventHandler('thread_updated', onThreadUpdated);
        registry.registerWebSocketEventHandler('thread_read_changed', onThreadReadChanged);
        registry.registerWebSocketEventHandler('thread_follow_changed', onThreadFollowChanged);
        registry.registerWebSocketEventHandler('multiple_channels_viewed', onMultipleChannelsViewed);
        registry.registerReconnectHandler(function () {
            scheduleRefresh(S.store, 0);
        });
        setupObserver();
        renderThreadsBadge(S.currentTotal, S.currentEnabled);
        scheduleRefresh(store, 0);
    }

    function uninitialize() {
        S.disposed = true;
        if (S.refreshTimer) {
            window.clearTimeout(S.refreshTimer);
            S.refreshTimer = null;
        }
        if (S.observer) {
            S.observer.disconnect();
            S.observer = null;
        }
        try {
            renderThreadsBadge(0, false);
        } catch (e) {
            // ignore DOM teardown races
        }
    }

    window.registerPlugin(M.PLUGIN_ID, {
        initialize: initialize,
        uninitialize: uninitialize,
    });
}());
