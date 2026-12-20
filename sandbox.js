import { pipeline, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.4.1';

env.allowLocalModels = false;
env.useBrowserCache = false;

let embedder = null;
let loadingPromise = null;

async function loadModel(onProgress) {
  if (embedder) return embedder;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    try {
      onProgress({ status: 'loading', message: 'Downloading AI model (~22MB, one-time)...' });
      embedder = await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', {
        quantized: true,
        progress_callback: (p) => {
          if (p.status === 'progress') {
            const pct = Math.round((p.loaded / p.total) * 100);
            onProgress({ status: 'progress', percent: pct, message: `Downloading: ${pct}%` });
          }
        }
      });
      onProgress({ status: 'ready', message: 'AI model loaded!' });
      return embedder;
    } catch (e) {
      loadingPromise = null;
      throw e;
    }
  })();
  return loadingPromise;
}

function cosineSimilarity(a, b) {
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function clusterTabs(tabs, embeddings, threshold = 0.45) {
  const n = tabs.length;
  const assigned = new Array(n).fill(-1);
  const clusters = [];

  for (let i = 0; i < n; i++) {
    if (assigned[i] !== -1) continue;

    const cluster = [i];
    assigned[i] = clusters.length;

    for (let j = i + 1; j < n; j++) {
      if (assigned[j] !== -1) continue;
      const sim = cosineSimilarity(embeddings[i], embeddings[j]);
      if (sim >= threshold) {
        cluster.push(j);
        assigned[j] = clusters.length;
      }
    }
    clusters.push(cluster);
  }
  return clusters;
}

function generateClusterName(tabs, indices) {
  const words = {};
  const stopWords = new Set(['the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for',
    'of', 'with', 'by', 'from', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
    'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could', 'should',
    'may', 'might', 'can', 'shall', 'it', 'its', 'this', 'that', 'these', 'those',
    'i', 'you', 'he', 'she', 'we', 'they', 'me', 'him', 'her', 'us', 'them',
    'my', 'your', 'his', 'our', 'their', 'what', 'which', 'who', 'whom',
    'how', 'when', 'where', 'why', 'not', 'no', 'nor', 'so', 'if', 'then',
    'than', 'too', 'very', 'just', 'about', 'up', 'out', 'all', 'new', 'one',
    'also', 'get', 'go', 'see', 'now', 'way', 'use', 'her', 'make',
    'like', 'long', 'look', 'many', 'some', 'more', 'other', 'into',
    'home', 'page', 'tab', 'untitled', 'loading', 'https', 'http', 'www', 'com']);

  for (const idx of indices) {
    const title = (tabs[idx].title || '').toLowerCase();
    const titleWords = title.split(/[\s\-_|·•—:,./\\()[\]{}]+/).filter(w => w.length > 2 && !stopWords.has(w));
    for (const w of titleWords) {
      words[w] = (words[w] || 0) + 1;
    }
  }

  const sorted = Object.entries(words)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([w]) => w.charAt(0).toUpperCase() + w.slice(1));

  if (sorted.length === 0) return 'Misc';
  return sorted.join(' & ');
}

window.addEventListener('message', async (event) => {
  const { id, action, data } = event.data;
  if (!action) return;

  try {
    if (action === 'load') {
      await loadModel((progress) => {
        window.parent.postMessage({ id, type: 'progress', ...progress }, '*');
      });
      window.parent.postMessage({ id, type: 'result', result: { ok: true } }, '*');
    }

    else if (action === 'categorize') {
      const model = await loadModel((progress) => {
        window.parent.postMessage({ id, type: 'progress', ...progress }, '*');
      });

      const tabs = data.tabs;
      const texts = tabs.map(t => `${t.title || ''} ${t.host || ''}`);

      window.parent.postMessage({ id, type: 'progress', status: 'analyzing', message: 'Analyzing tabs...' }, '*');

      const embeddings = [];
      for (let i = 0; i < texts.length; i++) {
        const output = await model(texts[i], { pooling: 'mean', normalize: true });
        embeddings.push(Array.from(output.data));
        if (i % 5 === 0) {
          window.parent.postMessage({ id, type: 'progress', status: 'analyzing',
            message: `Analyzing tab ${i + 1}/${texts.length}...` }, '*');
        }
      }

      const clusters = clusterTabs(tabs, embeddings, data.threshold || 0.45);
      const result = clusters.map(indices => ({
        name: generateClusterName(tabs, indices),
        tabs: indices.map(i => tabs[i]),
        count: indices.length
      }));

      window.parent.postMessage({ id, type: 'result', result }, '*');
    }

    else if (action === 'search') {
      const model = await loadModel((progress) => {
        window.parent.postMessage({ id, type: 'progress', ...progress }, '*');
      });

      const query = data.query;
      const tabs = data.tabs;
      const texts = tabs.map(t => `${t.title || ''} ${t.host || ''}`);

      const queryEmb = await model(query, { pooling: 'mean', normalize: true });
      const queryVec = Array.from(queryEmb.data);

      const results = [];
      for (let i = 0; i < texts.length; i++) {
        const tabEmb = await model(texts[i], { pooling: 'mean', normalize: true });
        const sim = cosineSimilarity(queryVec, Array.from(tabEmb.data));
        if (sim > 0.3) {
          results.push({ ...tabs[i], score: sim });
        }
      }

      results.sort((a, b) => b.score - a.score);
      window.parent.postMessage({ id, type: 'result', result: results.slice(0, 10) }, '*');
    }

  } catch (e) {
    window.parent.postMessage({ id, type: 'error', error: e.message }, '*');
  }
});

window.parent.postMessage({ type: 'sandbox-ready' }, '*');
