// Scores predicted support against the real surveys, next to three simple alternatives the engine has to beat.
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length, r1 = (x) => Math.round(x * 10) / 10;
export function score(items, pred, old = {}) {
  const it = items.filter((i) => pred[i.id]);
  const mae = (f) => mean(it.map((i) => Math.abs(f(i) - i.for)));
  const others = (i) => mean(items.filter((j) => j !== i).map((j) => j.for));
  const ag = it.filter((i) => i.against != null), px = it.map((i) => pred[i.id].for), py = it.map((i) => i.for), mx = mean(px), my = mean(py);
  const cov = mean(px.map((x, k) => (x - mx) * (py[k] - my))), sd = (a, m) => Math.sqrt(mean(a.map((v) => (v - m) ** 2)));
  const s = {
    items: it.length, mae: r1(mae((i) => pred[i.id].for)), bias: r1(mean(it.map((i) => pred[i.id].for - i.for))), corr: it.length > 2 ? Math.round((cov / (sd(px, mx) * sd(py, my) || 1)) * 100) / 100 : null,
    maeAgainst: ag.length ? r1(mean(ag.map((i) => Math.abs(pred[i.id].against - i.against)))) : null, worst: r1(Math.max(...it.map((i) => Math.abs(pred[i.id].for - i.for)))),
    naive50: r1(mae(() => 50)), naiveMean: r1(mae(others)), oldEngine: it.every((i) => old[i.id] != null) ? r1(mae((i) => old[i.id])) : null,
  };
  s.passed = it.length === items.length && s.mae < Math.min(s.naive50, s.naiveMean, s.oldEngine ?? Infinity);
  return s;
}
