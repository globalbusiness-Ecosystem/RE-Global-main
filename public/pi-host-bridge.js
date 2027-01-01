/* Pi payment bridge: HOST side.
 * Load this on the registered Pi app page (the pinet.com address) after the page has done its Pi sign-in:
 *   <script src="https://re-global-main.vercel.app/pi-host-bridge.js?v=1"></script>
 * and show the platform in a full-page iframe. The platform asks this script to sign in and to pay, because Pi only lets
 * the page it knows do those. It only talks to the platform's exact origin and only to iframes of this page.
 * It never keeps or sends the access token anywhere except back to that origin. The server checks every payment itself.
 */
(function () {
  'use strict';
  // Loaded twice (for example a page that renders the tag and also adds it by code)? Listen once, so a payment can never start twice.
  if (window.__rePiHostBridge) return;
  window.__rePiHostBridge = true;
  var CHILD = 'https://re-global-main.vercel.app';
  var TAG = 're-pi-bridge';
  var SCOPES = { payments: 1, username: 1 };

  function childFrame(source) {
    var frames = document.getElementsByTagName('iframe');
    for (var i = 0; i < frames.length; i++) { if (frames[i].contentWindow === source) return true; }
    return false;
  }
  function send(source, msg) {
    msg[TAG] = 1;
    try { source.postMessage(msg, CHILD); } catch (e) { /* the frame is gone */ }
  }
  function text(v, max) { return typeof v === 'string' ? v.slice(0, max) : ''; }
  function usePi(run) {
    if (!window.Pi) return Promise.reject(new Error('Pi SDK unavailable'));
    return Promise.resolve().then(run).catch(function (e) {
      if (/not initiali[sz]ed/i.test(String(e && e.message))) {
        try { window.Pi.init({ version: '2.0' }); } catch (x) { /* already initialised */ }
        return run();
      }
      throw e;
    });
  }
  function validScopes(s) {
    if (!Array.isArray(s) || s.length === 0 || s.length > 2) return false;
    for (var i = 0; i < s.length; i++) { if (typeof s[i] !== 'string' || !SCOPES[s[i]]) return false; }
    return true;
  }
  function validPayment(p) {
    if (!p || typeof p !== 'object') return null;
    var amount = Number(p.amount);
    if (!isFinite(amount) || amount <= 0 || amount > 1e9) return null;
    var memo = text(p.memo, 200);
    var meta = p.metadata && typeof p.metadata === 'object' && !Array.isArray(p.metadata) ? p.metadata : {};
    var json;
    try { json = JSON.stringify(meta); } catch (e) { return null; }
    if (json.length > 4000) return null;
    return { amount: amount, memo: memo, metadata: JSON.parse(json) };
  }

  function onAuth(source, d) {
    if (typeof d.id !== 'string' || !validScopes(d.scopes)) { send(source, { t: 'auth-result', id: d.id, ok: false, message: 'Bad request' }); return; }
    var incomplete = null;
    usePi(function () { return window.Pi.authenticate(d.scopes, function (p) { incomplete = p; }); }).then(function (r) {
      send(source, { t: 'auth-result', id: d.id, ok: true, accessToken: r.accessToken, user: { uid: r.user.uid, username: r.user.username }, incomplete: incomplete });
    }, function (e) {
      send(source, { t: 'auth-result', id: d.id, ok: false, message: text(e && e.message, 200) || 'Pi sign-in failed' });
    });
  }
  function onPay(source, d) {
    var id = d.id;
    var data = typeof id === 'string' ? validPayment(d.data) : null;
    function ev(kind, extra) { var m = { t: 'pay-event', id: id, kind: kind }; for (var k in extra) m[k] = extra[k]; send(source, m); }
    if (!data) { ev('error', { message: 'Bad payment request' }); return; }
    usePi(function () {
      window.Pi.createPayment(data, {
        onReadyForServerApproval: function (paymentId) { ev('approval', { paymentId: text(paymentId, 200) }); },
        onReadyForServerCompletion: function (paymentId, txid) { ev('completion', { paymentId: text(paymentId, 200), txid: text(txid, 200) }); },
        onCancel: function (paymentId) { ev('cancel', { paymentId: text(paymentId, 200) }); },
        onError: function (error, payment) { ev('error', { message: text(error && error.message, 200) || 'Payment error', paymentId: text(payment && payment.identifier, 200) }); }
      });
    }).catch(function (e) { ev('error', { message: text(e && e.message, 200) || 'Payment error' }); });
  }

  window.addEventListener('message', function (event) {
    if (event.origin !== CHILD) return;
    var d = event.data;
    if (!d || typeof d !== 'object' || d[TAG] !== 1 || typeof d.t !== 'string') return;
    if (!childFrame(event.source)) return;
    if (d.t === 'hello') send(event.source, { t: 'hello-ack', v: 1 });
    else if (d.t === 'auth') onAuth(event.source, d);
    else if (d.t === 'pay') onPay(event.source, d);
  });
})();
