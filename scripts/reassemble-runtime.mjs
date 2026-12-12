#!/usr/bin/env node
// reassemble-runtime.mjs — reconstitutes large runtime files from uploaded
// chunks. Needed because the Vercel deploy path used here cannot pass files
// >~96KB as a single call argument; the real files are never committed as
// chunks are only a transport detail. No-op when the target already exists
// (local dev), so `npm run build` works unchanged locally.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST = [{"target": "apps/web/public/runtime/ui.js", "sha1": "8c903fa36af2d296f8da8837299b251437e7529f", "size": 102189, "parts": [{"file": "chunks/runtime/ui.js.00", "sha1": "4654dbfe83ea4bb7e978f27e029ed33e6a1d2117", "size": 92160}, {"file": "chunks/runtime/ui.js.01", "sha1": "78cc3a740678e937ac3fbcf37bd8e4e241a14700", "size": 10029}]}, {"target": "apps/web/public/runtime/generated/agent-runner.bundle.js", "sha1": "ebc437320dfd03866809f7fb573842e54ff8afea", "size": 1573971, "parts": [{"file": "chunks/runtime/agent-runner.bundle.js.00", "sha1": "0daa098894fbb7dc3691f27d9cc75cdbf38a8b32", "size": 92160}, {"file": "chunks/runtime/agent-runner.bundle.js.01", "sha1": "1db957cb36396bf4c5789efa32d762e7d82195f6", "size": 92160}, {"file": "chunks/runtime/agent-runner.bundle.js.02", "sha1": "ea781c8d78408e10cbe92cd55c8cfb0b9cbba5e2", "size": 92160}, {"file": "chunks/runtime/agent-runner.bundle.js.03", "sha1": "25ef677665150d4ecc06476e63a25f0cf94dc072", "size": 92160}, {"file": "chunks/runtime/agent-runner.bundle.js.04", "sha1": "c7005ad379dffed01b074ddfb7bc44363e4e7291", "size": 92160}, {"file": "chunks/runtime/agent-runner.bundle.js.05", "sha1": "ece314f7a9e52b480dc7dc8bcd944cdaac4a3747", "size": 92160}, {"file": "chunks/runtime/agent-runner.bundle.js.06", "sha1": "5939f194440757d171a0482bc0e6cde676bce2a8", "size": 92160}, {"file": "chunks/runtime/agent-runner.bundle.js.07", "sha1": "b3ca6d050327fa21f226a581d9603464e0e32759", "size": 92160}, {"file": "chunks/runtime/agent-runner.bundle.js.08", "sha1": "c8d0f1502f8b459d96cdc6709d026cb77cd13b99", "size": 92160}, {"file": "chunks/runtime/agent-runner.bundle.js.09", "sha1": "b90870166b75eb325980515857edec1a3d2b6046", "size": 92160}, {"file": "chunks/runtime/agent-runner.bundle.js.10", "sha1": "b9efd57552a317f3e9da7d3287a824c973a14883", "size": 92160}, {"file": "chunks/runtime/agent-runner.bundle.js.11", "sha1": "cf845769f33a76e2628fdfdb80d18d89d18b3ac8", "size": 92160}, {"file": "chunks/runtime/agent-runner.bundle.js.12", "sha1": "05927520a5b8f75cdc44594f4c8f25772e2f1e5f", "size": 92160}, {"file": "chunks/runtime/agent-runner.bundle.js.13", "sha1": "588dd550863ef28d6460f321edd1289b8b15e1e3", "size": 92160}, {"file": "chunks/runtime/agent-runner.bundle.js.14", "sha1": "1768b3ec7f98aefe557c6f12b0c57fe031205af2", "size": 92160}, {"file": "chunks/runtime/agent-runner.bundle.js.15", "sha1": "ab867ad26c0c7b3d589ed7f9a1edd8ce7616ec79", "size": 92160}, {"file": "chunks/runtime/agent-runner.bundle.js.16", "sha1": "5fcbe6afb3cf86c4f49a490abe7b4706bd40f2e7", "size": 92160}, {"file": "chunks/runtime/agent-runner.bundle.js.17", "sha1": "f7aff53fc739409b13d12382979e0405f71dfe83", "size": 7251}]}];

let rebuilt = 0;
for (const entry of MANIFEST) {
  const target = path.join(ROOT, entry.target);
  if (fs.existsSync(target)) continue; // local dev: real file present
  const bufs = entry.parts.map((p) => {
    const f = path.join(ROOT, p.file);
    if (!fs.existsSync(f)) throw new Error('missing chunk: ' + p.file);
    const b = fs.readFileSync(f);
    if (b.length !== p.size || createHash('sha1').update(b).digest('hex') !== p.sha1) {
      throw new Error('chunk corrupt: ' + p.file);
    }
    return b;
  });
  const out = Buffer.concat(bufs);
  if (out.length !== entry.size || createHash('sha1').update(out).digest('hex') !== entry.sha1) {
    throw new Error('reassembled file failed verification: ' + entry.target);
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, out);
  rebuilt++;
  console.log('reassembled ' + entry.target + ' (' + out.length + ' bytes)');
}
if (!rebuilt) console.log('reassemble-runtime: all targets present, nothing to do');
