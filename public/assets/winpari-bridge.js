(function () {
  // Polyfill CanvasRenderingContext2D.prototype.roundRect for older webviews
  if (
    typeof CanvasRenderingContext2D !== 'undefined' &&
    !CanvasRenderingContext2D.prototype.roundRect
  ) {
    CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, radii) {
      var r = Array.isArray(radii) ? radii[0] : radii || 0;
      if (w < 2 * r) r = w / 2;
      if (h < 2 * r) r = h / 2;
      this.beginPath();
      this.moveTo(x + r, y);
      this.arcTo(x + w, y, x + w, y + h, r);
      this.arcTo(x + w, y + h, x, y + h, r);
      this.arcTo(x, y + h, x, y, r);
      this.arcTo(x, y, x + w, y, r);
      this.closePath();
      return this;
    };
  }

  // Purge legacy browser-only demo wallet caches so no fake credits ever appear
  try {
    localStorage.removeItem('winpari_casino_wallet_v1');
    localStorage.removeItem('aviator_tzs_balance_v1');
    localStorage.removeItem('jetx_tzs_balance_v1');
  } catch (e) {
    // ignore storage access issues
  }

  var state = {
    balance: 0,
    currency: 'TZS',
    signedIn: false,
    minBet: 100,
    maxBet: 5000000,
    synced: false,
  };

  var audioPrefs = {
    masterEnabled: true,
    musicEnabled: false,
    sfxEnabled: true,
    notificationsEnabled: true,
    masterVolume: 0.72,
    musicVolume: 0.35,
    sfxVolume: 0.82,
    muted: false,
  };

  var listeners = [];
  var audioListeners = [];
  var pendingTx = {};
  var activeRoundIds = {}; // gameId -> roundId issued by server
  var txSeq = 0;

  function notify() {
    for (var i = 0; i < listeners.length; i++) {
      try {
        listeners[i](Object.assign({}, state));
      } catch (e) {
        // ignore listener failure
      }
    }
  }

  function notifyAudio() {
    for (var i = 0; i < audioListeners.length; i++) {
      try {
        audioListeners[i](Object.assign({}, audioPrefs));
      } catch (e) {
        // ignore
      }
    }
  }

  function postToParent(payload) {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(payload, window.location.origin);
        return true;
      }
    } catch (e) {
      try {
        if (window.parent && window.parent !== window) {
          window.parent.postMessage(payload, '*');
          return true;
        }
      } catch (err2) {
        // ignore
      }
    }
    return false;
  }

  function showBannerToast(msg, isError) {
    try {
      if (!document.body) return;
      var el = document.getElementById('wp-bridge-toast');
      if (!el) {
        el = document.createElement('div');
        el.id = 'wp-bridge-toast';
        el.style.cssText =
          'position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:99999;' +
          'max-width:92vw;padding:10px 16px;border-radius:12px;font:800 13px/1.35 system-ui,-apple-system,sans-serif;' +
          'box-shadow:0 14px 36px rgba(0,0,0,.55);transition:opacity .2s ease;pointer-events:none;text-align:center;';
        document.body.appendChild(el);
      }
      el.textContent = String(msg || '');
      if (isError) {
        el.style.background = 'rgba(127, 29, 29, 0.96)';
        el.style.border = '1px solid rgba(248, 113, 113, 0.7)';
        el.style.color = '#fee2e2';
      } else {
        el.style.background = 'rgba(16, 25, 20, 0.96)';
        el.style.border = '1px solid rgba(0, 217, 130, 0.65)';
        el.style.color = '#dcfce7';
      }
      el.style.opacity = '1';
      clearTimeout(el._t);
      el._t = setTimeout(function () {
        el.style.opacity = '0';
      }, 3000);
    } catch (e) {
      // ignore
    }
  }

  // Forward audio gain/mute scaling cleanly inside HTML5 game iframes
  window.WinPariAudio = {
    getPrefs: function () {
      return Object.assign({}, audioPrefs);
    },
    isSfxActive: function () {
      return Boolean(audioPrefs.masterEnabled && !audioPrefs.muted && audioPrefs.sfxEnabled);
    },
    getSfxGain: function (baseGain) {
      if (!audioPrefs.masterEnabled || audioPrefs.muted || !audioPrefs.sfxEnabled) return 0;
      return Math.max(0, Math.min(1, (Number(baseGain) || 0.12) * audioPrefs.masterVolume * audioPrefs.sfxVolume));
    },
    onPrefs: function (cb) {
      if (typeof cb === 'function') {
        audioListeners.push(cb);
        cb(Object.assign({}, audioPrefs));
      }
    },
    play: function (effect, opts) {
      if (!window.WinPariAudio.isSfxActive()) return;
      postToParent({ type: 'winpari-audio-effect', effect: effect, opts: opts || {} });
    },
    startLoop: function (loopId) {
      postToParent({ type: 'winpari-audio-loop', action: 'start', loopId: loopId });
    },
    loopIntensity: function (loopId, intensity) {
      postToParent({ type: 'winpari-audio-loop', action: 'intensity', loopId: loopId, intensity: intensity });
    },
    stopLoop: function (loopId) {
      postToParent({ type: 'winpari-audio-loop', action: 'stop', loopId: loopId });
    },
    stopAll: function () {
      postToParent({ type: 'winpari-audio-loop', action: 'stopAll' });
    },
  };

  // Stop loops cleanly when iframe unloads or hides
  window.addEventListener('pagehide', function () {
    window.WinPariAudio.stopAll();
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) window.WinPariAudio.stopAll();
  });

  window.addEventListener('message', function (ev) {
    if (ev.source !== window.parent) return;
    var d = ev && ev.data;
    if (!d || typeof d !== 'object') return;
    if (d.type === 'winpari-wallet-sync') {
      state.balance = Math.max(0, Number(d.balance) || 0);
      state.currency = String(d.currency || 'TZS');
      state.signedIn = Boolean(d.signedIn);
      if (Number(d.minBet) > 0) state.minBet = Number(d.minBet);
      if (Number(d.maxBet) > 0) state.maxBet = Number(d.maxBet);
      state.synced = true;
      notify();
    } else if (d.type === 'winpari-audio-prefs' && d.prefs) {
      audioPrefs = Object.assign({}, audioPrefs, d.prefs);
      notifyAudio();
    } else if (d.type === 'winpari-sound') {
      audioPrefs.masterEnabled = Boolean(d.enabled);
      notifyAudio();
    } else if (d.type === 'winpari-tx-reply' && d.txId && pendingTx[d.txId]) {
      var entry = pendingTx[d.txId];
      delete pendingTx[d.txId];
      clearTimeout(entry.timer);
      if (typeof d.balance === 'number') {
        state.balance = Math.max(0, d.balance);
      }
      if (d.currency) state.currency = String(d.currency);
      if (typeof d.signedIn === 'boolean') state.signedIn = d.signedIn;
      state.synced = true;
      if (d.roundId && entry.gameId) {
        activeRoundIds[entry.gameId] = d.roundId;
      }
      notify();
      entry.resolve({
        ok: Boolean(d.ok),
        balance: state.balance,
        roundId: d.roundId || null,
        serverResult: d.serverResult || null,
        error: d.error || '',
      });
    }
  });

  function sendTx(action, payload) {
    return new Promise(function (resolve) {
      if (!window.parent || window.parent === window) {
        resolve({
          ok: false,
          balance: state.balance,
          error: 'Please open this game inside your WinPari account.',
        });
        return;
      }
      var txId = 'tx-' + Date.now() + '-' + ++txSeq + '-' + Math.random().toString(36).slice(2, 6);
      var timer = setTimeout(function () {
        if (pendingTx[txId]) {
          delete pendingTx[txId];
          resolve({
            ok: false,
            balance: state.balance,
            error: 'Server sync timed out. Please try again.',
          });
        }
      }, 8000);
      pendingTx[txId] = { resolve: resolve, timer: timer, gameId: payload && payload.gameId };
      postToParent(
        Object.assign(
          { type: 'winpari-tx', txId: txId, action: action, idempotencyKey: txId },
          payload || {}
        )
      );
    });
  }

  window.WinPariBridge = {
    getState: function () {
      return Object.assign({}, state);
    },
    onSync: function (cb) {
      if (typeof cb === 'function') {
        listeners.push(cb);
        cb(Object.assign({}, state));
      }
    },
    requestSync: function () {
      postToParent({ type: 'winpari-request-sync' });
    },
    formatMoney: function (n) {
      var v = Math.max(0, Number(n) || 0);
      return (
        v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) +
        ' ' +
        state.currency
      );
    },
    toast: function (msg, isError) {
      showBannerToast(msg, isError);
    },
    openDeposit: function () {
      if (!state.signedIn) {
        showBannerToast('Please log in to deposit and play.', true);
        postToParent({ type: 'winpari-open-login' });
        return;
      }
      postToParent({ type: 'winpari-open-deposit' });
    },
    openLogin: function () {
      postToParent({ type: 'winpari-open-login' });
    },
    debit: function (gameId, gameName, amount) {
      var amt = Math.round((Number(amount) || 0) * 100) / 100;
      if (!state.signedIn) {
        showBannerToast('Please log in to play with real funds.', true);
        postToParent({ type: 'winpari-open-login' });
        return Promise.resolve({ ok: false, balance: state.balance, error: 'Login required' });
      }
      if (!(amt > 0)) {
        showBannerToast('Invalid stake amount.', true);
        return Promise.resolve({ ok: false, balance: state.balance, error: 'Invalid stake' });
      }
      if (amt > state.balance) {
        showBannerToast('Insufficient balance. Tap + Deposit.', true);
        return Promise.resolve({ ok: false, balance: state.balance, error: 'Insufficient balance' });
      }
      return sendTx('debit', { gameId: gameId, gameName: gameName, amount: amt }).then(function (res) {
        if (!res.ok && res.error) showBannerToast(res.error, true);
        return res;
      });
    },
    refund: function (gameId, gameName, amount) {
      var roundId = activeRoundIds[gameId] || null;
      delete activeRoundIds[gameId];
      return sendTx('refund', { gameId: gameId, gameName: gameName, amount: Number(amount) || 0, roundId: roundId });
    },
    settle: function (gameId, gameName, stake, payout, outcome, summary) {
      var roundId = activeRoundIds[gameId] || null;
      delete activeRoundIds[gameId];
      // Note: parent & server IGNORE client-provided payout/outcome and settle strictly using server RNG/state
      return sendTx('settle', {
        gameId: gameId,
        gameName: gameName,
        roundId: roundId,
        stake: Number(stake) || 0,
        claimedPayout: Number(payout) || 0,
        claimedOutcome: outcome || 'loss',
        summary: summary || gameName,
      });
    },
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      postToParent({ type: 'winpari-request-sync' });
    });
  } else {
    postToParent({ type: 'winpari-request-sync' });
  }
})();
