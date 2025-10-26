import fs from 'fs/promises';
import path from 'path';

export async function GET() {
  try {
    const root = process.cwd();
    const modelsDir = path.join(root, 'public', 'models');
    const entries = await fs.readdir(modelsDir, { withFileTypes: true });
    const models = [];
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      const folder = path.join(modelsDir, e.name);
      // prefer scene.gltf or scene.glb
      const candidates = ['scene.gltf', 'scene.glb'];
      let found = null;
      for (const c of candidates) {
        try {
          const stat = await fs.stat(path.join(folder, c));
          if (stat.isFile()) { found = c; break; }
        } catch (err) {}
      }
      // fallback: first .gltf or .glb in folder
      if (!found) {
        const files = await fs.readdir(folder);
        for (const f of files) {
          if (f.toLowerCase().endsWith('.gltf') || f.toLowerCase().endsWith('.glb')) { found = f; break; }
        }
      }
      if (!found) continue;
      const id = e.name;
      const src = `/models/${encodeURIComponent(e.name)}/${encodeURIComponent(found)}`;
      const label = id.replace(/[-_]/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
      models.push({ id, src, label });
    }
    return new Response(JSON.stringify(models), { status: 200, headers: { 'content-type': 'application/json' } });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), { status: 500 });
  }
}
