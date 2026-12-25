/**
 * Endless Treasure - optional account sync (Supabase).
 *
 * The app stays local-first: localStorage is still the source of truth while
 * signed out, and every write lands there first. When a user signs in, settings
 * (theme, voice, scope, dials) and the current journey are mirrored to one row
 * in `user_state`. Nothing here runs until js/cloud-config.js is filled in.
 */
(function () {
  'use strict';

  var cfg = window.ET_CLOUD_CONFIG || {};
  var SDK_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js';
  var TABLE = 'user_state';
  var HISTORY_TABLE = 'walk_history';
  var FLUSH_MS = 1200;

  var client = null;
  var user = null;
  var accessToken = null;
  var ready = false;
  var hydrated = false;
  var configured = !!(cfg.supabaseUrl && cfg.supabaseAnonKey);

  var settings = {};
  var journey = null;
  var pending = {};
  var flushTimer = 0;
  var mode = 'signin';

  function $(id) { return document.getElementById(id); }

  function showStatus(text, bad) {
    var el = $('accountStatus');
    if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('bad', !!bad);
  }

  function syncButton() {
    var btn = $('accountBtn');
    if (!btn) return;
    btn.hidden = !configured;
    if (!configured) return;
    if (user) {
      var label = (user.email || 'Account').split('@')[0];
      btn.textContent = label.length > 12 ? label.slice(0, 11) + '…' : label;
      btn.title = 'Signed in as ' + user.email + ' — manage sync';
      btn.setAttribute('aria-label', 'Account: signed in as ' + user.email);
    } else {
      btn.textContent = 'Sign in';
      btn.title = 'Sign in to sync your walk across devices';
      btn.setAttribute('aria-label', 'Sign in to sync your walk');
    }
  }

  function paintDialog() {
    var fields = $('accountFields');
    var actions = $('accountActions');
    var signed = $('accountSignedIn');
    var title = $('accountTitle');
    var note = $('accountNote');
    var who = $('accountWho');
    if (!fields || !actions || !signed) return;

    fields.hidden = !!user;
    actions.hidden = !!user;
    signed.hidden = !user;
    if (title) title.textContent = user ? 'Account sync' : (mode === 'signup' ? 'Create an account' : 'Sign in to sync');
    var submit = $('accountSubmit');
    if (submit) submit.textContent = mode === 'signup' ? 'Create account' : 'Sign in';
    var toggle = $('accountSignup');
    if (toggle) toggle.textContent = mode === 'signup' ? 'I already have an account' : 'Create account';
    if (note) {
      note.textContent = user
        ? 'Your path, filters, searches, and settings are saved to this account.'
        : 'Your walk, filters, and searches stay on this device until you sign in.';
    }
    if (who) who.textContent = user ? (user.email || 'Signed in') : '';
    showStatus('');
  }

  function openDialog() {
    var dlg = $('accountDialog');
    if (!dlg || !configured) return;
    mode = 'signin';
    paintDialog();
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', '');
    if (user) loadHistory();
  }

  function closeDialog() {
    var dlg = $('accountDialog');
    if (!dlg) return;
    if (typeof dlg.close === 'function' && dlg.open) dlg.close();
    else dlg.removeAttribute('open');
  }

  function loadSdk() {
    if (window.supabase && window.supabase.createClient) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = SDK_URL;
      s.async = true;
      s.onload = function () {
        if (window.supabase && window.supabase.createClient) resolve();
        else reject(new Error('Supabase SDK did not initialise'));
      };
      s.onerror = function () { reject(new Error('Supabase SDK failed to load')); };
      document.head.appendChild(s);
    });
  }

  function queuePush() {
    if (!ready || !user) return;
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = setTimeout(function () { flushTimer = 0; push(); }, FLUSH_MS);
  }

  async function push() {
    if (!client || !user) return false;
    var payload = {
      user_id: user.id,
      settings: settings,
      journey: journey,
      updated_at: new Date().toISOString()
    };
    try {
      var res = await client.from(TABLE).upsert(payload);
      if (res.error) throw res.error;
      return true;
    } catch (e) {
      console.warn('Cloud sync push failed:', e && (e.message || e));
      return false;
    }
  }

  function setHistoryStatus(text, bad) {
    var el = $('historyStatus');
    if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('bad', !!bad);
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function formatDate(value) {
    var date = new Date(value);
    return Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleString();
  }

  async function loadHistory() {
    var list = $('historyList');
    if (!list || !client || !user) return;
    var detail = $('historyDetail');
    if (detail) detail.hidden = true;
    list.hidden = false;
    setHistoryStatus('Loading past walks…');
    try {
      var res = await client.from(HISTORY_TABLE)
        .select('id, title, current_ref, started_at, ended_at')
        .eq('user_id', user.id)
        .order('ended_at', { ascending: false })
        .limit(50);
      if (res.error) throw res.error;
      var rows = res.data || [];
      list.innerHTML = rows.length ? rows.map(function (row) {
        var title = escapeHtml(row.title || 'Untitled walk');
        var verse = row.current_ref ? ' · ' + escapeHtml(row.current_ref) : '';
        return '<li class="account-history-item"><div class="account-history-summary">' +
          '<span class="account-history-title">' + title + '</span>' +
          '<span class="account-history-meta">' + escapeHtml(formatDate(row.ended_at || row.started_at)) + verse + '</span>' +
          '</div><div class="account-history-actions">' +
          '<button type="button" data-view-walk="' + escapeHtml(row.id) + '">View</button>' +
          '<button type="button" data-resume-walk="' + escapeHtml(row.id) + '">Resume</button>' +
          '</div></li>';
      }).join('') : '<li class="account-history-empty">No past walks yet. Starting a new walk archives the current one.</li>';
      setHistoryStatus(rows.length ? rows.length + ' past walk' + (rows.length === 1 ? '' : 's') : '');
    } catch (e) {
      setHistoryStatus('Could not load history. Apply the walk-history SQL migration, then refresh.', true);
      console.warn('Walk history load failed:', e && (e.message || e));
    }
  }

  async function archiveWalk(record, options) {
    if (!user || !record || !record.journey) return false;
    var urgent = !!(options && options.urgent);
    var row = {
      user_id: user.id,
      title: record.title || 'Untitled walk',
      current_ref: record.currentRef || null,
      journey: record.journey,
      started_at: record.startedAt || record.journey.startedAt || new Date().toISOString(),
      ended_at: new Date().toISOString()
    };
    // On unload the page may disappear before a normal client request finishes.
    // A keepalive REST insert is the last reliable chance to save the walk.
    if (urgent && cfg.supabaseUrl && cfg.supabaseAnonKey) {
      try {
        var url = cfg.supabaseUrl.replace(/\/$/, '') + '/rest/v1/' + HISTORY_TABLE;
        fetch(url, {
          method: 'POST',
          keepalive: true,
          headers: {
            'apikey': cfg.supabaseAnonKey,
            'Authorization': 'Bearer ' + (accessToken || cfg.supabaseAnonKey),
            'Content-Type': 'application/json',
            'Prefer': 'return=minimal'
          },
          body: JSON.stringify(row)
        }).catch(function () {});
        return true;
      } catch (e) {
        console.warn('Walk archive beacon failed:', e && (e.message || e));
      }
    }
    if (!client) return false;
    try {
      var result = await client.from(HISTORY_TABLE).insert(row);
      if (result.error) throw result.error;
      loadHistory();
      return true;
    } catch (e) {
      console.warn('Walk archive failed:', e && (e.message || e));
      return false;
    }
  }

  async function getArchivedWalk(id) {
    if (!client || !user) throw new Error('Sign in to open walk history.');
    var res = await client.from(HISTORY_TABLE)
      .select('id, title, current_ref, started_at, ended_at, journey')
      .eq('id', id).eq('user_id', user.id).maybeSingle();
    if (res.error) throw res.error;
    if (!res.data || !res.data.journey) throw new Error('That past walk could not be found.');
    return res.data;
  }

  async function removeArchivedWalk(id) {
    if (!client || !user) return;
    var res = await client.from(HISTORY_TABLE).delete().eq('id', id).eq('user_id', user.id);
    if (res.error) throw res.error;
  }

  async function pull() {
    if (!client || !user) return null;
    var res;
    try {
      res = await client.from(TABLE).select('settings, journey').eq('user_id', user.id).maybeSingle();
      if (res.error) throw res.error;
    } catch (e) {
      // Let local writes resume syncing even if this read failed; the next
      // successful push reconciles the row.
      hydrated = true;
      throw e;
    }
    if (!res.data) {
      settings = {};
      journey = null;
      pending = {};
      hydrated = true;
      return { exists: false, settings: null, journey: null };
    }
    settings = res.data.settings && typeof res.data.settings === 'object' ? res.data.settings : {};
    journey = res.data.journey || null;
    // The server copy wins on a fresh load; ignore any writes queued while the
    // app was still booting with its local defaults.
    pending = {};
    hydrated = true;
    return { exists: true, settings: settings, journey: journey };
  }

  async function seed(localSettings, localJourney) {
    if (!client || !user) return;
    settings = localSettings && typeof localSettings === 'object' ? localSettings : {};
    journey = localJourney || null;
    pending = {};
    hydrated = true;
    await push();
  }

  async function handleSignedIn() {
    try {
      var res = await pull();
      if (!res) return;
      if (!res.exists) {
        var local = typeof api.getLocalSeed === 'function' ? api.getLocalSeed() : {};
        await seed(local && local.settings, local && local.journey);
      } else if (typeof api.onSync === 'function') {
        api.onSync(res);
      }
    } catch (e) {
      console.warn('Cloud sync pull failed:', e && (e.message || e));
      showStatus('Could not load saved data. Working offline.', true);
    }
  }

  async function init() {
    if (!configured) {
      syncButton();
      return false;
    }
    if (ready) return true;
    try {
      await loadSdk();
      client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
        auth: { persistSession: true, autoRefreshToken: true }
      });
    } catch (e) {
      console.warn('Cloud sync unavailable:', e && (e.message || e));
      return false;
    }
    ready = true;

    try {
      var sess = await client.auth.getSession();
      var session = sess && sess.data && sess.data.session;
      user = session ? session.user : null;
      accessToken = session ? session.access_token : null;
    } catch (e) {
      user = null;
      accessToken = null;
    }

    client.auth.onAuthStateChange(function (event, session) {
      var was = user;
      user = session ? session.user : null;
      accessToken = session ? session.access_token : null;
      syncButton();
      if (!was && user) handleSignedIn();
      else if (was && !user) {
        hydrated = false;
        accessToken = null;
        pending = {};
        if (flushTimer) { clearTimeout(flushTimer); flushTimer = 0; }
      }
    });

    syncButton();
    wireUi();
    return true;
  }

  function wireUi() {
    var btn = $('accountBtn');
    var dlg = $('accountDialog');
    var form = $('accountForm');
    var close = $('accountClose');
    var signout = $('accountSignout');
    var signup = $('accountSignup');
    var historyList = $('historyList');
    var historyRefresh = $('historyRefresh');
    var historyBack = $('historyBack');
    if (!btn || !dlg || !form || btn.dataset.wired) return;
    btn.dataset.wired = '1';

    btn.addEventListener('click', openDialog);
    if (historyRefresh) historyRefresh.addEventListener('click', loadHistory);
    if (historyBack) historyBack.addEventListener('click', function () {
      var detail = $('historyDetail');
      if (detail) detail.hidden = true;
      if (historyList) historyList.hidden = false;
      setHistoryStatus('');
    });
    if (historyList) historyList.addEventListener('click', async function (e) {
      var viewButton = e.target.closest('[data-view-walk]');
      var resumeButton = e.target.closest('[data-resume-walk]');
      var button = viewButton || resumeButton;
      if (!button) return;
      button.disabled = true;
      try {
        var row = await getArchivedWalk(viewButton ? button.dataset.viewWalk : button.dataset.resumeWalk);
        if (viewButton) {
          if (!api.onView) throw new Error('History details are unavailable.');
          var model = await api.onView(row);
          $('historyDetailTitle').textContent = model.title || row.title || 'Past walk';
          $('historyDetailSeed').textContent = model.seed || 'Not recorded';
          $('historyDetailStarted').textContent = formatDate(row.started_at);
          $('historyDetailEnded').textContent = formatDate(row.ended_at);
          var verses = $('historyVerses');
          verses.replaceChildren();
          (model.verses || []).forEach(function (v) {
            var li = document.createElement('li');
            var ref = document.createElement('span');
            ref.className = 'history-verse-ref';
            ref.textContent = v.ref || '';
            li.appendChild(ref);
            if (v.text) {
              var text = document.createElement('span');
              text.className = 'history-verse-text';
              text.textContent = v.text;
              li.appendChild(text);
            }
            verses.appendChild(li);
          });
          $('historyList').hidden = true;
          $('historyDetail').hidden = false;
          setHistoryStatus('');
        } else {
          if (!api.onResume) throw new Error('Resume is unavailable.');
          setHistoryStatus('Opening past walk…');
          var resumed = await api.onResume(row.journey);
          if (resumed === false) throw new Error('That past walk could not be restored.');
          await removeArchivedWalk(row.id);
          await loadHistory();
          closeDialog();
        }
      } catch (err) {
        setHistoryStatus((err && err.message) || 'Could not open that walk.', true);
      } finally {
        button.disabled = false;
      }
    });
    if (close) close.addEventListener('click', closeDialog);
    dlg.addEventListener('click', function (e) {
      if (e.target === dlg) closeDialog();
    });

    if (signup) {
      signup.addEventListener('click', function () {
        mode = mode === 'signup' ? 'signin' : 'signup';
        paintDialog();
        var submit = $('accountSubmit');
        if (submit) submit.textContent = mode === 'signup' ? 'Create account' : 'Sign in';
        if (signup) signup.textContent = mode === 'signup' ? 'I already have an account' : 'Create account';
        var pw = $('accountPassword');
        if (pw) pw.autocomplete = mode === 'signup' ? 'new-password' : 'current-password';
      });
    }

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      var email = ($('accountEmail') || {}).value || '';
      var pw = ($('accountPassword') || {}).value || '';
      if (!email || !pw) return;
      if (!client) {
        showStatus('Cloud sync is unavailable right now. Check your connection.', true);
        return;
      }
      var submit = $('accountSubmit');
      if (submit) submit.disabled = true;
      showStatus(mode === 'signup' ? 'Creating your account…' : 'Signing in…');
      try {
        var res = mode === 'signup'
          ? await client.auth.signUp({ email: email, password: pw })
          : await client.auth.signInWithPassword({ email: email, password: pw });
        if (res.error) throw res.error;
        if (mode === 'signup' && res.data && !res.data.session) {
          showStatus('Check your email to confirm the account, then sign in.');
          mode = 'signin';
          var s2 = $('accountSubmit');
          if (s2) s2.textContent = 'Sign in';
        } else {
          closeDialog();
        }
      } catch (err) {
        showStatus((err && err.message) || 'Sign in failed.', true);
      } finally {
        if (submit) submit.disabled = false;
      }
    });

    if (signout) {
      signout.addEventListener('click', async function () {
        try { await client.auth.signOut(); } catch (e) {}
        closeDialog();
      });
    }
  }

  var api = {
    init: init,
    pull: pull,
    seed: seed,
    signIn: function (email, pw) { return client.auth.signInWithPassword({ email: email, password: pw }); },
    signUp: function (email, pw) { return client.auth.signUp({ email: email, password: pw }); },
    signOut: function () { return client ? client.auth.signOut() : Promise.resolve(); },
    signedIn: function () { return !!user; },
    user: function () { return user; },
    queueSetting: function (k, v) {
      if (!configured || !user) return;
      pending[k] = v;
      if (!hydrated) return;
      settings[k] = v;
      queuePush();
    },
    queueJourney: function (state) {
      if (!configured || !user) return;
      journey = state;
      if (!hydrated) return;
      queuePush();
    },
    flush: function () {
      if (flushTimer) { clearTimeout(flushTimer); flushTimer = 0; }
      return push();
    },
    archiveWalk: archiveWalk,
    refreshHistory: loadHistory,
    onSync: null,
    onResume: null,
    onView: null,
    getLocalSeed: null
  };

  window.ETCloud = api;

  // Bind the dialog even if the SDK cannot load (offline first visit), so the
  // button still explains the situation instead of doing nothing.
  wireUi();

  if ('serviceWorker' in navigator || document.readyState !== 'loading') {
    // Elements exist because this script runs at the end of <body>.
    syncButton();
  } else {
    document.addEventListener('DOMContentLoaded', syncButton);
  }

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') api.flush();
  });
  window.addEventListener('pagehide', function () { api.flush(); });
})();
