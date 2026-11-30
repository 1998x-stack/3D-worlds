#!/usr/bin/env node
/** Validate every original procedural geometry against registry contracts. */
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const manifest = JSON.parse(readFileSync(new URL('../catalog/models.json', import.meta.url), 'utf8'));
// Isolate batches into fresh Node.js processes to bound retained Three.js heap.
// Each child validates a disjoint deterministic partition; any failure is fatal.
const SHARD_COUNT = 16;
const shardSetting = process.env.MODEL_VALIDATE_SHARD_INDEX;
const proceduralCount = manifest.assets.filter(asset => asset.kind === 'procedural').length;
if (proceduralCount < 485) {
  throw new Error('Expected at least 485 registered procedural models; found ' + proceduralCount);
}
if (shardSetting === undefined) {
  for (let shard = 0; shard < SHARD_COUNT; shard += 1) {
    const result = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], {
      env: { ...process.env, MODEL_VALIDATE_SHARD_INDEX: String(shard) },
      stdio: 'inherit',
      timeout: 180000,
    });
    if (result.error) throw result.error;
    if (result.status !== 0) {
      throw new Error('Geometry audit failed in shard ' + shard + ': ' + result.status);
    }
  }
  console.log('Verified all', proceduralCount, 'procedural models across', SHARD_COUNT, 'isolated shards');
} else {
  const shard = Number(shardSetting);
  if (!Number.isInteger(shard) || shard < 0 || shard >= SHARD_COUNT) {
    throw new Error('Invalid MODEL_VALIDATE_SHARD_INDEX: ' + shardSetting);
  }
  const subset = manifest.assets.filter((asset, index) => index % SHARD_COUNT === shard);
  let checked = 0;
  for (const asset of subset) {
  if (asset.kind !== 'procedural') continue;
  const filepath = resolve(root, asset.source_path);
  if (!filepath.startsWith(resolve(root, 'src/models') + '/')) {
    throw new Error('Unsafe model source path: ' + asset.id);
  }
  const module = await import(pathToFileURL(filepath).href);
  console.log('BEGIN MODEL', asset.id);
  const generator = module[asset.generator];
  if (typeof generator !== 'function') throw new Error('Missing generator: ' + asset.id);
  const object = generator();
  if (asset.slug === 'eyewear-display-stand') console.log('DIAG eyewear: generator returned');
  if (!(object instanceof THREE.Group)) throw new Error('Generator must return THREE.Group: ' + asset.id);
  let meshes = 0, vertices = 0, triangles = 0;
  const names = new Set();
  object.traverse(node => {
    if (!node.isMesh) return;
    meshes += 1;
    if (!node.geometry?.attributes?.position) throw new Error('Invalid mesh geometry: ' + node.name);
    if (names.has(node.name)) throw new Error('Duplicate mesh name: ' + asset.id + '/' + node.name);
    names.add(node.name);
    vertices += node.geometry.attributes.position.count;
    triangles += node.geometry.index
      ? node.geometry.index.count / 3 : node.geometry.attributes.position.count / 3;
  });
  if (meshes < 1) throw new Error('Empty asset: ' + asset.id);
  if (['v0.4','v0.5','v0.6','v0.7','v0.8','v0.9','v1.0','v1.1','v1.2'].includes(asset.collection)) {
    const minimum = ['v0.6','v0.7','v0.8','v0.9','v1.0','v1.1','v1.2'].includes(asset.collection) ? 9 : asset.collection === 'v0.5' ? 8 : 5;
    if (meshes < minimum) throw new Error('Insufficient authored parts ('+minimum+') for '+asset.id);
  }
  if (asset.slug === 'eyewear-display-stand') console.log('DIAG eyewear: before Box3');
  const boundingBox = new THREE.Box3().setFromObject(object);
  if (asset.slug === 'eyewear-display-stand') console.log('DIAG eyewear: after Box3');
  const dimensions = boundingBox.getSize(new THREE.Vector3()).toArray();
  if (dimensions.some(n => !Number.isFinite(n) || n <= 0)) {
    throw new Error('Non-finite or degenerate bounds: ' + asset.id);
  }
  if (boundingBox.min.y < -0.03) throw new Error('Model passes below floor y=0: ' + asset.id);
  const expected = asset.dimensions_m;
  for (let i = 0; i < 3; i += 1) {
    if (Math.abs(dimensions[i] - expected[i]) > Math.max(0.11, expected[i] * 0.25)) {
      throw new Error('Bounding-box mismatch: ' + asset.id + ' axis=' + i +
        ' actual=' + dimensions[i].toFixed(2) + ' expected=' + expected[i]);
    }
  }
  if (triangles > 100000) throw new Error('Primitive asset exceeds 100k triangles: ' + asset.id);
  if (asset.slug === 'eyewear-display-stand') console.log('DIAG eyewear: before disposal');
  object.traverse(node => {
    node.geometry?.dispose();
    if (node.material) {
      (Array.isArray(node.material) ? node.material : [node.material]).forEach(m => m.dispose());
    }
  });
  checked += 1;
  console.log('OK', asset.id, { meshes, vertices, triangles: Math.round(triangles), dimensions });
}
  const expected = subset.filter(asset => asset.kind === 'procedural').length;
  if (checked !== expected) {
    throw new Error('Shard ' + shard + ' processed ' + checked + ' of ' + expected + ' procedural assets');
  }
  console.log('Verified shard', shard + 1, 'of', SHARD_COUNT, ':', checked, 'procedural models');
}
