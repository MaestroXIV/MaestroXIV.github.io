/* Signs web push messages (ES256). Apps Script has no elliptic curve functions, so the curve is here.
   Messages carry no content: the phone fetches the text itself, with its own sign-in. */
var Vapid = (function () {
  'use strict';
  var B = BigInt, P = B('0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff'), N = B('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551'),
    G = [B('0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'), B('0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5')], Z = B(0), O = B(1), T = B(2), H = B(3);
  function mod(a, m) { var r = a % m; return r < Z ? r + m : r; }
  function inv(a, m) { var r = m, q, n = mod(a, m), t = Z, u = O, x; while (n) { q = r / n; x = r - q * n; r = n; n = x; x = t - q * u; t = u; u = x; } return mod(t, m); }
  function add(a, b) {
    if (!a) return b; if (!b) return a; var s;
    if (a[0] === b[0]) { if (a[1] !== b[1]) return null; s = mod((H * a[0] * a[0] - H) * inv(T * a[1], P), P); } else s = mod((b[1] - a[1]) * inv(b[0] - a[0], P), P);
    var x = mod(s * s - a[0] - b[0], P); return [x, mod(s * (a[0] - x) - a[1], P)];
  }
  function mul(k) { var r = null, p = G; while (k) { if (k & O) r = add(r, p); p = add(p, p); k = k >> O; } return r; }
  function hex(n) { var s = n.toString(16); while (s.length < 64) s = '0' + s; return s; }
  function bytes(h) { var o = []; for (var i = 0; i < h.length; i += 2) o.push(parseInt(h.substr(i, 2), 16)); return o; }
  function num(b) { return B('0x' + b.map(function (x) { return ('0' + (x & 255).toString(16)).slice(-2); }).join('')); }
  // io: { sha256(string) -> bytes, hmac(bytes, bytes) -> bytes, b64(bytes or string) -> base64url without padding }
  return {
    privateFrom: function (b) { return hex(mod(num(b), N - O) + O); },
    publicKey: function (priv, io) { var q = mul(B('0x' + priv)); return io.b64([4].concat(bytes(hex(q[0]) + hex(q[1])))); },
    jwt: function (priv, claims, io) {
      var head = io.b64('{"typ":"JWT","alg":"ES256"}') + '.' + io.b64(JSON.stringify(claims)), z = io.sha256(head), d = B('0x' + priv), e = mod(num(z), N);
      for (var i = 0; ; i++) {
        var k = mod(num(io.hmac(z.concat([i]), bytes(priv))), N); if (!k) continue;
        var r = mod(mul(k)[0], N); if (!r) continue;
        var s = mod(inv(k, N) * (e + r * d), N); if (!s) continue;
        return head + '.' + io.b64(bytes(hex(r) + hex(s)));
      }
    }
  };
})();
if (typeof module !== 'undefined') module.exports = Vapid;
