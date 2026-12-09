import { renderInference, clearInference } from './inference.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import './style.css';
import { icon } from './icons.js';

const $ = id => document.getElementById(id);
const map = $('map');
const index = $('index');
const query = $('query');
const venues = { neurips: 'NeurIPS 2026', icml: 'ICML 2026', iclr: 'ICLR 2027' };
const number = value => value.toLocaleString('en-US');
const title = cluster => cluster.title_zh;
const mapId = new URLSearchParams(location.search).get('map') || 'all';
let catalog, paperById;

function rating(paper) {
  return paper.ratings.reduce((sum, score) => sum + score, 0) / paper.ratings.length;
}

function status(p) {
  return p.ratings.length ? `在审 · ${rating(p).toFixed(2)} 分 · ${p.ratings.length} 评审` : p.level;
}

function venueTag(venue) {
  return `<span class="venue ${venue}">${venues[venue]}</span>`;
}

function menu(data) {
  $('map-name').textContent = data.meta.name;
  document.title = data.meta.name + ' · 论文山脉';
  $('choices').innerHTML = catalog.map(m => {
    const section = m.key === 'neurips' ? '<small>会议地图</small>' : m.key === 'personal' ? '<small>专题地图</small>' : '';
    return `${section}<a href="?map=${m.key}" ${m.key === mapId ? 'aria-current="page"' : ''}>${m.name}<b>${number(m.total_papers)}</b></a>`;
  }).join('');
  document.addEventListener('pointerdown', e => {
    if (!$('switcher').contains(e.target)) $('switcher').open = false;
  });
  const scope = $('filter-scope');
  const sources = Object.keys(venues).filter(key => data.meta.counts[key]);
  $('legend').innerHTML = sources.map(venueTag).join('');
  if (sources.length > 1) {
    for (const key of sources) scope.add(new Option(venues[key], key));
    scope.add(new Option('已录用', 'accepted'));
  }
  if (sources.includes('iclr')) {
    scope.add(new Option('ICLR ≥ 3.25', 'high'));
    scope.add(new Option('ICLR ≥ 3.5', 'top'));
  }
  if (sources.some(k => k !== 'iclr')) {
    for (const level of ['Oral', 'Spotlight', 'Poster']) scope.add(new Option(level,level));
  }
}

import {
  createTerrainMesh,
  createPassBridges,
  createGradientField,
  createActiveBridgeHighlight,
  updateActiveBridgeHighlight,
} from './terrain.js';

const state = {
  data: null,
  showPasses: true,
  showGradients: false,
  showCards: true,
  tab: 'peaks',
  showPins: true,
  filterScope: 'all',
  selectedClusterId: null,
  selectedPaperId: null,
  selectedPassId: null,
  hoveredPassId: null,
  flyAnim: null,
};

let scene, camera, renderer, controls;
let terrainUniforms, passBridgeGroup, bridgeObjects, gradientGroup, activeBridgeGroup;
let overlayEl, tooltipEl, drawerEl, drawerTagEl, drawerBodyEl;

// DOM pools mapped to 3D world positions
const overlayItems = {
  pins: [],

  passes: [],
  cards: [],
};

const DEFAULT_CAM_POS = new THREE.Vector3(10, 16.5, 17);
const DEFAULT_TARGET = new THREE.Vector3(0, .45, 0);

function initScene() {
  const canvas = document.getElementById('three-canvas');
  overlayEl = document.getElementById('overlay-layer');
  tooltipEl = document.getElementById('paper-tooltip');
  drawerEl = document.getElementById('side-drawer');
  drawerTagEl = document.getElementById('drawer-tag');
  drawerBodyEl = document.getElementById('drawer-body');

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0xe8efef);

  camera = new THREE.PerspectiveCamera(40, map.clientWidth / map.clientHeight, 0.1, 150);
  camera.position.copy(DEFAULT_CAM_POS);

  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(map.clientWidth, map.clientHeight);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(DEFAULT_TARGET);
  controls.enableDamping = true;
  controls.dampingFactor = 0.075;
  controls.maxPolarAngle = Math.PI * 0.46;
  controls.minPolarAngle = Math.PI * 0.12;
  controls.minDistance = 6;
  controls.maxDistance = 100;
  fitView();
  controls.update();

  controls.addEventListener('start', () => {
    state.flyAnim = null;
  });

  new ResizeObserver(() => {
    for (const item of overlayItems.cards) item.width = 0;
    camera.aspect = map.clientWidth / map.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(map.clientWidth, map.clientHeight);
    fitView();
    invalidate();
  }).observe(map);
  controls.addEventListener('change', invalidate);
}

function fitView() {
  if (!drawerEl.classList.contains('hidden')) return;
  const portrait = camera.aspect < .85;
  const distance = portrait ? Math.max(34, 30 / camera.aspect) : Math.max(31, 40 / camera.aspect);
  DEFAULT_CAM_POS.set(portrait ? -12 : 10, portrait ? 24 : 16.5, 17)
    .normalize().multiplyScalar(distance).add(DEFAULT_TARGET);
  if (!state.flyAnim) {
    camera.position.copy(DEFAULT_CAM_POS);
    controls.target.copy(DEFAULT_TARGET);
    controls.update();
  }

}

function flyTo(targetPos, camOffset = new THREE.Vector3(0, 9.5, 11.2), durationMs = 700) {
  const startCam = camera.position.clone();
  const startTarget = controls.target.clone();
  const endTarget = targetPos.clone();
  const endCam = targetPos.clone().add(camOffset);
  invalidate();
  state.flyAnim = {
    startCam,
    startTarget,
    endCam,
    endTarget,
    startTime: performance.now(),
    durationMs,
  };
}

function resetView() {
  closeDrawer();
  flyTo(DEFAULT_TARGET, DEFAULT_CAM_POS.clone().sub(DEFAULT_TARGET), 650);
}

function buildWorld(data) {
  state.data = data;
  paperById = new Map(data.papers.map(p => [p.id, p]));
  menu(data);

  // Subtitle metadata
  const m = data.meta;
  document.getElementById('meta-subtitle').textContent =
    `${number(m.total_papers)} 篇论文　·　${data.clusters.length} 座山峰　·　${data.passes.length} 个山口`;

  // 1. 3D Sculpted Contour Terrain
  const terrainRes = createTerrainMesh(data.terrain);
  terrainUniforms = terrainRes.uniforms;
  scene.add(terrainRes.mesh);

  // 2. Projected semantic links
  const bridgeRes = createPassBridges(data.passes, data.clusters);
  passBridgeGroup = bridgeRes.group;
  bridgeObjects = bridgeRes.bridgeObjects;
  scene.add(passBridgeGroup);

  // 3. 3D Gradient Vector Field
  gradientGroup = createGradientField(data.gradient_arrows || []);
  scene.add(gradientGroup);

  // 4. Active Pass Highlight Tube
  activeBridgeGroup = createActiveBridgeHighlight();
  scene.add(activeBridgeGroup);

  // 5. Build HTML Overlay Nodes
  buildOverlays(data);
  bindUIEvents();
}


function inScope(p) {
  switch (state.filterScope) {
    case 'all': return true;
    case 'accepted': return p.venue !== 'iclr';
    case 'high': return rating(p) >= 3.25;
    case 'top': return rating(p) >= 3.5;
    default: return p.venue === state.filterScope || p.level === state.filterScope;
  }
}

function paginate(parent, items, create) {
  let cursor = 0;
  function append() {
    for (const item of items.slice(cursor, cursor + 60)) parent.append(create(item));
    cursor += 60;
    if (cursor >= items.length) return;
    const more = document.createElement('button');
    more.className = 'more';
    more.textContent = `加载更多 · 还剩 ${number(items.length - cursor)} 篇`;
    more.onclick = () => { more.remove(); append(); };
    parent.append(more);
  }
  append();
}

function paperRow(p) {
  const row = document.createElement('button');
  row.className = 'paper-row';
  row.innerHTML = `<strong>${escapeHtml(p.title)}</strong>
    <div class="paper-row-sub">${venueTag(p.venue)} ${status(p)}</div>`;
  row.onclick = () => openClusterDrawer(p.cluster_id, p.id);
  return row;
}

function edgeName(edge) {
  return [edge.from_cluster,edge.to_cluster].map(i => title(state.data.clusters[i])).join(' × ');
}

function renderIndex() {
  const { clusters, papers, passes } = state.data;
  const term = query.value.trim().toLowerCase();
  const matches = papers.filter(p => inScope(p) && (!term ||
    [p.title,p.id,...p.authors,...p.institutions].join(' ').toLowerCase().includes(term)));
  const counts = new Map();
  for (const p of matches) counts.set(p.cluster_id, (counts.get(p.cluster_id) || 0) + 1);
  const peaks = clusters.filter(c => counts.has(c.id)).sort((a,b) => counts.get(b.id)-counts.get(a.id));
  const edges = passes.filter(p => counts.has(p.from_cluster) && counts.has(p.to_cluster));
  const groups = { peaks, passes: edges, papers: matches };
  for (const [id, items] of Object.entries(groups)) {
    $(id).classList.toggle('active', id === state.tab);
    $(id).querySelector('small').textContent = number(items.length);
  }
  const list = $('list');
  list.replaceChildren();
  const maximum = Math.max(...counts.values());
  paginate(list,groups[state.tab],item => {
    if (state.tab === 'papers') return paperRow(item);
    const row = document.createElement('button');
    if (state.tab === 'peaks') {
      const count = counts.get(item.id);
      row.innerHTML = `<span>${icon('peak')}${escapeHtml(title(item))}<b>${number(count)}</b></span>
        <div class="track"><div style="width:${count / maximum * 100}%"></div></div>`;
      row.onclick = () => openClusterDrawer(item.id);
    } else {
      row.innerHTML = `<strong>${escapeHtml(edgeName(item))}</strong>
        <small>附近 ${item.local_papers} 篇　·　相对高度 ${Math.round(item.valley_ratio*100)}%</small>`;
      row.onclick = () => openPassDrawer(item.id);
    }
    return row;
  });
  if (!list.childElementCount) list.textContent = '没有匹配结果，试试其他关键词或筛选条件。';
  list.scrollTop = 0;
  state.matches = new Set(matches.map(p => p.id));
  state.visibleClusters = new Set(counts.keys());
  refreshPins(matches);
  applyVisibilityFilters();
}

function buildOverlays(data) {

  function marker(className, label, onClick) {
    const el = document.createElement('button');
    el.className = className;
    el.setAttribute('aria-label', label);
    el.onclick = onClick;
    overlayEl.append(el);
    return el;
  }

  for (const cluster of data.clusters) {
    const { x, y, z } = cluster.summit;
    const el = marker('cluster-card', cluster.title_zh, () => openClusterDrawer(cluster.id));
    el.innerHTML = `${icon('peak')}${escapeHtml(title(cluster))}`;
    const stem = document.createElement('div');
    stem.className = 'stem';
    overlayEl.append(stem);
    overlayItems.cards.push({ el, cluster, stem, pos: new THREE.Vector3(x, z, y) });
  }

  for (const pass of data.passes) {
    const { x, y, z } = pass.saddle;
    const el = marker('pass-pill', edgeName(pass), () => openPassDrawer(pass.id));
    el.innerHTML = `${icon('pass')}${pass.local_papers}`;
    el.title = `${edgeName(pass)} · 附近 ${pass.local_papers} 篇`;
    el.onmouseenter = () => {
      state.hoveredPassId = pass.id;
      highlightBridgeStyle();
    };
    el.onmouseleave = () => {
      state.hoveredPassId = null;
      highlightBridgeStyle();
    };
    const stem = document.createElement('div');
    stem.className = 'stem pass-stem';
    overlayEl.append(stem);
    overlayItems.passes.push({ el, stem, pass, pos: new THREE.Vector3(x, z + .15, y) });
  }

  renderIndex();
}

// The directory retains every paper. Limit interactive DOM nodes to a
// representative sample per cluster, always including the focused paper.
function refreshPins(matches) {
  for (const item of overlayItems.pins) item.el.remove();
  overlayItems.pins = [];
  const counts = new Map();
  for (const paper of matches) {
    const count = counts.get(paper.cluster_id) || 0;
    if (count >= 45 && paper.id !== state.selectedPaperId) continue;
    counts.set(paper.cluster_id,count+1);
    const el = document.createElement('button');
    el.className = 'paper-pin ' + paper.venue;
    el.setAttribute('aria-label', paper.title);
    el.onclick = () => openClusterDrawer(paper.cluster_id,paper.id);
    el.onmouseenter = e => showPaperTooltip(e, paper, state.data.clusters[paper.cluster_id]);
    el.onmousemove = movePaperTooltip;
    el.onmouseleave = hidePaperTooltip;
    overlayEl.append(el);
    overlayItems.pins.push({ el, paper, pos: new THREE.Vector3(paper.px,paper.pz+.05,paper.py) });
  }
}

function applyVisibilityFilters() {
  passBridgeGroup.visible = state.showPasses;
  gradientGroup.visible = state.showGradients;
  for (const item of overlayItems.cards) {
    item.enabled = state.showCards && state.visibleClusters.has(item.cluster.id);
  }
  for (const item of overlayItems.passes) {
    item.enabled = state.showPasses && state.visibleClusters.has(item.pass.from_cluster)
      && state.visibleClusters.has(item.pass.to_cluster);
    const bridge = bridgeObjects[item.pass.id];
    bridge.line.visible = bridge.ring.visible = item.enabled;
  }
  for (const item of overlayItems.pins) {
    item.enabled = state.showPins && (state.matches.has(item.paper.id) || item.paper.id === state.selectedPaperId);
    item.el.classList.toggle('selected', item.paper.id === state.selectedPaperId);
  }
  const messages = [];
  if (state.matches.size !== state.data.papers.length) messages.push(`匹配 ${state.matches.size} 篇 · 地形基于全样本`);
  if (state.showGradients) messages.push(state.data.meta.contrast
    ? '箭头指向 ICLR 高分稿相对两会录用稿更集中的方向。橙色为正差，蓝色为负差。'
    : '箭头指向本会论文密度上升最快的方向。');
  $('readout').textContent = messages.join('　');
  hidePaperTooltip();
  invalidate();
}

function showDrawer() {
  index.classList.remove('expanded');
  hidePaperTooltip();
  drawerBodyEl.scrollTop = 0;
  drawerEl.classList.remove('hidden');
}

function closeDrawer() {
  clearInference();
  drawerBodyEl.replaceChildren();
  drawerEl.classList.add('hidden');
  state.selectedPaperId = null;
  state.selectedClusterId = null;
  state.selectedPassId = null;
  terrainUniforms.uFocusStrength.value = 0;
  updateActiveBridgeHighlight(activeBridgeGroup, null);
  syncSelectionClasses();
}

function guide() {
  closeDrawer();
  drawerTagEl.textContent = '读图指南';
  drawerBodyEl.innerHTML = `
    <div class="d-title">先选地图，再从山峰追到论文</div>
    <section class="d-section">
      <div class="d-sec-title">论文范围</div>
      左上角切换全领域、会议或专题。NeurIPS 与 ICML 只纳入 2026 主会已录用且有公开条目的论文，口头报告与海报按论文去重。
      <p>ICLR 2027 仅收录仍在审、至少 3 份有效评分且均分 ≥ 3.0 的匿名投稿。点击论文查看原始评分。数据为 2026 年 12 月 9 日采集的快照。</p>
      三个专题先用关键词召回，再用 Qwen 复核和规则筛选，允许一稿多专题。Agentic RL 聚焦工具、语言与多轮交互。
    </section>
    <section class="d-section">
      <div class="d-sec-title">山峰和图标</div>
      MiniLM 编码标题与摘要前段，按语义聚类。各图独立排布，组内用主成分和主题相关性定位。山高和暖色反映图内论文密度，所有论文等权。山峰数量随地图规模预设。
      <p>圆点颜色对应会议，表示部分代表论文。放大可见更多，目录可检索本图所有论文。筛选仅改变目录和标注。</p>
    </section>
    <section class="d-section">
      <div class="d-sec-title">山口数字和梯度</div>
      菱形数字表示投影半径 1.25 内的论文数。山口取邻近主题峰间低点，优先展示语义接近、间距较短的配对。点开可查与两侧都相关的论文。
      <p>混合图比较 ICLR 高分稿与两会录用稿各自归一化后的密度差，箭头沿差值增加方向。单会图使用本会密度梯度。会议选择和评审门槛会影响分布，无法据此推断时间增长率。</p>
      山名、解读和实验假设由 qwen3.8-flash 根据代表论文标题生成，研究空白仍需验证。
    </section>
    <section class="d-section">
      <div class="d-sec-title">双峰推演</div>
      右上角打开「双峰推演」，任选七组内置实验，点击两个方向的名称可在图中连线。示例可免费浏览。自定义推演需自行提供北京地域的百炼密钥，费用由该账户承担。密钥仅随本次请求直达百炼，提交或关闭面板后清空。
    </section>
    <button class="run-btn" id="example">查看一个山口</button>`;
  $('example').onclick = () => openPassDrawer(state.data.passes[0].id);
  showDrawer();
}

function highlightBridgeStyle() {
  invalidate();
  Object.entries(bridgeObjects).forEach(([pid, obj]) => {
    const active = pid === state.selectedPassId || pid === state.hoveredPassId;
    obj.mat.color.setHex(active ? 0x0d9488 : 0x3b9b8e);
    obj.mat.opacity = active ? 1.0 : 0.65;
    obj.ringMat.opacity = active ? 0.95 : 0.4;
    obj.ring.scale.setScalar(active ? 1.45 : 1.0);
  });
}

function syncSelectionClasses() {
  overlayItems.cards.forEach(item => {
    item.el.classList.toggle('selected', item.cluster.id === state.selectedClusterId);
  });
  overlayItems.passes.forEach(item => {
    item.el.classList.toggle('selected', item.pass.id === state.selectedPassId);
  });
  applyVisibilityFilters();
  highlightBridgeStyle();
}

function showPaperTooltip(e,p,cluster) {
  if (state.flyAnim || !matchMedia('(hover: hover)').matches) return;
  tooltipEl.innerHTML = `<div class="tt-title">${escapeHtml(p.title)}</div>
    <div class="tt-meta">${venueTag(p.venue)} ${status(p)}</div>
    <div>${escapeHtml(title(cluster))}</div>`;
  tooltipEl.classList.remove('hidden');
  movePaperTooltip(e);
}

function movePaperTooltip(e) {
  const pad = 14;
  let x = e.clientX + pad;
  let y = e.clientY + pad;
  if (x + 320 > window.innerWidth) x = e.clientX - 324;
  if (y + 130 > window.innerHeight) y = e.clientY - 120;
  tooltipEl.style.left = Math.max(6, Math.min(x, window.innerWidth - tooltipEl.offsetWidth - 6)) + 'px';
  tooltipEl.style.top = Math.max(6, Math.min(y, window.innerHeight - tooltipEl.offsetHeight - 6)) + 'px';
}

function hidePaperTooltip() {
  tooltipEl.classList.add('hidden');
}


async function showPaper(p, container) {
  container.innerHTML = `<div class="d-title">${escapeHtml(p.title)}</div><p>${venueTag(p.venue)} · ${status(p)}</p>`;
  try {
    const bucket = Array.from(p.id).reduce((sum,ch) => sum + ch.charCodeAt(0),0) % 128;
    const full = (await request('papers-' + bucket))[p.id];
    const byline = full.ratings
      ? `匿名在审　·　评分 ${full.ratings.join(' / ')}　·　均分 ${rating(full).toFixed(2)}`
      : escapeHtml(full.authors.join(', '));
    container.insertAdjacentHTML('beforeend',`
      <p class="d-text">${byline}</p>
      <div class="d-text">${escapeHtml(full.institutions.join(' · '))}</div>
      <p><a class="source" href="${escapeHtml(full.url)}" target="_blank" rel="noopener">查看原文 ↗</a></p>
      <details open><summary>摘要</summary><p>${escapeHtml(full.abstract)}</p></details>
      ${full.topics.map(k => `<a class="source" href="?map=${k}&paper=${encodeURIComponent(p.id)}">${catalog.find(m => m.key===k).name} ↗</a>`).join('')}`);
  } catch (e) {
    container.append('加载摘要失败，请重新选择该论文。');
  }
}

function sourceStats(counts) {
  return `<div class="d-stat-row">${Object.entries(counts).map(([key,n]) =>
    `<div class="d-stat"><div class="d-stat-val">${number(n)} 篇</div><div>${venueTag(key)}</div></div>`).join('')}</div>`;
}

function openClusterDrawer(clusterId, focusPaperId = null) {
  clearInference();
  const c = state.data.clusters[clusterId];
  const paper = paperById.get(focusPaperId);
  state.selectedClusterId = clusterId;
  state.selectedPaperId = focusPaperId;
  state.selectedPassId = null;
  if (paper && !overlayItems.pins.some(item => item.paper === paper)) {
    refreshPins(state.data.papers.filter(p => state.matches.has(p.id) || p === paper));
  }
  updateActiveBridgeHighlight(activeBridgeGroup, null);
  syncSelectionClasses();
  const target = paper ? new THREE.Vector3(paper.px,paper.pz,paper.py)
    : new THREE.Vector3(c.summit.x,c.summit.z*.6,c.summit.y);
  terrainUniforms.uFocusPos.value.copy(target);
  terrainUniforms.uFocusRadius.value = 3.2;
  terrainUniforms.uFocusStrength.value = 1;
  flyTo(target,new THREE.Vector3(1,8.2,9.8));
  drawerTagEl.textContent = state.data.meta.name + ' · ' + title(c);
  drawerTagEl.style.color = '#8de3d6';
  if (paper) {
    drawerBodyEl.innerHTML = '<button id="back-peak" class="more">← 返回山峰</button><article></article>';
    $('back-peak').onclick = () => openClusterDrawer(clusterId);
    showPaper(paper, drawerBodyEl.querySelector('article'));
  } else {
    const members = state.data.papers.filter(p => p.cluster_id===clusterId && state.matches.has(p.id));
    const related = state.data.passes.filter(p => [p.from_cluster,p.to_cluster].includes(clusterId));
    drawerBodyEl.innerHTML = `
      <div class="d-title">${escapeHtml(title(c))} · ${number(c.total_papers)} 篇</div>
      ${sourceStats(c.sources)}
      <section class="d-section gradient-highlight">
        <div class="d-sec-title">Qwen 解读 · ${escapeHtml(c.question)}</div>
        <div class="d-text">${escapeHtml(c.summary)}</div>
      </section>
      ${related.length ? '<div id="related" class="paper-list">相邻山口</div>' : ''}
      <div class="paper-list" id="members">当前筛选 · ${number(members.length)} 篇，按主题相关性排序</div>`;
    for (const edge of related) {
      const button = document.createElement('button');
      button.className = 'paper-row pass-jump';
      button.textContent = '◇ ' + edgeName(edge);
      button.onclick = () => openPassDrawer(edge.id);
      $('related').append(button);
    }
    paginate($('members'),members,paperRow);
  }
  showDrawer();
}

function openPassDrawer(passId) {
  clearInference();
  const ps = state.data.passes.find(x => x.id === passId);
  if (!ps) return;


  state.selectedPassId = passId;
  state.selectedPaperId = null;
  state.selectedClusterId = null;
  syncSelectionClasses();

  terrainUniforms.uFocusPos.value.set(ps.saddle.x, ps.saddle.z, ps.saddle.y);
  terrainUniforms.uFocusRadius.value = 2.6;
  terrainUniforms.uFocusStrength.value = 1.0;

  if (bridgeObjects[passId]) {
    updateActiveBridgeHighlight(activeBridgeGroup, bridgeObjects[passId].curve, 0x10b981);
  }

  flyTo(new THREE.Vector3(ps.saddle.x, ps.saddle.z + 0.3, ps.saddle.y), new THREE.Vector3(0.5, 8.8, 10.6));


  drawerTagEl.textContent = state.data.meta.name + ' · 山口';
  drawerTagEl.style.color = '#8de3d6';
  drawerBodyEl.innerHTML = `
    <div class="d-title">${escapeHtml(edgeName(ps))}</div>
    <div class="d-text">附近 ${ps.local_papers} 篇，相对高度为较低峰的 ${Math.round(ps.valley_ratio*100)}%。地形稀疏程度受投影与选样影响。</div>
    <section class="d-section gradient-highlight">
      <div class="d-sec-title">Qwen 提出的研究问题</div>
      <p>${escapeHtml(ps.question)}</p>
      <div class="d-sec-title">验证方案</div>
      <div class="d-text">${escapeHtml(ps.experiment)}</div>
    </section>
    <div class="paper-list" id="evidence">两侧主题的交叉阅读 · 按与两组中心的较低相似度排序</div>`;
  for (const id of ps.papers) $('evidence').append(paperRow(paperById.get(id)));
  showDrawer();
}

function openGlobalReportDrawer() {
  const {meta,clusters} = state.data;
  drawerTagEl.textContent = meta.name + ' · 研究概览';
  drawerTagEl.style.color = '#8de3d6';
  drawerBodyEl.innerHTML = `
    <div class="d-title">${number(meta.total_papers)} 篇论文 · ${clusters.length} 个方向</div>
    ${sourceStats(meta.counts)}
    <div class="d-section gradient-highlight"><div class="d-sec-title">Qwen 解读</div>${escapeHtml(meta.headline)}</div>
    <div class="paper-list" id="overview"></div>`;
  for (const c of [...clusters].sort((a,b) => b.total_papers-a.total_papers)) {
    const row = document.createElement('button');
    row.className = 'paper-row cluster-jump';
    row.innerHTML = `<strong>${escapeHtml(title(c))} · ${number(c.total_papers)} 篇</strong><div class="d-text">${escapeHtml(c.question)}</div>`;
    row.onclick = () => openClusterDrawer(c.id);
    $('overview').append(row);
  }
  showDrawer();
}

function openCustomGradientDrawer() {
  const selected = state.selectedClusterId;
  closeDrawer();
  drawerTagEl.textContent = '双峰推演 · Qwen3.8-Flash';
  drawerTagEl.style.color = '#8de3d6';
  renderInference(drawerBodyEl,state.data,paperById,selected,(a,b) => {
    const [start,end] = [a,b].map(i => {
      const p = state.data.clusters[i].summit;
      return new THREE.Vector3(p.x,p.z+.15,p.y);
    });
    const mid = start.clone().lerp(end,.5);
    mid.y = Math.max(start.y,end.y)+3;
    const curve = new THREE.QuadraticBezierCurve3(start,mid,end);
    updateActiveBridgeHighlight(activeBridgeGroup,curve,0xf97316);
    const distance = Math.max(15, start.distanceTo(end)*1.8);
    flyTo(mid.clone().setY(1.2),new THREE.Vector3(.5,.8,1).normalize().multiplyScalar(distance));
  });
  showDrawer();
}

function bindUIEvents() {
  for (const [id, key] of Object.entries({ cards: 'showCards', passes: 'showPasses', pins: 'showPins', gradients: 'showGradients' })) {
    const button = $('btn-' + id);
    button.setAttribute('aria-pressed', state[key]);
    button.onclick = () => {
      state[key] = !state[key];
      button.classList.toggle('active', state[key]);
      button.setAttribute('aria-pressed', state[key]);
      applyVisibilityFilters();
    };
  }
  $('filter-scope').onchange = e => {
    closeDrawer();
    state.filterScope = e.target.value;
    renderIndex();
  };
  query.oninput = () => {
    state.tab = query.value.trim() ? 'papers' : 'peaks';
    renderIndex();
  };
  for (const id of ['peaks', 'passes', 'papers']) {
    $(id).onclick = () => {
      state.tab = id;
      renderIndex();
    };
  }
  $('browse').onclick = () => {
    closeDrawer();
    index.classList.toggle('expanded');
  };
  $('guide').onclick = guide;
  $('btn-global-report').onclick = () => {
    closeDrawer();
    openGlobalReportDrawer();
  };
  $('btn-custom-gradient').onclick = openCustomGradientDrawer;
  $('btn-reset-view').onclick = resetView;
  $('drawer-close').onclick = closeDrawer;
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      $('switcher').open = false;
      closeDrawer();
      index.classList.remove('expanded');
    }
  });
  function zoom(factor) {
    flyTo(controls.target, camera.position.clone().sub(controls.target).multiplyScalar(factor), 240);
  }
  $('plus').onclick = () => zoom(.77);
  $('minus').onclick = () => zoom(1.3);
}

// Reserve label rectangles in priority order. Offset labels have a leader.
function updateOverlays() {
  const w = map.clientWidth, h = map.clientHeight;
  const used = [];
  const caps = new Map();
  const limit = Math.max(4, Math.round(6 * (26 / controls.getDistance()) ** 2));
  const rect = $('toolbar').getBoundingClientRect();
  const bounds = map.getBoundingClientRect();
  used.push([rect.left - bounds.left, 0, rect.right - bounds.left, rect.bottom - bounds.top + 4]);
  used.push([w - 69, h - 160, w, h]);
  const readout = $('readout');
  if (readout.textContent) used.push([0, h - readout.offsetHeight - 32, readout.offsetWidth + 28, h]);
  const anchors = [...overlayItems.cards, ...overlayItems.passes, ...overlayItems.pins];
  const selected = anchors.findIndex(item => {
    if (state.selectedPaperId) return item.paper?.id === state.selectedPaperId;
    if (state.selectedPassId) return item.pass?.id === state.selectedPassId;
    return item.cluster?.id === state.selectedClusterId;
  });
  if (selected >= 0) anchors.unshift(...anchors.splice(selected, 1));
  for (const item of anchors) {
    if (item.enabled && !item.width) {
      item.width = item.el.offsetWidth;
      item.height = item.el.offsetHeight;
    }
  }
  for (const item of anchors) {
    const { el, stem, paper, width, height } = item;
    el.style.visibility = 'hidden';
    if (stem) stem.hidden = true;
    if (!item.enabled) continue;
    const p = item.pos.clone().project(camera);
    const x = (p.x + 1) * w / 2;
    const y = (1 - p.y) * h / 2;
    if (Math.abs(p.z) > 1 || x < 0 || x > w || y < 0 || y > h) continue;
    const count = paper ? caps.get(paper.cluster_id) || 0 : 0;
    if (paper && count >= limit) continue;
    const offsets = item.pass ? [0, 31, -31, 62, -62] : stem ? [-36, -72, 36, -108, 72] : [0];
    for (const offset of offsets) {
      const cx = stem ? THREE.MathUtils.clamp(x, width / 2 + 6, w - width / 2 - 6) : x;
      const cy = y + offset;
      const left = cx - width / 2, top = cy - height / 2;
      const right = left + width, bottom = top + height;
      if (left < 4 || right > w - 4 || top < 5 || bottom > h - 32) continue;
      const gap = paper ? 7 : 4;
      if (used.some(([l,t,r,b]) => left < r + gap && right > l - gap && top < b + gap && bottom > t - gap)) continue;
      used.push([left, top, right, bottom]);
      el.style.visibility = 'visible';
      el.style.transform = `translate(${Math.round(left)}px,${Math.round(top)}px)`;
      if (paper) caps.set(paper.cluster_id, count + 1);
      if (stem && (offset || cx !== x)) {
        stem.hidden = false;
        stem.style.width = Math.hypot(cx - x, offset) + 'px';
        stem.style.transform = `translate(${x}px,${y}px) rotate(${Math.atan2(offset, cx - x)}rad)`;
      }
      break;
    }
  }
}

let frame = 0;
function invalidate() {
  if (!frame) frame = requestAnimationFrame(animate);
}

function animate(now) {
  frame = 0;

  if (state.flyAnim) {
    const { startCam, startTarget, endCam, endTarget, startTime, durationMs } = state.flyAnim;
    const t = Math.min(1, (now - startTime) / durationMs);
    const ease = 1 - Math.pow(1 - t, 3);
    camera.position.lerpVectors(startCam, endCam, ease);
    controls.target.lerpVectors(startTarget, endTarget, ease);
    if (t >= 1) state.flyAnim = null;
    else invalidate();
  }

  controls.update();
  renderer.render(scene, camera);
  updateOverlays();
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function request(name) {
  if (!/^[a-z0-9-]+$/.test(name)) throw new Error('无效地图');
  const response = await fetch('./atlas/' + name + '.bin');
  if (!response.ok) throw new Error('HTTP ' + response.status);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes[0] !== 31 || bytes[1] !== 139) return JSON.parse(new TextDecoder().decode(bytes));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).json();
}

async function boot() {
  try {
    const [maps,data] = await Promise.all([request('index'),request(mapId)]);
    catalog = maps;
    if (!catalog.some(m => m.key === mapId)) throw new Error('地图不存在');
    initScene();
    buildWorld(data);
    $('loading').hidden = true;
    const focus = paperById.get(new URLSearchParams(location.search).get('paper'));
    if (new URLSearchParams(location.search).get('demo') === '1') openCustomGradientDrawer();
    else if (focus) openClusterDrawer(focus.cluster_id,focus.id);
    invalidate();
  } catch (err) {
    $('loading').textContent = `地图加载失败：${err.message}。`;
    const back = document.createElement('a');
    back.href = '/';
    back.textContent = '重新加载全领域地图';
    $('loading').append(back);
    console.error(err);
  }
}

boot();
