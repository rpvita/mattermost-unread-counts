'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const DIST = path.join(__dirname, '..', 'dist', 'plugin', 'webapp', 'dist', 'main.js');
const bundle = fs.readFileSync(DIST, 'utf8');

let tests = 0;
function test(name, fn) {
    return Promise.resolve().then(fn).then(() => {
        tests += 1;
        console.log('PASS', name);
    });
}

function makeDom() {
    function El(tag) {
        this.tagName = tag.toUpperCase();
        this.className = '';
        this.children = [];
        this.parentNode = null;
        this.style = {};
        this.attrs = {};
        this._text = '';
        this.title = '';
    }
    Object.defineProperty(El.prototype, 'textContent', {
        get() { return this._text; },
        set(v) { this._text = String(v); },
    });
    El.prototype.appendChild = function (child) {
        if (child.parentNode) child.parentNode.removeChild(child);
        child.parentNode = this;
        this.children.push(child);
        return child;
    };
    El.prototype.removeChild = function (child) {
        const i = this.children.indexOf(child);
        if (i >= 0) this.children.splice(i, 1);
        child.parentNode = null;
    };
    El.prototype.querySelector = function (sel) {
        const cls = sel.startsWith('.') ? sel.slice(1) : null;
        function walk(node) {
            for (const c of node.children) {
                if (cls && (' ' + c.className + ' ').includes(' ' + cls + ' ')) return c;
                if (!cls && c.tagName.toLowerCase() === sel.toLowerCase()) return c;
                const found = walk(c);
                if (found) return found;
            }
            return null;
        }
        return walk(this);
    };
    El.prototype.setAttribute = function (k, v) { this.attrs[k] = String(v); };
    El.prototype.getAttribute = function (k) { return this.attrs[k]; };

    const body = new El('body');
    const link = new El('a');
    link.id = 'sidebarItem_threads';
    const wrapper = new El('div');
    wrapper.className = 'SidebarChannelLinkLabel_wrapper';
    link.appendChild(wrapper);
    body.appendChild(link);
    const doc = {
        body,
        getElementById(id) {
            return id === 'sidebarItem_threads' ? link : null;
        },
        createElement(tag) { return new El(tag); },
    };
    return {doc, body, link, wrapper};
}

function makeRegistry() {
    const calls = [];
    const registry = {
        calls,
        reduce: null,
        componentIds: 0,
        registerReducer(fn) { calls.push(['registerReducer']); registry.reduce = fn; },
        registerSidebarChannelLinkLabelComponent(comp) { calls.push(['label', comp]); registry.label = comp; return 'label1'; },
        registerGlobalComponent(comp) { calls.push(['global', comp]); registry.global = comp; return 'global1'; },
        registerMainMenuAction(item) { calls.push(['menu', item]); registry.menu = item; return 'menu1'; },
        registerWebSocketEventHandler(evt, handler) { calls.push(['ws', evt]); (registry.ws = registry.ws || {})[evt] = handler; },
        registerReconnectHandler(handler) { calls.push(['reconnect']); registry.reconnect = handler; },
    };
    return registry;
}

function makeEnv(options = {}) {
    const dom = makeDom();
    const storage = new Map();
    if (options.storage) Object.entries(options.storage).forEach(([k, v]) => storage.set(k, v));
    const dispatched = [];
    const fetchCalls = [];
    const pending = [];
    const store = {
        state: options.state,
        getState() { return this.state; },
        dispatch(action) {
            dispatched.push(action);
            if (this.state) {
                const key = 'plugins-io.github.rpvita.unreadcounts';
                const current = this.state[key] || require('../src/model.js').initialState(true);
                this.state = Object.assign({}, this.state, {[key]: require('../src/model.js').reducer(current, action)});
            }
        },
    };
    const listeners = {};
    const React = {
        createElement(tag, props, ...children) { return {tag, props, children}; },
        useEffect(fn) { if (typeof fn === 'function') fn(); },
    };
    const ReactRedux = {
        useSelector(selector) { return selector(store.state); },
    };
    const observers = [];
    class MutationObserver {
        constructor(cb) { this.cb = cb; this.disconnected = false; observers.push(this); }
        observe() {}
        disconnect() { this.disconnected = true; }
    }
    const windowObj = {
        location: {origin: 'https://mm.example.test'},
        localStorage: {
            getItem(k) { return storage.has(k) ? storage.get(k) : null; },
            setItem(k, v) { storage.set(k, String(v)); },
        },
        requestAnimationFrame(cb) { cb(); return 1; },
        setTimeout(cb, ms) { const t = setTimeout(cb, Math.min(ms, 5)); pending.push(t); return t; },
        clearTimeout(t) { clearTimeout(t); },
        fetch(url, init) {
            fetchCalls.push({url, init});
            const handler = options.fetch ? options.fetch(url) : Promise.reject(new Error('unexpected fetch'));
            return Promise.resolve(handler);
        },
        console,
    };
    windowObj.React = React;
    windowObj.ReactRedux = ReactRedux;
    let registeredId = null;
    let plugin = null;
    windowObj.registerPlugin = function (id, p) { registeredId = id; plugin = p; };
    const sandbox = {
        window: windowObj,
        document: dom.doc,
        localStorage: windowObj.localStorage,
        console,
        setTimeout: windowObj.setTimeout,
        clearTimeout: windowObj.clearTimeout,
        Promise,
        MutationObserver,
        Date,
        Math,
        Object,
        String,
        Number,
        Array,
        Error,
        isFinite,
        encodeURIComponent,
    };
    sandbox.globalThis = sandbox;
    sandbox.self = windowObj;
    vm.createContext(sandbox);
    return {sandbox, windowObj, dom, storage, dispatched, fetchCalls, store, registry: makeRegistry(), React, ReactRedux, observers, pending,
        getPlugin: () => ({id: registeredId, plugin}), reload: () => vm.runInContext(bundle, sandbox, {filename: 'main.js'})};
}

function supportedState() {
    return {
        entities: {
            general: {config: {Version: '12.2.0', CollapsedThreads: 'always_on', SiteURL: 'https://mm.example.test'}},
            users: {currentUserId: 'me'},
            teams: {teams: {t1: {id: 't1', delete_at: 0}}, myMembers: {t1: {team_id: 't1'}}},
            channels: {
                channels: {'ch1': {id: 'ch1', type: 'O', delete_at: 0, total_msg_count_root: 2}},
                myMembers: {'ch1': {channel_id: 'ch1', msg_count_root: 0, notify_props: {mark_unread: 'all'}}},
                messageCounts: {'ch1': {root: 2, total: 2}},
            },
        },
    };
}

function threadResponse(threads, extra = {}) {
    return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(Object.assign({
            total: threads.length,
            total_unread_threads: threads.length,
            threads,
        }, extra)),
    });
}

(async () => {
    await test('bundle syntax + registration + no secrets/admin/external URLs', () => {
        assert(/window\.registerPlugin\(M\.PLUGIN_ID/.test(bundle));
        assert(!/https?:\/\//.test(bundle.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')), 'no literal remote URLs in runtime bundle');
        assert(!/Bearer|localStorage.*token|MATTERMOST_TOKEN|api\/v4\/admin|sys\/|password/i.test(bundle), 'no auth/admin terms');
    });

    await test('initialize registers supported hooks, toggle, ws events, reconnect, version guard state', () => {
        const env = makeEnv({state: supportedState(), fetch: () => threadResponse([])});
        env.reload();
        const {id, plugin} = env.getPlugin();
        assert.strictEqual(id, 'io.github.rpvita.unreadcounts');
        assert(plugin && typeof plugin.initialize === 'function');
        plugin.initialize(env.registry, env.store);
        const names = env.registry.calls.map(c => c[0]);
        assert(names.includes('registerReducer'));
        assert(names.includes('label'));
        assert(names.includes('global'));
        assert(names.includes('menu'));
        assert(names.includes('reconnect'));
        assert.strictEqual(env.registry.menu.text, 'Toggle unread message counts');
        assert.deepStrictEqual(Object.keys(env.registry.ws).sort(),
            ['multiple_channels_viewed', 'thread_follow_changed', 'thread_read_changed', 'thread_updated']);
        assert(env.dispatched.some(a => a.type === 'UNREAD_COUNTS_SET_ENABLED' && a.enabled === true));
    });

    await test('label component renders per-channel count and respects mute/off/version', () => {
        const env = makeEnv({state: supportedState(), fetch: () => threadResponse([])});
        env.reload();
        const {plugin} = env.getPlugin();
        plugin.initialize(env.registry, env.store);
        env.store.dispatch({type: 'UNREAD_COUNTS_SET_THREADS', threads: [{id: 'th1', post: {channel_id: 'ch1'}, unread_replies: 2, unread_mentions: 1}], complete: true});
        const rendered = env.registry.label({channel: {id: 'ch1'}});
        assert(rendered && rendered.props.className.includes('mm-unread-counts-badge'));
        assert.strictEqual(rendered.children[0], '4'); // 2 root + 2 thread replies
        assert.strictEqual(rendered.props['data-channel-id'], 'ch1');
        assert.strictEqual(rendered.props['aria-label'], '4 unread messages');
        env.registry.menu.action();
        assert.strictEqual(env.registry.label({channel: {id: 'ch1'}}), null);
        assert.strictEqual(env.store.getState()['plugins-io.github.rpvita.unreadcounts'].enabled, false);
        assert.strictEqual(env.storage.get('unreadCounts.enabled'), '0');
        env.registry.menu.action();
        assert.strictEqual(env.storage.get('unreadCounts.enabled'), '1');
    });

    await test('unsupported version performs no fetch and renders no counts', async () => {
        const st = supportedState();
        st.entities.general.config.Version = '12.3.0';
        const env = makeEnv({state: st, fetch: () => threadResponse([{id: 'x', post: {channel_id: 'ch1'}, unread_replies: 5}])});
        env.reload();
        const {plugin} = env.getPlugin();
        plugin.initialize(env.registry, env.store);
        assert.strictEqual(env.fetchCalls.length, 0);
        assert.strictEqual(env.registry.label({channel: {id: 'ch1'}}), null);
    });

    await test('fetch uses only current user/team path and paginates via before', async () => {
        let calls = 0;
        const pages = [
            {id: 'th1', post: {channel_id: 'ch1'}, unread_replies: 1},
            {id: 'th2', post: {channel_id: 'ch1'}, unread_replies: 2},
        ];
        const env = makeEnv({
            state: supportedState(),
            fetch: (url) => {
                calls += 1;
                if (calls === 1) {
                    return threadResponse([pages[0]], {total_unread_threads: 2});
                }
                assert(url.includes('before=th1'));
                return threadResponse([pages[1]], {total_unread_threads: 2});
            },
        });
        env.reload();
        const {plugin} = env.getPlugin();
        plugin.initialize(env.registry, env.store);
        await new Promise(r => setTimeout(r, 30));
        assert(env.fetchCalls.length >= 2);
        env.fetchCalls.forEach(c => {
            assert(c.url.startsWith('/api/v4/users/me/teams/t1/threads?unread=true&extended=true&per_page=200'));
            assert.strictEqual(c.init.credentials, 'same-origin');
            assert(!/admin|sys|password|token=/.test(c.url));
        });
        const st = env.store.getState()['plugins-io.github.rpvita.unreadcounts'];
        assert.strictEqual(st.complete, true);
        assert.strictEqual(st.byChannel.ch1, 3);
        assert.strictEqual(st.totalReplies, 3);
    });

    await test('websocket events update threads and clear on reads', async () => {
        const env = makeEnv({
            state: supportedState(),
            fetch: () => threadResponse([{id: 'th1', post: {channel_id: 'ch1'}, unread_replies: 1, unread_mentions: 0}]),
        });
        env.reload();
        const {plugin} = env.getPlugin();
        plugin.initialize(env.registry, env.store);
        await new Promise(r => setTimeout(r, 20));
        env.registry.ws.thread_updated({
            data: {thread: JSON.stringify({id: 'th1', post: {channel_id: 'ch1'}, unread_replies: 3, unread_mentions: 1})},
            broadcast: {team_id: 't1'},
        });
        assert.strictEqual(env.store.getState()['plugins-io.github.rpvita.unreadcounts'].totalReplies, 3);
        env.registry.ws.thread_updated({
            data: {thread: JSON.stringify({id: 'th1', post: {channel_id: 'ch1'}, unread_replies: 0, unread_mentions: 0})},
            broadcast: {team_id: 't1'},
        });
        assert.strictEqual(env.store.getState()['plugins-io.github.rpvita.unreadcounts'].totalReplies, 0);
        env.registry.ws.thread_read_changed({
            data: {thread_id: 'th1', channel_id: 'ch1', unread_replies: 2, unread_mentions: 0},
            broadcast: {channel_id: 'ch1'},
        });
        assert.strictEqual(env.store.getState()['plugins-io.github.rpvita.unreadcounts'].totalReplies, 2);
        env.registry.ws.thread_read_changed({data: {timestamp: 1}, broadcast: {channel_id: 'ch1'}});
        assert.strictEqual(env.store.getState()['plugins-io.github.rpvita.unreadcounts'].totalReplies, 0);
    });

    await test('threads badge injection adds/updates/removes span and reacts to reconnect/toggle', async () => {
        const env = makeEnv({
            state: supportedState(),
            fetch: () => threadResponse([{id: 'th1', post: {channel_id: 'ch1'}, unread_replies: 5, unread_mentions: 0}]),
        });
        env.reload();
        const {plugin} = env.getPlugin();
        plugin.initialize(env.registry, env.store);
        await new Promise(r => setTimeout(r, 20));
        env.registry.global();
        let badge = env.dom.wrapper.querySelector('.mm-unread-counts-threads-badge');
        assert(badge, 'threads badge injected');
        assert.strictEqual(badge.textContent, '5');
        assert.strictEqual(badge.title, 'Unread thread replies: 5');
        env.registry.menu.action();
        env.registry.global();
        badge = env.dom.wrapper.querySelector('.mm-unread-counts-threads-badge');
        assert.strictEqual(badge, null, 'toggle removes threads badge');
        env.registry.reconnect();
        await new Promise(r => setTimeout(r, 20));
        assert(env.fetchCalls.length >= 2, 'reconnect triggers refresh');
    });

    await test('handler failure degrades to root-only and does not throw', async () => {
        const env = makeEnv({
            state: supportedState(),
            fetch: () => Promise.resolve({ok: false, status: 500, json: () => Promise.resolve({})}),
        });
        env.reload();
        const {plugin} = env.getPlugin();
        plugin.initialize(env.registry, env.store);
        await new Promise(r => setTimeout(r, 20));
        const st = env.store.getState()['plugins-io.github.rpvita.unreadcounts'];
        assert.strictEqual(st.complete, false);
        assert.strictEqual(st.totalReplies, 0);
        const rendered = env.registry.label({channel: {id: 'ch1'}});
        assert.strictEqual(rendered.children[0], '2');
    });

    console.log(`PLUGIN TESTS PASSED: ${tests}`);
})().catch(e => { console.error(e); process.exit(1); });
