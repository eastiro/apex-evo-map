(() => {
  'use strict';

  const WORLD_SIZE = 16384;

  const state = {
    user: null,
    maps: [],
    mapId: null,
    buildId: null,
    slice: null,
    mapImg: null,
    heatCanvas: null,
    derivedAlgs: [],
    sortRadius: 250,
    sortDesc: true,
    showAlgs: true,
    showHeat: true,
    clusterZones: false,
    minSeen: 1,
    showPois: true,
    selectedPoiName: null,
    hoveredHarvester: null,
    view: { scale: 0.05, ox: 0, oy: 0 },
    drag: { active: false, moved: false, startX: 0, startY: 0, ox0: 0, oy0: 0 },
  };

  const els = {
    mapTabs: document.getElementById('mapTabs'),
    userName: document.getElementById('userName'),
    logoutBtn: document.getElementById('logoutBtn'),
    canvas: document.getElementById('mapCanvas'),
    toggleAlgs: document.getElementById('toggleAlgs'),
    toggleHeat: document.getElementById('toggleHeat'),
    toggleCluster: document.getElementById('toggleCluster'),
    filterMinSeen: document.getElementById('filterMinSeen'),
    togglePois: document.getElementById('togglePois'),
    legendAlgs: document.getElementById('legendAlgs'),
    legendHot: document.getElementById('legendHot'),
    zoomInBtn: document.getElementById('zoomInBtn'),
    zoomOutBtn: document.getElementById('zoomOutBtn'),
    resetViewBtn: document.getElementById('resetViewBtn'),
    emptyNotice: document.getElementById('emptyNotice'),
    statMapName: document.getElementById('statMapName'),
    statCountLabel: document.getElementById('statCountLabel'),
    statTotalCount: document.getElementById('statTotalCount'),
    buildBadge: document.getElementById('buildBadge'),
    algsBadge: document.getElementById('algsBadge'),
    coverageNote: document.getElementById('coverageNote'),
    poiSearch: document.getElementById('poiSearch'),
    poiList: document.getElementById('poiList'),
  };

  const ctx = els.canvas.getContext('2d');

  async function apiGet(url) {
    if (window.teamAtlas) return window.teamAtlas.data(url);
    const res = await fetch(url, { credentials: 'same-origin' });
    if (res.status === 401) {
      window.location.replace('/');
      throw new Error('Unauthorized');
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return res.json();
  }

  function worldToScreen(wx, wy) {
    return {
      x: state.view.ox + wx * state.view.scale,
      y: state.view.oy + wy * state.view.scale,
    };
  }

  function screenToWorld(sx, sy) {
    return {
      x: (sx - state.view.ox) / state.view.scale,
      y: (sy - state.view.oy) / state.view.scale,
    };
  }

  function resizeCanvas() {
    const rect = els.canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    els.canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    els.canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    render();
  }

  function fitView() {
    const rect = els.canvas.parentElement.getBoundingClientRect();
    const pad = rect.width < 540 ? 3 : 12;
    const avail = Math.max(120, Math.min(rect.width, rect.height) - pad * 2);
    const scale = avail / WORLD_SIZE;
    state.view.scale = scale;
    state.view.ox = (rect.width - WORLD_SIZE * scale) / 2;
    state.view.oy = (rect.height - WORLD_SIZE * scale) / 2;
    render();
  }

  function zoomAt(sx, sy, factor) {
    const before = screenToWorld(sx, sy);
    const nextScale = Math.max(0.012, Math.min(0.45, state.view.scale * factor));
    state.view.scale = nextScale;
    state.view.ox = sx - before.x * nextScale;
    state.view.oy = sy - before.y * nextScale;
    render();
  }

  function loadMapImage(mapId, buildId) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = window.teamAtlas ? window.teamAtlas.image(mapId) : `/api/map-image/${encodeURIComponent(mapId)}/${encodeURIComponent(buildId)}`;
    });
  }

  function drawCircleOutline(wx, wy, rScreen, fill, stroke, lineWidth) {
    const p = worldToScreen(wx, wy);
    ctx.beginPath();
    ctx.arc(p.x, p.y, rScreen, 0, Math.PI * 2);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    }
  }

  function computeDerivedAlgs() {
    const raw = (state.slice && state.slice.algs_observed && state.slice.algs_observed.harvesters) || [];
    if (!raw.length) {
      state.derivedAlgs = [];
      state.heatCanvas = null;
      return;
    }
    let items = raw;
    if (state.clusterZones) {
      const clusters = [];
      const mergeR = 50 * state.slice.map.grid_per_meter;
      for (const h of raw) {
        let best = null;
        let bestD = mergeR;
        for (const cl of clusters) {
          const d = Math.hypot(h.x - cl.cx, h.y - cl.cy);
          if (d <= bestD) {
            bestD = d;
            best = cl;
          }
        }
        if (best) {
          best.pts.push(h);
          const n = best.pts.length;
          best.cx = best.pts.reduce((s, p) => s + p.x, 0) / n;
          best.cy = best.pts.reduce((s, p) => s + p.y, 0) / n;
        } else {
          clusters.push({ cx: h.x, cy: h.y, pts: [h] });
        }
      }
      items = clusters.map((cl, idx) => {
        const rep = cl.pts.reduce((a, b) => ((b.seen_matches || 1) > (a.seen_matches || 1) ? b : a), cl.pts[0]);
        const sumSeen = cl.pts.reduce((s, p) => s + (p.seen_matches || 1), 0);
        return {
          ...rep,
          id: `z_${idx + 1}`,
          x: Math.round(cl.cx * 10) / 10,
          y: Math.round(cl.cy * 10) / 10,
          seen_matches: sumSeen,
          sub_count: cl.pts.length,
        };
      });
    }
    state.derivedAlgs = items.filter((h) => (h.seen_matches || 1) >= state.minSeen);
    state.heatCanvas = buildHeatmapCanvas(state.derivedAlgs);
  }

  function visibleMarkerLists() {
    if (!state.slice || !state.showAlgs || !state.derivedAlgs.length) return [];
    return state.derivedAlgs.map((h) => ({ ...h, _kind: 'algs' }));
  }

  function buildHeatmapCanvas(harvesters) {
    if (!harvesters || !harvesters.length) return null;
    const dim = 256;
    const acc = document.createElement('canvas');
    acc.width = dim;
    acc.height = dim;
    const actx = acc.getContext('2d');
    const r = 9;
    const maxSeen = Math.max(1, ...harvesters.map((h) => h.seen_matches || 1));

    for (const h of harvesters) {
      const cx = (h.x / WORLD_SIZE) * dim;
      const cy = (h.y / WORLD_SIZE) * dim;
      const w = Math.min(0.65, 0.08 + ((h.seen_matches || 1) / maxSeen) * 0.45);
      const grad = actx.createRadialGradient(cx, cy, 0, cx, cy, r);
      grad.addColorStop(0, `rgba(255, 255, 255, ${w.toFixed(3)})`);
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      actx.fillStyle = grad;
      actx.beginPath();
      actx.arc(cx, cy, r, 0, Math.PI * 2);
      actx.fill();
    }

    const img = actx.getImageData(0, 0, dim, dim);
    const data = img.data;
    let maxA = 0;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] > maxA) maxA = data[i];
    }
    const denom = Math.max(48, maxA - 10);
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a < 10) {
        data[i + 3] = 0;
        continue;
      }
      const t = Math.min(1, (a - 10) / denom);
      let cr, cg, cb;
      if (t < 0.5) {
        const u = t * 2;
        cr = Math.round(246 + (255 - 246) * u);
        cg = Math.round(196 + (135 - 196) * u);
        cb = Math.round(83 + (48 - 83) * u);
      } else {
        const u = (t - 0.5) * 2;
        cr = Math.round(255 + (224 - 255) * u);
        cg = Math.round(135 + (58 - 135) * u);
        cb = Math.round(48 + (62 - 48) * u);
      }
      data[i] = cr;
      data[i + 1] = cg;
      data[i + 2] = cb;
      data[i + 3] = Math.round(Math.min(140, 18 + t * 122));
    }
    actx.putImageData(img, 0, 0);
    return acc;
  }

  function render() {
    const rect = els.canvas.parentElement.getBoundingClientRect();
    const w = rect.width;
    const h = rect.height;
    ctx.clearRect(0, 0, w, h);


    if (!state.slice) return;

    const { ox, oy, scale } = state.view;
    const side = WORLD_SIZE * scale;

    if (state.mapImg) {
      ctx.drawImage(state.mapImg, ox, oy, side, side);
    }

    if (state.showHeat && state.heatCanvas) {
      ctx.save();
      ctx.drawImage(state.heatCanvas, ox, oy, side, side);
      ctx.restore();
    }

    const selected = state.slice.pois.find(p => p.name_zh === state.selectedPoiName);
    if (selected) {
      const center = worldToScreen(selected.x, selected.y);
      ctx.save();
      for (const [radius, color] of [[350, '#f6c453'], [250, '#47d7ac']]) {
        ctx.beginPath();
        ctx.strokeStyle = color;
        ctx.setLineDash(radius === 350 ? [6, 4] : []);
        ctx.lineWidth = 1.8;
        ctx.arc(center.x, center.y, radius * state.slice.map.grid_per_meter * scale, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (state.showPois && state.slice.pois) {
      ctx.save();
      for (const poi of state.slice.pois) {
        const isSel = state.selectedPoiName === poi.name_zh;
        if (poi.polygon && poi.polygon.length >= 3) {
          ctx.beginPath();
          poi.polygon.forEach((pt, idx) => {
            const p = worldToScreen(pt[0], pt[1]);
            if (idx === 0) ctx.moveTo(p.x, p.y);
            else ctx.lineTo(p.x, p.y);
          });
          ctx.closePath();
          if (isSel) {
            ctx.fillStyle = 'rgba(246, 196, 83, 0.08)';
            ctx.fill();
            ctx.strokeStyle = '#f6c453';
            ctx.lineWidth = 2;
          } else {
            ctx.strokeStyle = 'rgba(238, 242, 247, 0.28)';
            ctx.lineWidth = 1;
          }
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    const dotR = Math.max(1.8, Math.min(5.5, scale * 71));
    for (const item of visibleMarkerLists()) {
      const isHover = state.hoveredHarvester && state.hoveredHarvester.id === item.id;
      const sm = item.seen_matches || 1;
      const fill = sm >= 3 ? '#ff5149' : '#ffcd55';
      const r = sm >= 3 ? dotR + 1.2 : dotR;
      drawCircleOutline(
        item.x,
        item.y,
        isHover ? r + 2 : r,
        fill,
        '#0d1016',
        1.6
      );
    }

    if (state.showPois) {
      ctx.save();
      for (const poi of state.slice.pois) {
        const isSel = state.selectedPoiName === poi.name_zh;
        const cp = worldToScreen(poi.x, poi.y);
        if (cp.x > -80 && cp.x < w + 80 && cp.y > -30 && cp.y < h + 30) {
          ctx.font = '600 12px "Microsoft YaHei", "PingFang SC", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.lineWidth = 3;
          ctx.strokeStyle = 'rgba(13, 16, 22, 0.92)';
          ctx.strokeText(poi.name_zh, cp.x, cp.y);
          ctx.fillStyle = isSel ? '#f6c453' : 'rgba(238, 242, 247, 0.9)';
          ctx.fillText(poi.name_zh, cp.x, cp.y);
        }
      }
      ctx.restore();
    }

    if (state.hoveredHarvester) {
      const hv = state.hoveredHarvester;
      const p = worldToScreen(hv.x, hv.y);
      const poiText = hv.poi_zh ? `${hv.poi_zh}${hv.in_poi ? '（区内）' : `（距中心约 ${hv.dist_m ?? '-'} 米）`}` : '野区路段';
      const subText = hv._kind === 'algs' && hv.sub_count > 1 ? ` · 含${hv.sub_count}微点` : '';
      const obsText = hv._kind === 'algs' && hv.seen_matches
        ? (hv.sub_count > 1 ? `${subText} · 累计 ${hv.seen_matches} 次` : ` · ALGS ${hv.seen_matches}/${hv.total_matches} 场次`)
        : '';
      const label = `${poiText}${obsText}`;
      ctx.save();
      ctx.font = '600 12px "Microsoft YaHei", "PingFang SC", sans-serif';
      const tw = ctx.measureText(label).width;
      const bx = Math.min(w - tw - 24, Math.max(10, p.x + 12));
      const by = Math.max(12, p.y - 28);
      ctx.fillStyle = '#141922';
      ctx.strokeStyle = '#263042';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(bx, by, tw + 14, 24, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#eef2f7';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, bx + 7, by + 12);
      ctx.restore();
    }

    if (state.user) {
      ctx.save();
      ctx.font = '12px "Microsoft YaHei", sans-serif';
      ctx.fillStyle = 'rgba(238, 242, 247, 0.52)';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'bottom';
      const wmY = h - 12;
      ctx.fillText(`${state.user.team} · ${state.user.username}`, w - 12, wmY);
      ctx.restore();
    }
  }

  function renderTabs() {
    els.mapTabs.innerHTML = '';
    for (const m of state.maps) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'map-tab' + (m.id === state.mapId ? ' is-active' : '');
      const cnt = m.latest_build ? m.latest_build.harvester_count : 0;
      btn.textContent = m.name_zh;
      btn.title = m.name_zh + ' · ' + cnt + ' 个候选点';
      btn.setAttribute('aria-pressed', String(m.id === state.mapId));
      btn.addEventListener('click', () => selectMap(m.id));
      els.mapTabs.appendChild(btn);
    }
  }

  function focusPoi(poi) {
    if (!state.slice) return;
    const rect = els.canvas.parentElement.getBoundingClientRect();
    const targetScale = Math.min(0.14, Math.min(rect.width,rect.height) / (850 * state.slice.map.grid_per_meter));
    state.view.scale = targetScale;
    state.view.ox = rect.width / 2 - poi.x * targetScale;
    state.view.oy = rect.height / 2 - poi.y * targetScale;
    state.selectedPoiName = poi.name_zh;
    renderPoiList();
    render();
    if (window.innerWidth <= 900) els.canvas.scrollIntoView({block:'start',behavior:'smooth'});
    else els.poiList.querySelector('.is-selected')?.scrollIntoView({block:'nearest'});
  }

  function renderPoiList() {
    const stats = (state.slice && state.slice.poi_stats) || [];
    const q = els.poiSearch.value.trim().toLowerCase();
    els.poiList.innerHTML = '';

    const filtered = stats.filter(
      (s) =>
        !q ||
        s.name_zh.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q)
    );

    const rate = s => s.frequency ? s.frequency['hits' + state.sortRadius] / s.frequency.samples : -1;
    filtered.sort((a,b) => (rate(a)-rate(b)) * (state.sortDesc ? -1 : 1));
    if (!filtered.length) {
      const msg = document.createElement('p');
      msg.className = 'no-results';
      msg.textContent = '没找到匹配的落点，试试中文或英文名。';
      els.poiList.append(msg);
    }
    for (const s of filtered) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isSelected = state.selectedPoiName === s.name_zh;
      btn.className = 'poi-row' + (isSelected ? ' is-selected' : '');

      const left = document.createElement('span');
      left.textContent = s.name_zh;

      const right = document.createElement('span');
      right.className = 'poi-meta';
      const strong = document.createElement('strong');
      strong.textContent = `${s.inside_count}`;
      if (s.inside_count > 0) {
        right.append('区内 ', strong, ' 个');
      } else {
        const distText = s.nearest_m !== null && s.nearest_m !== undefined ? ` · 最近 ${s.nearest_m} 米` : '';
        right.append('区内 ', strong, ` 个${distText}`);
      }

      const freq = s.frequency;
      if (freq && freq.samples) {
        const format = count => (100 * count / freq.samples).toFixed(1) + '%';
        right.textContent = '';
        strong.textContent = format(freq.hits250);
        const outer = document.createElement('em');
        outer.textContent = format(freq.hits350);
        for (const value of [strong, outer]) value.style.setProperty('--rate', value.textContent);
        right.append(strong, outer);
        if (isSelected) {
          const line = document.createElement('span');
          line.className = 'poi-detail';
          line.textContent = '250 米内 ' + freq.hits250 + '/' + freq.samples +
            ' 局　350 米内 ' + freq.hits350 + '/' + freq.samples +
            ' 局\n最近观测 ' + (freq.closest_m ?? '—') + ' 米 · 区内候选点 ' + s.inside_count + ' 个';
          btn.append(left, right, line);
        } else btn.append(left, right);
      } else btn.append(left, right);
      btn.setAttribute('aria-pressed', String(isSelected));
      btn.addEventListener('click', () => focusPoi(s));
      els.poiList.appendChild(btn);
    }
  }

  function syncLegendAndToggles(hasAlgs) {
    els.toggleAlgs.hidden = !hasAlgs;
    els.toggleHeat.hidden = !hasAlgs;
    els.toggleCluster.hidden = !hasAlgs;
    els.filterMinSeen.hidden = !hasAlgs;
    els.toggleAlgs.classList.toggle('is-active', state.showAlgs);
    els.toggleHeat.classList.toggle('is-active', state.showHeat);
    els.toggleCluster.classList.toggle('is-active', state.clusterZones);
    els.filterMinSeen.classList.toggle('is-active', state.minSeen > 1);
    const unit = state.clusterZones ? '次' : '场';
    els.filterMinSeen.textContent = state.minSeen === 1 ? '频次：全部' : `频次：≥${state.minSeen}${unit}`;
    els.legendHot.lastChild.textContent = '观测 ≥3 ' + unit;
    els.legendAlgs.lastChild.textContent = state.minSeen === 2 ? '观测 2 ' + unit : '观测 1–2 ' + unit;
    els.togglePois.classList.toggle('is-active', state.showPois);

    if (state.slice) {
      const algs = state.slice.algs_observed || { unique_spots: 0 };
      if (hasAlgs) {
        els.statCountLabel.textContent = state.clusterZones ? '个合并区域' : '个候选点';
        els.statTotalCount.textContent =
          state.derivedAlgs.length === algs.unique_spots && !state.clusterZones
            ? String(algs.unique_spots)
            : `${state.derivedAlgs.length} / ${algs.unique_spots}`;
      } else {
        els.statCountLabel.textContent = '实测点位';
        els.statTotalCount.textContent = '0';
      }
    }

    const algsOn = hasAlgs && state.showAlgs;
    els.legendAlgs.hidden = !algsOn || state.minSeen >= 3;
    els.legendHot.hidden = !algsOn;
  }

  async function refreshSlice(preserveView = false) {
    const requestedMap = state.mapId;
    const requestedBuild = state.buildId;
    const url = `/api/slice?map=${encodeURIComponent(state.mapId)}&build=${encodeURIComponent(state.buildId)}`;
    const [slice, img] = window.teamAtlas ? [await apiGet(url), await loadMapImage(requestedMap, requestedBuild)] : await Promise.all([
      apiGet(url),
      loadMapImage(state.mapId, state.buildId),
    ]);
    if (requestedMap !== state.mapId) return;
    state.slice = slice;
    state.mapImg = img;
    document.querySelector('.map-info').style.setProperty('--map-image', img ? 'url("' + img.src + '")' : 'none');
    document.getElementById('mapEnglish').textContent = slice.map.name_en.toUpperCase();

    const algs = slice.algs_observed || { matches_scanned: 0, unique_spots: 0, trailing_zero_new: 0, avg_per_match: 0 };
    const hasAlgs = algs.unique_spots > 0;
    computeDerivedAlgs();
    syncLegendAndToggles(hasAlgs);

    els.statMapName.textContent = slice.map.name_zh;
    els.buildBadge.textContent = `底图版本：${slice.build.label}`;

    if (algs.matches_scanned > 0) {
      els.algsBadge.hidden = false;
      const avg = algs.avg_per_match ? ` · 场均识别 ${algs.avg_per_match} 台` : '';
      const total = document.createElement('b');
      total.textContent = algs.matches_scanned;
      els.algsBadge.replaceChildren(total, ' 场 ALGS');
      els.algsBadge.title = avg.replace(' · ', '');
    } else {
      els.algsBadge.hidden = true;
    }

    if (slice.map.coverage_note && hasAlgs) {
      els.coverageNote.hidden = false;
      els.coverageNote.textContent = slice.map.coverage_note;
    } else {
      els.coverageNote.hidden = true;
    }

    if (!hasAlgs) {
      els.emptyNotice.hidden = false;
      els.emptyNotice.textContent = '当前地图暂无已收录的进化收割机点位。';
    } else {
      els.emptyNotice.hidden = true;
    }

    renderPoiList();
    if (!preserveView) fitView();
    else render();
  }

  async function selectMap(mapId) {
    const meta = state.maps.find((m) => m.id === mapId);
    if (!meta || !meta.latest_build) return;
    els.poiSearch.value = '';
    els.poiList.scrollTop = 0;
    state.mapId = mapId;
    state.buildId = meta.latest_build.id;
    state.selectedPoiName = null;
    state.hoveredHarvester = null;
    renderTabs();
    await refreshSlice(false);
  }

  function bindEvents() {
    window.addEventListener('resize', () => {
      resizeCanvas();
      if (state.slice) fitView();
    });
    const fingers = new Map();
    const canvas = els.canvas;
    canvas.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse') return;
      canvas.setPointerCapture(e.pointerId);
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      e.preventDefault();
    });
    canvas.addEventListener('pointermove', e => {
      const last = fingers.get(e.pointerId);
      if (!last) return;
      const other = [...fingers.values()].find(v => v !== last);
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (other) {
        const box = canvas.getBoundingClientRect();
        const distance = (x,y) => Math.hypot(x-other[0], y-other[1]);
        zoomAt(other[0]-box.left, other[1]-box.top, distance(e.clientX,e.clientY)/Math.max(1,distance(...last)));
      } else {
        state.view.ox += e.clientX-last[0];
        state.view.oy += e.clientY-last[1];
        render();
      }
    });
    canvas.addEventListener('lostpointercapture', e => fingers.delete(e.pointerId));

    els.logoutBtn.addEventListener('click', async () => {
      if (window.teamAtlas) return window.teamAtlas.exit();
      await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' });
      window.location.replace('/');
    });

    els.toggleAlgs.addEventListener('click', () => {
      state.showAlgs = !state.showAlgs;
      syncLegendAndToggles(Boolean(state.slice && state.slice.algs_observed && state.slice.algs_observed.unique_spots > 0));
      render();
    });

    els.toggleHeat.addEventListener('click', () => {
      state.showHeat = !state.showHeat;
      syncLegendAndToggles(Boolean(state.slice && state.slice.algs_observed && state.slice.algs_observed.unique_spots > 0));
      render();
    });

    els.toggleCluster.addEventListener('click', () => {
      state.clusterZones = !state.clusterZones;
      computeDerivedAlgs();
      syncLegendAndToggles(Boolean(state.slice && state.slice.algs_observed && state.slice.algs_observed.unique_spots > 0));
      render();
    });

    els.filterMinSeen.addEventListener('click', () => {
      state.minSeen = state.minSeen === 1 ? 2 : (state.minSeen === 2 ? 3 : 1);
      computeDerivedAlgs();
      syncLegendAndToggles(Boolean(state.slice && state.slice.algs_observed && state.slice.algs_observed.unique_spots > 0));
      render();
    });

    els.togglePois.addEventListener('click', () => {
      state.showPois = !state.showPois;
      els.togglePois.classList.toggle('is-active', state.showPois);
      render();
    });

    els.zoomInBtn.addEventListener('click', () => {
      const rect = els.canvas.parentElement.getBoundingClientRect();
      zoomAt(rect.width / 2, rect.height / 2, 1.3);
    });
    els.zoomOutBtn.addEventListener('click', () => {
      const rect = els.canvas.parentElement.getBoundingClientRect();
      zoomAt(rect.width / 2, rect.height / 2, 1 / 1.3);
    });
    els.resetViewBtn.addEventListener('click', () => {
      state.selectedPoiName = null;
      renderPoiList();
      fitView();
    });

    const sorters = document.querySelectorAll('[data-sort]');
    for (const button of sorters) button.addEventListener('click', () => {
      const radius = Number(button.dataset.sort);
      state.sortDesc = state.sortRadius !== radius || !state.sortDesc;
      state.sortRadius = radius;
      for (const b of sorters) b.textContent = b.dataset.sort + ' 米' +
        (b === button ? (state.sortDesc ? ' ↓' : ' ↑') : '');
      renderPoiList();
      els.poiList.scrollTop = 0;
    });
    els.poiSearch.addEventListener('input', renderPoiList);

    els.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = els.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      zoomAt(sx, sy, e.deltaY < 0 ? 1.15 : 1 / 1.15);
    }, { passive: false });

    els.canvas.addEventListener('mousedown', (e) => {
      state.drag = {
        active: true,
        moved: false,
        startX: e.clientX,
        startY: e.clientY,
        ox0: state.view.ox,
        oy0: state.view.oy,
      };
    });

    window.addEventListener('mousemove', (e) => {
      if (state.drag.active) {
        const dx = e.clientX - state.drag.startX;
        const dy = e.clientY - state.drag.startY;
        if (Math.hypot(dx, dy) > 4) state.drag.moved = true;
        state.view.ox = state.drag.ox0 + dx;
        state.view.oy = state.drag.oy0 + dy;
        render();
        return;
      }
      if (!state.slice) return;
      const rect = els.canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      if (sx < 0 || sy < 0 || sx > rect.width || sy > rect.height) {
        if (state.hoveredHarvester) {
          state.hoveredHarvester = null;
          render();
        }
        return;
      }
      let hit = null;
      let bestDist = 14;
      for (const item of visibleMarkerLists()) {
        const p = worldToScreen(item.x, item.y);
        const d = Math.hypot(p.x - sx, p.y - sy);
        if (d < bestDist) {
          bestDist = d;
          hit = item;
        }
      }
      if (hit !== state.hoveredHarvester) {
        state.hoveredHarvester = hit;
        render();
      }
    });

    window.addEventListener('mouseup', () => {
      if (state.drag.active) {
        state.drag.active = false;
      }
    });
  }

  async function init() {
    bindEvents();
    const [me, mapsResp] = await Promise.all([apiGet('/api/me'), apiGet('/api/maps')]);
    state.user = me.user;
    els.userName.textContent = me.user.team + ' · ' + (me.user.display_name || me.user.username);
    document.title = me.user.team + ' · 进化收割机';
    state.maps = mapsResp.maps || [];
    resizeCanvas();
    if (state.maps.length) {
      await selectMap(state.maps[0].id);
    }
  }

  init().catch((err) => {
    els.emptyNotice.hidden = false;
    els.emptyNotice.textContent = '加载地图失败，请刷新重试。';
    console.error(err);
  });
})();
