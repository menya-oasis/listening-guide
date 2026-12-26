// 曲を、声・ドラム・ベース・その他に分ける。画面を止めないように、裏側で動かす。音は端末の外へ出さない
// 方式: Spleeter (Deezer, 2020) の 4 パートのモデル。大きさの図 (4096 点, 1024 ずつ, 11 kHz まで) から各パートの大きさを推測し、2 乗の割合で元の音を分ける
importScripts('ort.wasm.min.js');
const SR = 44100, N = 4096, HOP = 1024, FR = 512, BIN = 1024, LEN = (FR - 4) * HOP, BOX = 'parts-test-data';
const PARTS = ['vocals', 'drums', 'bass', 'other'], SIZE = { wasm: 11246032, vocals: 19661009, drums: 19661008, bass: 19661007, other: 19661008 }, ALL = Object.values(SIZE).reduce((a, b) => a + b);
const say = (type, x) => postMessage({ type, ...x });

/* ---------- データを読む。2 回目からは、ブラウザに取っておいたものを使う ---------- */
let got = 0;
async function load(name, url) {
  let box = null; try { box = await caches.open(BOX); const h = await box.match(url); if (h) { const b = new Uint8Array(await h.arrayBuffer()); if (b.length === SIZE[name]) { got += b.length; say('load', { p: got / ALL }); return b; } } } catch (e) { box = null; }
  const r = await fetch(url); if (!r.ok) throw new Error('net'); const out = new Uint8Array(SIZE[name]), rd = r.body.getReader(); let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; if (n + value.length > out.length) throw new Error('size'); out.set(value, n); n += value.length; got += value.length; say('load', { p: got / ALL, net: true }); }
  if (n !== out.length) throw new Error('size'); if (box) await box.put(url, new Response(out.slice(), { headers: { 'Content-Type': 'application/octet-stream' } })).catch(() => {}); return out;
}

/* ---------- FFT (複素数, 4096 点)。左を実部、右を虚部に入れて、2 つを 1 回で済ませる ---------- */
const cs = new Float64Array(N / 2), sn = new Float64Array(N / 2), rev = new Uint16Array(N), win = new Float64Array(N);
for (let i = 0; i < N / 2; i++) { cs[i] = Math.cos(2 * Math.PI * i / N); sn[i] = Math.sin(2 * Math.PI * i / N); }
for (let i = 0; i < N; i++) { let r = 0; for (let b = 0; b < 12; b++) if (i >> b & 1) r |= 1 << (11 - b); rev[i] = r; win[i] = .5 - .5 * Math.cos(2 * Math.PI * i / N); }
function fft(re, im, inv) {
  for (let i = 0; i < N; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let s = 2; s <= N; s <<= 1) { const h = s >> 1, st = N / s; for (let i = 0; i < N; i += s) for (let k = 0, w = 0; k < h; k++, w += st) { const c = cs[w], d = inv ? sn[w] : -sn[w], a = i + k, b = a + h, x = re[b] * c - im[b] * d, y = re[b] * d + im[b] * c; re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y; } }
}
// 1 か所ぶん (約 11.8 秒) の、左右の大きさの図
function analyze(L, R) {
  const x = new Float32Array(2 * FR * BIN), re = new Float64Array(N), im = new Float64Array(N), S = [];
  for (let f = 0; f < FR; f++) {
    const o = (f - 3) * HOP; for (let i = 0; i < N; i++) { const j = o + i, w = win[i]; re[i] = (L[j] || 0) * w; im[i] = (R[j] || 0) * w; }
    fft(re, im); const A = Float32Array.from(re), B = Float32Array.from(im); S.push([A, B]);
    for (let k = 0; k < BIN; k++) { const m = (N - k) & (N - 1), a = (A[k] + A[m]) / 2, b = (B[k] - B[m]) / 2, c = (B[k] + B[m]) / 2, d = (A[m] - A[k]) / 2; x[f * BIN + k] = Math.hypot(a, b); x[(FR + f) * BIN + k] = Math.hypot(c, d); }
  }
  return { x, S };
}
// 推測した大きさ E (パートごと) から、p 番目のパートの音を作る。11 kHz より上は、その手前 (7.5〜11 kHz) の割合を使う
function build(S, E, sum, p) {
  const L = new Float32Array(LEN), R = new Float32Array(LEN), re = new Float64Array(N), im = new Float64Array(N), g = [new Float64Array(N / 2 + 1), new Float64Array(N / 2 + 1)];
  for (let f = 0; f < FR; f++) {
    for (let c = 0; c < 2; c++) { const o = (c * FR + f) * BIN; let a = 0, t = 1e-12; for (let k = 0; k < BIN; k++) { g[c][k] = (E[p][o + k] + 2.5e-11) / (sum[o + k] + 1e-10); if (k >= 700) { a += E[p][o + k]; t += sum[o + k]; } } g[c].fill(a / t, BIN); }
    const [A, B] = S[f];
    for (let k = 0; k <= N / 2; k++) { const m = (N - k) & (N - 1), a = (A[k] + A[m]) / 2 * g[0][k], b = (B[k] - B[m]) / 2 * g[0][k], c = (B[k] + B[m]) / 2 * g[1][k], d = (A[m] - A[k]) / 2 * g[1][k]; re[k] = a - d; im[k] = b + c; if (m !== k) { re[m] = a + d; im[m] = c - b; } }
    fft(re, im, true); const o = (f - 3) * HOP; for (let i = 0; i < N; i++) { const j = o + i; if (j < 0 || j >= LEN) continue; const w = win[i] / N / 1.5; L[j] += re[i] * w; R[j] += im[i] * w; }      // 窓の 2 乗を 4 つ重ねた和が 1.5
  }
  return [L, R];
}
// 音量 (ITU-R BS.1770 の K 特性)。a〜b は測る範囲
function loud([L, R], a, b) {
  let e = 0; for (const x of [L, R]) { let p1 = 0, p2 = 0, q1 = 0, q2 = 0, r1 = 0, r2 = 0; for (let i = 0; i < b; i++) {
    const v = x[i], y = 1.5308412300503478 * v - 2.6509799951547297 * p1 + 1.1690790799215869 * p2 + 1.6636551132560204 * q1 - .7125954280732254 * q2; p2 = p1; p1 = v;
    const z = y - 2 * q1 + q2 + 1.9891696736297957 * r1 - .9891990357870394 * r2; q2 = q1; q1 = y; r2 = r1; r1 = z; if (i >= a) e += z * z; } }
  return -.691 + 10 * Math.log10(e / Math.max(1, b - a) + 1e-12);
}
const cut = ([L, R], a, b) => [L, R].map((x) => { const y = x.slice(a, b), n = y.length, m = Math.min(441, n >> 1); for (let i = 0; i < m; i++) { y[i] *= i / m; y[n - 1 - i] *= i / m; } return y; });      // くり返しの継ぎ目で、プツッと鳴らないようにする

onmessage = async ({ data }) => {
  try {
    const { segs } = data, base = new URL('./', location.href).href;
    ort.env.wasm.numThreads = 1; ort.env.wasm.wasmPaths = base; ort.env.wasm.wasmBinary = (await load('wasm', base + 'ort-wasm-simd-threaded.wasm')).buffer;
    const bytes = {}; for (const p of PARTS) bytes[p] = await load(p, base + `models/${p}4.onnx`);
    const X = segs.map((s) => analyze(s.L, s.R)), E = segs.map(() => []); let step = 0; const steps = PARTS.length * segs.length + 1; say('work', { p: .02 });
    for (const p of PARTS) {
      const ses = await ort.InferenceSession.create(bytes[p], { executionProviders: ['wasm'] }); bytes[p] = null;
      for (let i = 0; i < segs.length; i++) { const r = await ses.run({ x: new ort.Tensor('float32', X[i].x, [2, 1, FR, BIN]) }), y = Float32Array.from(r.y.data); for (let k = 0; k < y.length; k++) y[k] *= y[k]; E[i].push(y); say('work', { p: ++step / steps }); }
      await ses.release();
    }
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i], sum = new Float32Array(E[i][0].length); for (const e of E[i]) for (let k = 0; k < sum.length; k++) sum[k] += e[k];
      const w = PARTS.map((_, p) => build(X[i].S, E[i], sum, p)), all = [s.L, s.R], lv = [all, ...w].map((x) => loud(x, s.a, s.b)), pcm = [all, ...w].map((x) => cut(x, s.a, s.b)); E[i] = X[i] = null;
      postMessage({ type: 'seg', i, mix: lv[0], lv: lv.slice(1), pcm }, pcm.flat().map((x) => x.buffer));
    }
    say('done');
  } catch (e) { say('fail', { why: String(e && e.message || e) }); }
};
