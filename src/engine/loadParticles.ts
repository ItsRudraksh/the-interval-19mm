export interface ParticleCloudData {
  count: number;
  stride: number;
  gapX: number;
  positions: Float32Array;   // vec3 (x, y, z) — true 3D volumetric relief + 3 depth layers
  colors: Float32Array;      // vec3 (r, g, b)
  metaA: Float32Array;       // vec4 (size, alpha, glyphIdx, handId: 0=Adam, 1=God, 2=Plaster, 3=ForegroundDust)
  metaB: Float32Array;       // vec4 (sobel, seed, brainMorphX, brainMorphY)
}

export async function loadParticleCloud(url = '/data/hands-particles.bin'): Promise<ParticleCloudData> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch particle dataset (${res.status} ${res.statusText})`);
  }
  const buf = await res.arrayBuffer();
  const headerView = new DataView(buf, 0, 16);

  const magic =
    String.fromCharCode(headerView.getUint8(0)) +
    String.fromCharCode(headerView.getUint8(1)) +
    String.fromCharCode(headerView.getUint8(2)) +
    String.fromCharCode(headerView.getUint8(3));

  if (magic !== 'ADAM') {
    throw new Error(`Invalid particle binary header: "${magic}"`);
  }

  const count = headerView.getUint32(4, true);
  const stride = headerView.getUint32(8, true);
  const gapX = headerView.getFloat32(12, true);
  const raw = new Float32Array(buf, 16);

  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const metaA = new Float32Array(count * 4);
  const metaB = new Float32Array(count * 4);

  for (let i = 0; i < count; i++) {
    const o = i * stride;
    positions[i * 3 + 0] = raw[o + 0];
    positions[i * 3 + 1] = raw[o + 1];
    positions[i * 3 + 2] = raw[o + 2];

    colors[i * 3 + 0] = raw[o + 4];
    colors[i * 3 + 1] = raw[o + 5];
    colors[i * 3 + 2] = raw[o + 6];

    metaA[i * 4 + 0] = raw[o + 3];  // size
    metaA[i * 4 + 1] = raw[o + 7];  // alpha
    metaA[i * 4 + 2] = raw[o + 8];  // glyphIdx (ordered philosophical words)
    metaA[i * 4 + 3] = raw[o + 9];  // handId (0=Adam, 1=God, 2=Plaster, 3=ForegroundDust)

    metaB[i * 4 + 0] = raw[o + 10]; // sobel
    metaB[i * 4 + 1] = raw[o + 11]; // seed
    metaB[i * 4 + 2] = stride >= 14 ? raw[o + 12] : raw[o + 0]; // pre-matched anatomical brainX
    metaB[i * 4 + 3] = stride >= 14 ? raw[o + 13] : raw[o + 1]; // pre-matched anatomical brainY
  }

  return { count, stride, gapX, positions, colors, metaA, metaB };
}
