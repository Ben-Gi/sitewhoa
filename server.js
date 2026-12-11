require('dotenv').config();
const fs = require('fs');
const path = require('path');
const express = require('express');

const app = express();
const PORT = process.env.PORT || 3000;
const SYNC_ENDPOINT = process.env.SYNC_ENDPOINT;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const syncCache = new Map();
const CACHE_TTL_MS = 60 * 1000;

function pickNum(obj, keys, fallback = null) {
  if (!obj || typeof obj !== 'object') return fallback;
  for (const k of keys) {
    if (obj[k] !== undefined && obj[k] !== null && obj[k] !== '' && obj[k] !== '—' && obj[k] !== '-') {
      const n = Number(String(obj[k]).replace(/%/g, '').replace(/,/g, '.').trim());
      if (!Number.isNaN(n)) return n;
    }
  }
  return fallback;
}

async function fetchUpstream(server, nickname) {
  const postRes = await fetch(SYNC_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json, text/plain, */*',
      'User-Agent': 'Mozilla/5.0'
    },
    body: JSON.stringify({ server, nickname, name: nickname }),
    signal: AbortSignal.timeout(10000)
  });

  console.log('[SYNC] POST status:', postRes.status);
  if (postRes.status !== 405) {
    return postRes;
  }

  const paramVariants = [
    { server, nickname, name: nickname },
    { s: server, n: nickname },
    { server, char: nickname },
    { server, player: nickname }
  ];

  for (const params of paramVariants) {
    const u = new URL(SYNC_ENDPOINT);
    for (const [k, v] of Object.entries(params)) {
      u.searchParams.set(k, v);
    }
    const getRes = await fetch(u.toString(), {
      method: 'GET',
      headers: {
        'Accept': 'application/json, text/plain, */*',
        'User-Agent': 'Mozilla/5.0'
      },
      signal: AbortSignal.timeout(10000)
    });
    console.log('[SYNC] GET status:', getRes.status, 'params:', Object.keys(params).join(','));
    if (getRes.status !== 405) {
      return getRes;
    }
  }

  return postRes;
}

app.post('/api/sync', async (req, res) => {
  console.log('[SYNC] Pedido recebido:', req.body);
  try {
    if (!SYNC_ENDPOINT) {
      return res.status(503).json({
        error: 'SYNC_ENDPOINT is not configured in Render Environment Variables.'
      });
    }

    const server = String(req.body.server || 'E89').trim().toUpperCase();
    const nickname = String(req.body.nickname || '').trim();
    if (!nickname) {
      return res.status(400).json({ error: 'Nickname is required.' });
    }

    const cacheKey = `${server}:${nickname.toLowerCase()}`;
    const cached = syncCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
      return res.json({ ...cached.data, fromCache: true });
    }

    const upstream = await fetchUpstream(server, nickname);

    if (!upstream.ok) {
      const errText = await upstream.text().catch(() => '');
      console.error('[SYNC] Upstream falhou:', upstream.status, errText.slice(0, 160));
      return res.status(upstream.status).json({
        error: `Realm gateway returned status ${upstream.status}.`
      });
    }

    const raw = await upstream.json();
    const root = raw.character || raw.data || raw;
    const st   = root.stats || root.baseStats || root.attributes || root;
    const adv  = root.advancedStats || root.bonuses || st;
    const mas  = root.magicStats || root.masteryStats || root.mastery || st;

    const normalized = {
      server,
      nickname: root.nickname || root.name || nickname,
      level: pickNum(root, ['level', 'lv'], 79),
      cls: String(root.class || root.className || root.profession || 'assassin').toLowerCase(),
      activeCombo: root.activeCombination ?? root.stoneCombo ?? null,

      atkRatingScreen: pickNum(st, ['attackRating', 'atkRating', 'attack_rating'], null),
      defRatingScreen: pickNum(st, ['defenseRating', 'defRating', 'defense_rating'], null),

      atk:     pickNum(st, ['attack', 'atk'], 0),
      crit:    pickNum(st, ['crit', 'critRating', 'coupCrit'], 0),
      hit:     pickNum(st, ['hit', 'hitRating', 'precision', 'accuracy'], 0),
      pen:     pickNum(st, ['penetration', 'pen'], 0),
      hp:      pickNum(st, ['hp', 'health', 'pv'], 0),
      critRes: pickNum(st, ['critRes', 'crit_res', 'critResistance'], 0),
      eva:     pickNum(st, ['evasion', 'eva', 'dodge'], 0),
      def:     pickNum(st, ['defense', 'def'], 0),

      dmgBonus:  pickNum(adv, ['damageBonus', 'dmgBonus', 'damage_bonus'], 0),
      dmgRed:    pickNum(adv, ['dmgRed', 'damageReduction', 'dmg_red'], 0),
      atkBonus:  pickNum(adv, ['attackBonus', 'atkBonus'], null),
      critBonus: pickNum(adv, ['critBonus'], null),
      hitBonus:  pickNum(adv, ['hitBonus'], null),
      penBonus:  pickNum(adv, ['penetrationBonus', 'penBonus'], null),

      rs:  pickNum(mas, ['rapidStrike', 'rapid_strike', 'swiftstrike', 'rs'], null),
      fa:  pickNum(mas, ['fierceAssault', 'fierce_assault', 'assault', 'fa'], null),
      wc:  pickNum(mas, ['woundControl', 'wound_control', 'damageControl', 'wc'], null),
      ten: pickNum(mas, ['tenacity', 'resilience'], null),
      bas: pickNum(mas, ['bastion', 'barrier'], null),
      tam: pickNum(mas, ['taming', 'domestication', 'petControl'], null)
    };

    if (!normalized.atk && !normalized.hp) {
      return res.status(404).json({
        error: `Character "${nickname}" not found on ${server}. Check exact capitalization.`
      });
    }

    syncCache.set(cacheKey, { ts: Date.now(), data: normalized });
    return res.json({ ...normalized, fromCache: false });
  } catch (err) {
    console.error('[SYNC] Erro:', err.message);
    return res.status(502).json({
      error: 'Realm sync timed out or is temporarily unavailable.'
    });
  }
});

app.get('*', (req, res) => {
  const publicHtml = path.join(__dirname, 'public', 'index.html');
  const rootHtml = path.join(__dirname, 'index.html');
  if (fs.existsSync(publicHtml)) {
    return res.sendFile(publicHtml);
  }
  if (fs.existsSync(rootHtml)) {
    return res.sendFile(rootHtml);
  }
  return res.status(404).send('index.html not found');
});

app.listen(PORT, () => {
  console.log(`E89 Combat Engine running at http://localhost:${PORT}`);
});
