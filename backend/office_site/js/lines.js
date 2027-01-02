// What changes between two texts, line by line: [sign, line] with "-", "+" or " ". Every line of both is in it.
export function lines(was, now) {
  const a = was === '' ? [] : was.split('\n'),
    b = now === '' ? [] : now.split('\n');
  let s = 0,
    e = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  const x = a.slice(s, a.length - e),
    y = b.slice(s, b.length - e),
    same = (l) => l.map((t) => [' ', t]),
    out = [];
  if (x.length * y.length > 250000) out.push(...x.map((t) => ['-', t]), ...y.map((t) => ['+', t])); // too much to compare: all of the old, then all of the new
  else {
    const n = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1));
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) n[i][j] = x[i] === y[j] ? n[i + 1][j + 1] + 1 : Math.max(n[i + 1][j], n[i][j + 1]);
    for (let i = 0, j = 0; i < x.length || j < y.length; )
      if (i < x.length && j < y.length && x[i] === y[j]) (out.push([' ', x[i]]), i++, j++);
      else if (i < x.length && (j >= y.length || n[i + 1][j] >= n[i][j + 1])) out.push(['-', x[i++]]);
      else out.push(['+', y[j++]]);
  }
  return [...same(a.slice(0, s)), ...out, ...same(e ? a.slice(-e) : [])];
}
