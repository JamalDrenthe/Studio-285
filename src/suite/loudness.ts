// ITU-R BS.1770-5 Annex 1, tables 1 and 2. Transform the 48 kHz
// delay polynomial at other rates before normalizing the denominator.
function section(rate: number, b0: number, b1: number, b2: number, a1: number, a2: number) {
  const k = (48000 - rate) / (48000 + rate);
  const norm = 1 + a1 * k + a2 * k * k;
  const B0 = (b0 + b1 * k + b2 * k * k) / norm,
    B1 = (2 * k * (b0 + b2) + b1 * (1 + k * k)) / norm,
    B2 = (b0 * k * k + b1 * k + b2) / norm;
  const A1 = (2 * k * (1 + a2) + a1 * (1 + k * k)) / norm,
    A2 = (k * k + a1 * k + a2) / norm;
  let u = 0,
    v = 0;
  return (x: number) => {
    const y = B0 * x + u;
    u = B1 * x - A1 * y + v;
    v = B2 * x - A2 * y;
    return y;
  };
}
function weighting(rate: number) {
  const shelf = section(
    rate,
    1.53512485958697,
    -2.69169618940638,
    1.19839281085285,
    -1.69065929318241,
    0.73248077421585,
  );
  const high = section(rate, 1, -2, 1, -1.99004745483398, 0.99007225036621);
  return (x: number) => high(shelf(x));
}
export function integrated(left: Float32Array, right: Float32Array, rate: number, length: number) {
  const filterL = weighting(rate),
    filterR = weighting(rate);
  const hop = Math.round(rate / 10),
    size = 4 * hop;
  const values = new Float64Array(size),
    blocks: number[] = [];
  const level = (p: number) => -0.691 + 10 * Math.log10(p);
  let sum = 0;
  for (let i = 0; i < length; i++) {
    const k = i % size,
      p = filterL(left[i]) ** 2 + filterR(right[i]) ** 2;
    sum += p - values[k];
    values[k] = p;
    if (i + 1 >= size && (i + 1) % hop === 0 && level(sum / size) > -70) blocks.push(sum / size);
  }
  if (!blocks.length) return null;
  const mean = (list: number[]) => list.reduce((x, y) => x + y, 0) / list.length;
  const floor = mean(blocks) / 10;
  return level(mean(blocks.filter((p) => p > floor)));
}
