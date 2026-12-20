/* ==========================================================================
   夙愿的AI实验室 2026 · 全年群聊档案馆 — Interactive Frontend Engine
   ========================================================================== */

const STATE = {
  meta: null,
  insights: null,
  links: [],
  gallery: null,
  monthCache: {},
  allMonthsLoaded: false,

  activeTab: "overview",
  // Chat tab state
  chatMonth: "2026-01",
  chatScopeAll: false,
  chatQuery: "",
  chatDate: "",
  chatSpeaker: "",
  chatType: "all",
  chatHideNoise: true,
  chatSortAsc: true,
  chatFiltered: [],
  chatPage: 1,
  chatPageSize: 100,

  // Links tab state
  linkCategory: "ALL",
  linkMonth: "",
  linkQuery: "",
  linkSort: "newest",
  linkPage: 1,

  // Media tab state
  mediaSub: "images",
  imgMonth: "",
  imgSpeaker: "",
  imgQuery: "",
  imgFiltered: [],
  imgPage: 1,

  // Lightbox state
  lbList: [],
  lbIndex: 0,

  // Knowledge tab filters
  radarCategory: "ALL",
  quoteQuarter: "ALL",
};

const MONTHS_ORDER = [
  "2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06",
  "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"
];

const AVATAR_PALETTE = [
  "#C94624", "#1E6B52", "#2C5E8A", "#8B4A6B", "#A9771E",
  "#4A5D4E", "#7B4B2A", "#3F4E7A", "#9E3B33", "#2D6A6A"
];

// ==================== HELPERS ====================
function esc(str) {
  if (str == null) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fmtNum(n) {
  return Number(n || 0).toLocaleString("zh-CN");
}

function fmtBytes(bytes) {
  if (!bytes) return "";
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / (1024 * 1024)).toFixed(2) + " MB";
}

function avatarColor(name) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return AVATAR_PALETTE[Math.abs(h) % AVATAR_PALETTE.length];
}

function linkifyAndHighlight(text, query) {
  if (!text) return "";
  const urlRe = /(https?:\/\/[^\s<>"'\u4e00-\u9fff]+)/g;
  const parts = text.split(urlRe);
  const q = (query || "").trim();
  const qRe = q ? new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "gi") : null;

  return parts.map((part, idx) => {
    if (idx % 2 === 1) {
      const safe = esc(part);
      return `<a href="${safe}" target="_blank" rel="noopener noreferrer">${safe}</a>`;
    }
    let safe = esc(part);
    if (qRe) safe = safe.replace(qRe, "<mark>$1</mark>");
    return safe;
  }).join("");
}

function monthLabel(m) {
  return parseInt(m.split("-")[1], 10) + "月";
}

function typeLabel(t) {
  const map = {
    text: "文本", quote: "引用", image: "图片", link: "链接",
    video: "视频", channel_video: "视频号", file: "文件", merged: "合并记录",
    voice: "语音", announcement: "群公告", miniprogram: "小程序",
    transfer: "转账", red_envelope: "红包", pat: "拍一拍", system: "系统", emoji: "表情"
  };
  return map[t] || t;
}

// ==================== THEME ====================
function initTheme() {
  const saved = localStorage.getItem("suyuan_theme");
  const prefDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  const theme = saved || (prefDark ? "dark" : "light");
  document.documentElement.setAttribute("data-theme", theme);
  document.getElementById("themeToggle").addEventListener("click", () => {
    const cur = document.documentElement.getAttribute("data-theme");
    const next = cur === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem("suyuan_theme", next);
  });
}

// ==================== DATA LOADERS ====================
async function fetchJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function loadMonth(month) {
  if (STATE.monthCache[month]) return STATE.monthCache[month];
  const data = await fetchJSON(`data/months/${month}.json`);
  STATE.monthCache[month] = data;
  return data;
}

async function ensureAllMonthsLoaded(progressCb) {
  if (STATE.allMonthsLoaded) return;
  const missing = MONTHS_ORDER.filter(m => !STATE.monthCache[m]);
  let done = 0;
  await Promise.all(missing.map(async m => {
    await loadMonth(m);
    done++;
    if (progressCb) progressCb(done, missing.length);
  }));
  STATE.allMonthsLoaded = true;
}

// ==================== TAB NAVIGATION ====================
function switchTab(tab) {
  STATE.activeTab = tab;
  document.querySelectorAll(".nav-tab").forEach(b => {
    b.classList.toggle("active", b.dataset.tab === tab);
  });
  document.querySelectorAll(".tab-panel").forEach(p => {
    const show = p.id === `tab-${tab}`;
    p.classList.toggle("hidden", !show);
    p.classList.toggle("active", show);
  });
  window.scrollTo({ top: 0, behavior: "smooth" });
  if (tab === "chat" && !STATE.monthCache[STATE.chatMonth]) {
    renderChatView();
  }
}

// ==================== RENDER TAB 1: OVERVIEW & CHRONICLE ====================
function renderOverview() {
  const { meta, insights } = STATE;
  const t = meta.totals;

  document.getElementById("heroDateSpan").textContent = `${meta.date_range.start.slice(0, 10)} — ${meta.date_range.end.slice(0, 10)}`;
  document.getElementById("heroThesis").textContent = insights.annual_thesis || "";

  const kpis = [
    { val: fmtNum(t.messages), label: "全年总消息", action: () => switchTab("chat") },
    { val: fmtNum(t.unique_speakers), label: "活跃发言成员", action: () => switchTab("community") },
    { val: fmtNum(t.images), label: "沉淀图片 (WebP)", action: () => { switchTab("media"); switchMediaSub("images"); } },
    { val: fmtNum(t.links_unique), label: "去重精选链接", action: () => switchTab("links") },
    { val: `${t.videos_playable}/${t.videos_total + t.channel_videos}`, label: "可播视频 / 含视频号", action: () => { switchTab("media"); switchMediaSub("videos"); } },
    { val: `${t.files_downloadable}/${t.files_total}`, label: "可下文件 / 全年文件", action: () => { switchTab("media"); switchMediaSub("files"); } },
  ];
  const kpiGrid = document.getElementById("kpiGrid");
  kpiGrid.innerHTML = "";
  kpis.forEach(k => {
    const div = document.createElement("div");
    div.className = "kpi-card";
    div.innerHTML = `<div class="kpi-val">${esc(k.val)}</div><div class="kpi-label">${esc(k.label)}</div>`;
    div.addEventListener("click", k.action);
    kpiGrid.appendChild(div);
  });

  // Evolution Arcs
  const arcsGrid = document.getElementById("arcsGrid");
  arcsGrid.innerHTML = (insights.evolution_arcs || []).map(a => `
    <article class="arc-card">
      <div class="arc-top">
        <span class="arc-phase">${esc(a.phase)}</span>
        <span class="arc-period">${esc(a.period)}</span>
      </div>
      <h3 class="arc-theme">${esc(a.theme)}</h3>
      <p class="arc-shift">${esc(a.shift)}</p>
    </article>
  `).join("");

  // 352-day Heatmap
  renderHeatmap();
  renderMonthlyChart();
  renderHourlyChart();
  renderChronicle();
}

function renderHeatmap() {
  const daily = STATE.meta.daily || {};
  const grid = document.getElementById("heatmapGrid");
  grid.innerHTML = "";

  const start = new Date("2026-01-01T00:00:00+08:00");
  const end = new Date("2026-12-20T00:00:00+08:00");
  const vals = Object.values(daily);
  const maxV = Math.max(1, ...vals);

  // Align start to Sunday for clean 7-row GitHub grid
  const padDays = start.getDay();
  for (let i = 0; i < padDays; i++) {
    const empty = document.createElement("span");
    empty.style.width = "13px";
    empty.style.height = "13px";
    grid.appendChild(empty);
  }

  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    const key = `${y}-${m}-${day}`;
    const c = daily[key] || 0;
    let lvl = 0;
    if (c > 0) {
      if (c >= maxV * 0.55 || c >= 220) lvl = 4;
      else if (c >= maxV * 0.30 || c >= 120) lvl = 3;
      else if (c >= maxV * 0.14 || c >= 50) lvl = 2;
      else lvl = 1;
    }
    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = `hm-cell l${lvl}`;
    cell.style.border = "none";
    cell.style.padding = "0";
    cell.title = `${key}：${c} 条消息（点击直达当日聊天记录）`;
    cell.addEventListener("click", () => {
      if (c > 0) jumpToChat({ month: `${y}-${m}`, date: key });
    });
    grid.appendChild(cell);
  }
}

function renderMonthlyChart() {
  const el = document.getElementById("monthlyChart");
  const months = STATE.meta.months || [];
  const maxV = Math.max(1, ...months.map(x => x.total));
  el.innerHTML = months.map(m => {
    const pct = Math.max(5, Math.round((m.total / maxV) * 100));
    return `
      <div class="bar-col" data-month="${m.month}" title="${m.month}：${fmtNum(m.total)} 条消息（点击查看）">
        <span class="bar-val">${(m.total / 1000).toFixed(1)}k</span>
        <div class="bar-fill" style="height:${pct}%"></div>
        <span class="bar-lbl">${parseInt(m.month.slice(5), 10)}月</span>
      </div>
    `;
  }).join("");
  el.querySelectorAll(".bar-col").forEach(col => {
    col.addEventListener("click", () => jumpToChat({ month: col.dataset.month }));
  });
}

function renderHourlyChart() {
  const el = document.getElementById("hourlyChart");
  const hourly = STATE.meta.hourly || {};
  const arr = Array.from({ length: 24 }, (_, h) => ({ h, v: hourly[String(h)] || 0 }));
  const maxV = Math.max(1, ...arr.map(x => x.v));
  el.innerHTML = arr.map(x => {
    const pct = Math.max(3, Math.round((x.v / maxV) * 100));
    return `
      <div class="bar-col" title="${x.h}:00–${x.h}:59 共 ${fmtNum(x.v)} 条消息">
        <div class="bar-fill" style="height:${pct}%"></div>
        <span class="bar-lbl">${x.h % 3 === 0 ? x.h : ""}</span>
      </div>
    `;
  }).join("");
}

function renderChronicle() {
  const nav = document.getElementById("chronicleMonthNav");
  const list = document.getElementById("chronicleList");
  const monthsData = STATE.insights.months || {};
  const metaMap = Object.fromEntries((STATE.meta.months || []).map(m => [m.month, m]));

  nav.innerHTML = MONTHS_ORDER.map(m => `
    <button class="month-jump-pill" data-target="chron-${m}">${monthLabel(m)}</button>
  `).join("");
  nav.querySelectorAll("button").forEach(b => {
    b.addEventListener("click", () => {
      document.getElementById(b.dataset.target)?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });

  list.innerHTML = MONTHS_ORDER.map(m => {
    const info = monthsData[m] || {};
    const st = metaMap[m] || {};
    const topicsHtml = (info.hot_topics || []).map(tp => `
      <div class="topic-item">
        <div class="topic-item-head">
          <span class="topic-title">${esc(tp.title)}</span>
          <span class="pill pill-neutral">${esc(tp.category || "")}</span>
        </div>
        <p class="topic-detail">${esc(tp.detail)}</p>
        ${tp.speakers?.length ? `<div class="topic-speakers">核心参与：${esc(tp.speakers.join("、"))}</div>` : ""}
      </div>
    `).join("");

    const quotesHtml = (info.golden_quotes || []).map(q => `
      <div class="quote-mini">
        <blockquote>“${esc(q.quote)}”</blockquote>
        <footer>
          <strong>— ${esc(q.speaker)}</strong>
          <span class="mono-meta">${esc(q.date || m)}</span>
        </footer>
      </div>
    `).join("");

    const resHtml = (info.featured_resources || []).map(r => `
      <a class="res-mini" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">
        <span class="res-mini-title">${esc(r.title)} ↗</span>
        <span class="res-mini-why">${esc(r.why)} · by ${esc(r.sender || "")}</span>
      </a>
    `).join("");

    return `
      <article class="month-card" id="chron-${m}">
        <div class="month-card-head">
          <div class="month-head-left">
            <div class="month-num">${m.slice(5)}</div>
            <div>
              <h3 class="month-headline">${esc(info.headline || m)}</h3>
              <div class="month-stats-inline">
                <span>${fmtNum(st.total)} 条消息</span>
                <span>· ${st.active_speakers || 0} 位发言者</span>
                <span>· ${st.images || 0} 张图</span>
                <span>· ${st.links || 0} 链接卡片</span>
              </div>
            </div>
          </div>
          <button class="btn-ghost btn-open-month" data-month="${m}">阅读 ${monthLabel(m)} 完整记录 →</button>
        </div>

        <p class="month-summary">${esc(info.summary || "")}</p>
        <div class="tag-row">${(info.keywords || []).map(k => `<span class="kw-tag"># ${esc(k)}</span>`).join("")}</div>

        <div class="month-body-grid">
          <div>
            <h4 class="sub-block-title">本月五大高热议题与技术复盘</h4>
            <div class="topic-list">${topicsHtml}</div>
          </div>
          <div>
            <h4 class="sub-block-title">本月代表金句</h4>
            ${quotesHtml}
            <h4 class="sub-block-title" style="margin-top:18px;">本月精选开源项目与外链</h4>
            <div class="res-mini-list">${resHtml}</div>
          </div>
        </div>
      </article>
    `;
  }).join("");

  list.querySelectorAll(".btn-open-month").forEach(btn => {
    btn.addEventListener("click", () => jumpToChat({ month: btn.dataset.month }));
  });
}

// ==================== RENDER TAB 2: KNOWLEDGE & INSIGHTS ====================
function renderKnowledge() {
  const { insights, meta } = STATE;

  // Six Pillars
  document.getElementById("pillarsGrid").innerHTML = (insights.knowledge_pillars || []).map((p, idx) => `
    <article class="pillar-card">
      <div class="arc-top">
        <span class="eyebrow" style="margin:0">PILLAR 0${idx + 1}</span>
      </div>
      <h3>${esc(p.title)}</h3>
      <p class="pillar-sub">${esc(p.subtitle)}</p>
      <div class="tag-row" style="margin:0">${(p.key_tools || []).map(t => `<span class="pill pill-accent">${esc(t)}</span>`).join("")}</div>
      <ul class="pillar-list">${(p.takeaways || []).map(t => `<li>${esc(t)}</li>`).join("")}</ul>
      ${p.representative_links?.length ? `
        <div class="res-mini-list" style="margin-top:auto;">
          ${p.representative_links.map(l => `
            <a class="res-mini" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">
              <span class="res-mini-title">${esc(l.title)} ↗</span>
            </a>
          `).join("")}
        </div>
      ` : ""}
    </article>
  `).join("");

  // Tool Radar Filters
  const radar = insights.tool_radar || [];
  const cats = ["ALL", ...new Set(radar.map(r => r.category))];
  const rf = document.getElementById("radarFilters");
  rf.innerHTML = cats.map(c => `<button class="filter-pill ${c === "ALL" ? "active" : ""}" data-cat="${esc(c)}">${c === "ALL" ? "全部" : esc(c)}</button>`).join("");
  rf.querySelectorAll("button").forEach(b => {
    b.addEventListener("click", () => {
      STATE.radarCategory = b.dataset.cat;
      rf.querySelectorAll("button").forEach(x => x.classList.toggle("active", x === b));
      renderRadarCards();
    });
  });
  renderRadarCards();

  // Quotes Wall Filters
  const qf = document.getElementById("quoteQuarterFilters");
  qf.querySelectorAll("button").forEach(b => {
    b.addEventListener("click", () => {
      STATE.quoteQuarter = b.dataset.q;
      qf.querySelectorAll("button").forEach(x => x.classList.toggle("active", x === b));
      renderQuotesWall();
    });
  });
  renderQuotesWall();

  // Announcements
  const annEl = document.getElementById("announcementsList");
  const anns = [
    ...(meta.latest_announcement ? [{ dt: "最新置顶群公告", sender: meta.owner, text: meta.latest_announcement }] : []),
    ...(meta.announcements || [])
  ];
  annEl.innerHTML = anns.map(a => `
    <div class="ann-card">
      <div class="arc-top">
        <strong>${esc(a.sender || meta.owner)}</strong>
        <span class="mono-meta">${esc(a.dt)}</span>
      </div>
      <pre>${linkifyAndHighlight(a.text, "")}</pre>
    </div>
  `).join("");
}

function renderRadarCards() {
  const radar = STATE.insights.tool_radar || [];
  const filtered = STATE.radarCategory === "ALL" ? radar : radar.filter(r => r.category === STATE.radarCategory);
  document.getElementById("radarGrid").innerHTML = filtered.map(r => `
    <div class="radar-card">
      <div class="radar-top">
        <span class="radar-name">${esc(r.name)}</span>
        <span class="pill pill-neutral">${esc(r.category)}</span>
      </div>
      <div class="heat-bar"><span style="width:${Math.min(100, r.heat || 80)}%"></span></div>
      <p class="radar-note">${esc(r.note)}</p>
    </div>
  `).join("");
}

function renderQuotesWall() {
  const qMap = {
    Q1: ["2026-01", "2026-02", "2026-03"],
    Q2: ["2026-04", "2026-05", "2026-06"],
    Q3: ["2026-07", "2026-08", "2026-09"],
    Q4: ["2026-10", "2026-11", "2026-12"],
  };
  const allowed = STATE.quoteQuarter === "ALL" ? MONTHS_ORDER : qMap[STATE.quoteQuarter];
  const allQuotes = [];
  allowed.forEach(m => {
    const mInfo = (STATE.insights.months || {})[m];
    if (mInfo && mInfo.golden_quotes) {
      mInfo.golden_quotes.forEach(q => allQuotes.push({ ...q, month: m }));
    }
  });
  document.getElementById("quotesWall").innerHTML = allQuotes.map(q => `
    <article class="quote-card">
      <blockquote>“${esc(q.quote)}”</blockquote>
      <footer>
        <span><strong>${esc(q.speaker)}</strong> · ${esc(q.context || "")}</span>
        <span class="mono-meta">${esc(q.date || q.month)}</span>
      </footer>
    </article>
  `).join("");
}

// ==================== RENDER TAB 3: FULL CHAT ARCHIVE ====================
function initChatControls() {
  const strip = document.getElementById("chatMonthStrip");
  const metaMap = Object.fromEntries((STATE.meta.months || []).map(m => [m.month, m]));
  strip.innerHTML = MONTHS_ORDER.map(m => `
    <button class="m-btn ${m === STATE.chatMonth ? "active" : ""}" data-month="${m}">
      <span class="m-lbl">${monthLabel(m)}</span>
      <span class="m-cnt">${fmtNum(metaMap[m]?.total || 0)}</span>
    </button>
  `).join("");
  strip.querySelectorAll(".m-btn").forEach(b => {
    b.addEventListener("click", () => {
      STATE.chatScopeAll = false;
      STATE.chatMonth = b.dataset.month;
      STATE.chatDate = "";
      document.getElementById("chatDateFilter").value = "";
      updateMonthStripActive();
      renderChatView();
    });
  });

  // Populate speaker dropdown with Top 60
  const spSel = document.getElementById("chatSpeakerFilter");
  (STATE.meta.top_speakers || []).forEach(s => {
    const opt = document.createElement("option");
    opt.value = s.name;
    opt.textContent = `${s.name} (${s.total})`;
    spSel.appendChild(opt);
  });

  const searchEl = document.getElementById("chatSearchInput");
  let timer = null;
  searchEl.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      STATE.chatQuery = searchEl.value.trim();
      renderChatView();
    }, 220);
  });
  searchEl.addEventListener("keydown", e => {
    if (e.key === "Enter") {
      STATE.chatQuery = searchEl.value.trim();
      renderChatView();
    }
  });

  document.getElementById("btnGlobalSearch").addEventListener("click", async () => {
    STATE.chatQuery = searchEl.value.trim();
    STATE.chatScopeAll = true;
    STATE.chatDate = "";
    document.getElementById("chatDateFilter").value = "";
    updateMonthStripActive();
    await renderChatView();
  });

  document.getElementById("chatDateFilter").addEventListener("change", e => {
    const val = e.target.value;
    STATE.chatDate = val;
    if (val) {
      STATE.chatScopeAll = false;
      STATE.chatMonth = val.slice(0, 7);
      updateMonthStripActive();
    }
    renderChatView();
  });

  spSel.addEventListener("change", e => {
    STATE.chatSpeaker = e.target.value;
    renderChatView();
  });

  document.getElementById("hideNoiseToggle").addEventListener("change", e => {
    STATE.chatHideNoise = e.target.checked;
    renderChatView();
  });

  document.querySelectorAll("#chatTypePills button").forEach(b => {
    b.addEventListener("click", () => {
      STATE.chatType = b.dataset.type;
      document.querySelectorAll("#chatTypePills button").forEach(x => x.classList.toggle("active", x === b));
      renderChatView();
    });
  });

  document.getElementById("toggleSortOrder").addEventListener("click", e => {
    STATE.chatSortAsc = !STATE.chatSortAsc;
    e.target.textContent = STATE.chatSortAsc ? "时间正序 ↑" : "时间倒序 ↓";
    renderChatView();
  });

  document.getElementById("scrollTopChat").addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  document.getElementById("chatResetBtn").addEventListener("click", () => {
    STATE.chatScopeAll = false;
    STATE.chatQuery = "";
    STATE.chatDate = "";
    STATE.chatSpeaker = "";
    STATE.chatType = "all";
    STATE.chatHideNoise = false;
    searchEl.value = "";
    document.getElementById("chatDateFilter").value = "";
    spSel.value = "";
    document.getElementById("hideNoiseToggle").checked = false;
    document.querySelectorAll("#chatTypePills button").forEach(x => x.classList.toggle("active", x.dataset.type === "all"));
    updateMonthStripActive();
    renderChatView();
  });

  document.getElementById("chatLoadMoreBtn").addEventListener("click", () => {
    STATE.chatPage++;
    paintChatMessages(true);
  });
}

function updateMonthStripActive() {
  document.querySelectorAll("#chatMonthStrip .m-btn").forEach(b => {
    b.classList.toggle("active", !STATE.chatScopeAll && b.dataset.month === STATE.chatMonth);
  });
}

async function jumpToChat({ month, date = "", speaker = "", query = "", targetMsgId = null, scopeAll = false }) {
  switchTab("chat");
  STATE.chatScopeAll = scopeAll;
  if (month) STATE.chatMonth = month;
  STATE.chatDate = date;
  STATE.chatSpeaker = speaker;
  STATE.chatQuery = query;
  STATE.chatType = "all";

  document.getElementById("chatDateFilter").value = date;
  document.getElementById("chatSearchInput").value = query;
  const spSel = document.getElementById("chatSpeakerFilter");
  if (speaker && !Array.from(spSel.options).some(o => o.value === speaker)) {
    const opt = document.createElement("option");
    opt.value = speaker;
    opt.textContent = speaker;
    spSel.appendChild(opt);
  }
  spSel.value = speaker;
  document.querySelectorAll("#chatTypePills button").forEach(x => x.classList.toggle("active", x.dataset.type === "all"));
  updateMonthStripActive();

  await renderChatView(targetMsgId);
}

async function renderChatView(targetMsgId = null) {
  const statusEl = document.getElementById("chatStatusText");
  const streamEl = document.getElementById("chatStream");
  statusEl.textContent = STATE.chatScopeAll ? "正在并行加载全年 12 个月 27,908 条消息…" : `正在加载 ${STATE.chatMonth} 消息…`;

  let source = [];
  if (STATE.chatScopeAll) {
    await ensureAllMonthsLoaded((d, tot) => {
      statusEl.textContent = `正在加载全年分片 (${d}/${tot})…`;
    });
    MONTHS_ORDER.forEach(m => { source = source.concat(STATE.monthCache[m] || []); });
  } else {
    source = await loadMonth(STATE.chatMonth);
  }

  const q = STATE.chatQuery.toLowerCase();
  const filtered = source.filter(m => {
    if (STATE.chatHideNoise && STATE.chatType === "all" && (m.type === "system" || m.type === "pat" || m.type === "transfer")) return false;
    if (STATE.chatDate && m.date !== STATE.chatDate) return false;
    if (STATE.chatSpeaker && m.sender !== STATE.chatSpeaker) return false;
    if (STATE.chatType !== "all") {
      if (STATE.chatType === "text" && m.type !== "text" && m.type !== "quote") return false;
      else if (STATE.chatType === "video" && m.type !== "video" && m.type !== "channel_video") return false;
      else if (STATE.chatType === "transfer" && m.type !== "transfer" && m.type !== "red_envelope") return false;
      else if (!["text", "video", "transfer"].includes(STATE.chatType) && m.type !== STATE.chatType) return false;
    }
    if (q) {
      const hay = [
        m.sender, m.text, m.date,
        m.quote?.text, m.quote?.sender,
        m.link?.title, m.link?.desc, m.link?.url,
        m.channel?.author, m.channel?.desc,
        m.merged?.desc
      ].filter(Boolean).join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (!STATE.chatSortAsc) filtered.reverse();
  STATE.chatFiltered = filtered;
  STATE.chatPage = 1;

  // If targeting a specific message id, ensure page covers it
  if (targetMsgId) {
    const idx = filtered.findIndex(x => x.id === targetMsgId);
    if (idx >= 0) {
      STATE.chatPage = Math.ceil((idx + 1) / STATE.chatPageSize);
    }
  }

  const scopeLbl = STATE.chatScopeAll ? "全年 (2026.01–12)" : STATE.chatMonth;
  statusEl.textContent = `${scopeLbl} · 共命中 ${fmtNum(filtered.length)} 条记录` +
    (STATE.chatDate ? ` · 日期 ${STATE.chatDate}` : "") +
    (STATE.chatSpeaker ? ` · 发言人 ${STATE.chatSpeaker}` : "");

  streamEl.innerHTML = "";
  paintChatMessages(false);

  if (targetMsgId) {
    setTimeout(() => {
      const el = document.getElementById(`msg-${targetMsgId}`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.classList.add("highlight-flash");
        setTimeout(() => el.classList.remove("highlight-flash"), 2500);
      }
    }, 80);
  }
}

function paintChatMessages(append) {
  const streamEl = document.getElementById("chatStream");
  const loadMoreWrap = document.getElementById("chatLoadMoreWrap");
  const list = STATE.chatFiltered;

  if (!list.length) {
    streamEl.innerHTML = `<div class="msg-card msg-system">当前筛选条件下暂无消息，试试点击「搜全年」或清空筛选。</div>`;
    loadMoreWrap.classList.add("hidden");
    return;
  }

  const startIdx = append ? (STATE.chatPage - 1) * STATE.chatPageSize : 0;
  const endIdx = Math.min(list.length, STATE.chatPage * STATE.chatPageSize);
  const frag = document.createDocumentFragment();
  let lastDate = append && startIdx > 0 ? list[startIdx - 1].date : "";

  for (let i = startIdx; i < endIdx; i++) {
    const m = list[i];
    if (m.date !== lastDate) {
      lastDate = m.date;
      const div = document.createElement("div");
      div.className = "day-divider";
      div.textContent = m.date;
      frag.appendChild(div);
    }
    frag.appendChild(buildMessageNode(m));
  }
  streamEl.appendChild(frag);

  if (endIdx < list.length) {
    loadMoreWrap.classList.remove("hidden");
    document.getElementById("chatLoadMoreBtn").textContent = `加载更多消息（已显示 ${endIdx} / ${fmtNum(list.length)}）`;
  } else {
    loadMoreWrap.classList.add("hidden");
  }
}

function buildMessageNode(m) {
  const art = document.createElement("article");
  art.id = `msg-${m.id}`;

  if (m.type === "system" || m.type === "pat") {
    art.className = "msg-card msg-system";
    art.innerHTML = `<span class="mono-meta" style="margin-right:8px;">${m.dt.slice(11, 16)}</span>${esc(m.text)}`;
    return art;
  }

  const isOwner = (m.sender || "").includes("夙愿");
  art.className = `msg-card ${isOwner ? "is-owner" : ""}`;
  const initial = (m.sender || "?").slice(0, 1);

  let bodyHtml = "";
  if (m.type === "quote" && m.quote) {
    bodyHtml += `
      <div class="msg-quote-box">
        <strong>回复 ${esc(m.quote.sender || "群成员")}：</strong>
        <span>${esc(m.quote.text)}</span>
      </div>
    `;
  }

  if (m.type === "text" || m.type === "quote" || m.type === "announcement" || m.type === "transfer" || m.type === "red_envelope" || m.type === "emoji" || m.type === "miniprogram") {
    bodyHtml += `<div class="msg-body">${linkifyAndHighlight(m.text, STATE.chatQuery)}</div>`;
  } else if (m.type === "image" && m.media) {
    bodyHtml += `
      <div class="msg-img-wrap">
        <img class="msg-img-thumb" src="${esc(m.media.thumb)}" data-full="${esc(m.media.full)}" loading="lazy" alt="聊天图片" />
      </div>
    `;
  } else if (m.type === "video") {
    if (m.media && m.media.available) {
      bodyHtml += `
        <video class="msg-video" controls preload="none" ${m.media.poster ? `poster="${esc(m.media.poster)}"` : ""}>
          <source src="${esc(m.media.full)}" type="video/mp4" />
        </video>
        <div class="mono-meta" style="margin-top:4px;">本地视频 · ${fmtBytes(m.media.size)}</div>
      `;
    } else {
      bodyHtml += `<div class="msg-body mono-meta">[群内视频记录 · 本地客户端未缓存该原文件]</div>`;
    }
  } else if (m.type === "voice") {
    if (m.media && m.media.available) {
      bodyHtml += `<audio controls preload="none" src="${esc(m.media.url)}" style="margin-top:6px;max-width:340px;"></audio>`;
    } else {
      bodyHtml += `<div class="msg-body mono-meta">[语音消息]</div>`;
    }
  } else if (m.type === "link" && m.link) {
    bodyHtml += `
      <a class="msg-link-card" href="${esc(m.link.url)}" target="_blank" rel="noopener noreferrer">
        <div class="msg-link-title">${esc(m.link.title || m.link.url)} ↗</div>
        ${m.link.desc ? `<div class="msg-link-desc">${esc(m.link.desc)}</div>` : ""}
        <div class="msg-link-meta">${esc(m.link.category)} · ${esc(m.link.domain)}</div>
      </a>
    `;
  } else if (m.type === "channel_video" && m.channel) {
    bodyHtml += `
      <div class="msg-link-card" style="cursor:default;">
        <div class="msg-link-title">微信视频号 · ${esc(m.channel.author || "创作者")}</div>
        <div class="msg-link-desc">${esc(m.channel.desc || "（无文案描述）")}</div>
        <div class="msg-link-meta">${m.channel.duration ? `时长 ${m.channel.duration} 秒` : "视频号动态卡片"}</div>
      </div>
    `;
  } else if (m.type === "file" && m.media) {
    bodyHtml += `
      <div class="msg-file-card">
        <div>
          <div class="msg-link-title">📎 ${esc(m.media.name)}</div>
          <div class="mono-meta">${esc((m.media.ext || "file").toUpperCase())} · ${fmtBytes(m.media.size)} ${m.media.available ? "· 已归档可下载" : "· 仅存索引记录"}</div>
        </div>
        ${m.media.available ? `<a class="btn-mini" href="${esc(m.media.url)}" target="_blank" rel="noopener">预览 / 下载</a>` : ""}
      </div>
    `;
  } else if (m.type === "merged" && m.merged) {
    const subs = (m.merged.items || []).map(it => `
      <div class="merged-item">
        <strong>${esc(it.sender)}</strong> <span class="mono-meta">${esc(it.time)}</span>
        <div>${esc(it.text)}</div>
        ${it.link_url ? `<a href="${esc(it.link_url)}" target="_blank" rel="noopener">${esc(it.link_title || it.link_url)} ↗</a>` : ""}
      </div>
    `).join("");
    bodyHtml += `
      <details class="msg-merged-details">
        <summary>🗂️ ${esc(m.merged.title)}（展开查看内部 ${m.merged.items?.length || 0} 条记录）</summary>
        <div class="merged-items">${subs || `<div class="mono-meta">${esc(m.merged.desc)}</div>`}</div>
      </details>
    `;
  } else {
    bodyHtml += `<div class="msg-body">${esc(m.text)}</div>`;
  }

  art.innerHTML = `
    <div class="msg-head">
      <div class="msg-sender-wrap">
        <span class="msg-avatar" style="background:${avatarColor(m.sender || "?")}">${esc(initial)}</span>
        <span class="msg-sender" title="点击筛选该成员全部消息">${esc(m.sender || "群成员")}</span>
        ${isOwner ? `<span class="owner-tag">群主</span>` : ""}
        ${m.type !== "text" ? `<span class="msg-type-tag">${typeLabel(m.type)}</span>` : ""}
      </div>
      <span class="mono-meta">#${m.id} · ${m.dt}</span>
    </div>
    ${bodyHtml}
  `;

  art.querySelector(".msg-sender")?.addEventListener("click", () => {
    STATE.chatSpeaker = m.sender;
    const spSel = document.getElementById("chatSpeakerFilter");
    if (!Array.from(spSel.options).some(o => o.value === m.sender)) {
      const opt = document.createElement("option");
      opt.value = m.sender;
      opt.textContent = m.sender;
      spSel.appendChild(opt);
    }
    spSel.value = m.sender;
    renderChatView();
  });

  const imgEl = art.querySelector(".msg-img-thumb");
  if (imgEl && m.media) {
    imgEl.addEventListener("click", () => {
      openLightbox([{
        id: m.id, month: m.date.slice(0, 7), dt: m.dt, sender: m.sender,
        full: m.media.full, thumb: m.media.thumb, context: ""
      }], 0);
    });
  }

  return art;
}

// ==================== RENDER TAB 4: LINKS DIRECTORY ====================
function initLinksTab() {
  const links = STATE.links;
  const catCounts = {};
  links.forEach(l => { catCounts[l.category] = (catCounts[l.category] || 0) + 1; });

  const pillsEl = document.getElementById("linksCategoryPills");
  const cats = [["ALL", links.length], ...Object.entries(catCounts).sort((a, b) => b[1] - a[1])];
  pillsEl.innerHTML = cats.map(([c, cnt]) => `
    <button class="filter-pill ${c === "ALL" ? "active" : ""}" data-cat="${esc(c)}">${c === "ALL" ? "全部" : esc(c)} (${cnt})</button>
  `).join("");
  pillsEl.querySelectorAll("button").forEach(b => {
    b.addEventListener("click", () => {
      STATE.linkCategory = b.dataset.cat;
      STATE.linkPage = 1;
      pillsEl.querySelectorAll("button").forEach(x => x.classList.toggle("active", x === b));
      renderLinksGrid();
    });
  });

  const mSel = document.getElementById("linksMonthFilter");
  MONTHS_ORDER.forEach(m => {
    const o = document.createElement("option");
    o.value = m;
    o.textContent = `${m} (${monthLabel(m)})`;
    mSel.appendChild(o);
  });
  mSel.addEventListener("change", () => { STATE.linkMonth = mSel.value; STATE.linkPage = 1; renderLinksGrid(); });

  const sSel = document.getElementById("linksSortFilter");
  sSel.addEventListener("change", () => { STATE.linkSort = sSel.value; STATE.linkPage = 1; renderLinksGrid(); });

  const inp = document.getElementById("linksSearchInput");
  inp.addEventListener("input", () => { STATE.linkQuery = inp.value.trim().toLowerCase(); STATE.linkPage = 1; renderLinksGrid(); });

  document.getElementById("linksLoadMoreBtn").addEventListener("click", () => { STATE.linkPage++; renderLinksGrid(); });
  renderLinksGrid();
}

function renderLinksGrid() {
  const q = STATE.linkQuery;
  let arr = STATE.links.filter(l => {
    if (STATE.linkCategory !== "ALL" && l.category !== STATE.linkCategory) return false;
    if (STATE.linkMonth && l.month !== STATE.linkMonth) return false;
    if (q) {
      const hay = `${l.title} ${l.desc} ${l.url} ${l.domain} ${l.sender}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (STATE.linkSort === "oldest") arr = [...arr].sort((a, b) => a.dt.localeCompare(b.dt));
  else if (STATE.linkSort === "popular") arr = [...arr].sort((a, b) => b.count - a.count || b.dt.localeCompare(a.dt));

  document.getElementById("linksStatusText").textContent = `共筛选出 ${fmtNum(arr.length)} 个唯一链接`;
  const limit = STATE.linkPage * 60;
  const slice = arr.slice(0, limit);

  const grid = document.getElementById("linksGrid");
  grid.innerHTML = slice.map(l => `
    <article class="link-card">
      <div>
        <div class="link-card-top">
          <span class="pill pill-accent">${esc(l.category)}</span>
          <span class="mono-meta">${esc(l.domain)}${l.count > 1 ? ` · 分享 ${l.count} 次` : ""}</span>
        </div>
        <a class="link-card-title" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer" style="display:block;margin-top:8px;">
          ${esc(l.title || l.url)} ↗
        </a>
        ${l.desc ? `<div class="link-card-desc" style="margin-top:6px;">${esc(l.desc)}</div>` : ""}
      </div>
      <div class="link-card-foot">
        <span>分享人：<strong>${esc(l.sender)}</strong> · ${esc(l.dt.slice(0, 10))}</span>
        <button class="btn-mini btn-jump-msg" data-month="${esc(l.month)}" data-id="${l.msg_id}">定位原对话</button>
      </div>
    </article>
  `).join("");

  grid.querySelectorAll(".btn-jump-msg").forEach(b => {
    b.addEventListener("click", () => jumpToChat({ month: b.dataset.month, targetMsgId: Number(b.dataset.id) }));
  });

  const lm = document.getElementById("linksLoadMoreWrap");
  if (limit < arr.length) {
    lm.classList.remove("hidden");
    document.getElementById("linksLoadMoreBtn").textContent = `加载更多（已显示 ${limit} / ${arr.length}）`;
  } else {
    lm.classList.add("hidden");
  }
}

// ==================== RENDER TAB 5: MEDIA VAULT ====================
function initMediaTab() {
  const g = STATE.gallery;
  document.getElementById("subCntImg").textContent = g.images.length;
  document.getElementById("subCntVid").textContent = g.videos.length;
  document.getElementById("subCntCh").textContent = g.channels.length;
  document.getElementById("subCntFile").textContent = g.files.length;
  document.getElementById("subCntVoice").textContent = g.voices.length;

  document.querySelectorAll("#mediaSubtabs .subtab").forEach(b => {
    b.addEventListener("click", () => switchMediaSub(b.dataset.sub));
  });

  // Image filters
  const imM = document.getElementById("imgMonthFilter");
  MONTHS_ORDER.forEach(m => {
    const o = document.createElement("option");
    o.value = m; o.textContent = `${m} (${monthLabel(m)})`;
    imM.appendChild(o);
  });
  imM.addEventListener("change", () => { STATE.imgMonth = imM.value; STATE.imgPage = 1; renderImageGallery(); });

  const spCounts = {};
  g.images.forEach(i => { spCounts[i.sender] = (spCounts[i.sender] || 0) + 1; });
  const imS = document.getElementById("imgSpeakerFilter");
  Object.entries(spCounts).sort((a, b) => b[1] - a[1]).slice(0, 60).forEach(([name, c]) => {
    const o = document.createElement("option");
    o.value = name; o.textContent = `${name} (${c}张)`;
    imS.appendChild(o);
  });
  imS.addEventListener("change", () => { STATE.imgSpeaker = imS.value; STATE.imgPage = 1; renderImageGallery(); });

  document.getElementById("imgSearchInput").addEventListener("input", e => {
    STATE.imgQuery = e.target.value.trim().toLowerCase();
    STATE.imgPage = 1;
    renderImageGallery();
  });

  document.getElementById("imgLoadMoreBtn").addEventListener("click", () => {
    STATE.imgPage++;
    renderImageGallery();
  });

  renderImageGallery();
  renderVideosPanel();
  renderChannelsPanel();
  renderFilesPanel();
  renderVoicesPanel();
}

function switchMediaSub(sub) {
  STATE.mediaSub = sub;
  document.querySelectorAll("#mediaSubtabs .subtab").forEach(b => b.classList.toggle("active", b.dataset.sub === sub));
  document.querySelectorAll(".media-panel").forEach(p => p.classList.toggle("hidden", p.id !== `media-${sub}`));
}

function renderImageGallery() {
  const q = STATE.imgQuery;
  const arr = STATE.gallery.images.filter(i => {
    if (STATE.imgMonth && i.month !== STATE.imgMonth) return false;
    if (STATE.imgSpeaker && i.sender !== STATE.imgSpeaker) return false;
    if (q) {
      const hay = `${i.sender} ${i.dt} ${i.context || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  STATE.imgFiltered = arr;
  document.getElementById("imgStatusText").textContent = `共 ${fmtNum(arr.length)} 张图片（点击任意图片全屏预览与定位上下文）`;

  const limit = STATE.imgPage * 60;
  const slice = arr.slice(0, limit);
  const grid = document.getElementById("photoGrid");
  grid.innerHTML = slice.map((img, idx) => `
    <div class="photo-tile" data-idx="${idx}">
      <img class="photo-tile-img" src="${esc(img.thumb)}" loading="lazy" alt="${esc(img.sender)}分享的图片" />
      <div class="photo-tile-meta">
        <span class="photo-tile-sender">${esc(img.sender)}</span>
        <span class="mono-meta" style="font-size:11px;">${esc(img.dt.slice(0, 16))}</span>
        ${img.context ? `<span class="photo-tile-ctx">${esc(img.context)}</span>` : ""}
      </div>
    </div>
  `).join("");

  grid.querySelectorAll(".photo-tile").forEach(tile => {
    tile.addEventListener("click", () => {
      openLightbox(STATE.imgFiltered, Number(tile.dataset.idx));
    });
  });

  const lm = document.getElementById("imgLoadMoreWrap");
  if (limit < arr.length) {
    lm.classList.remove("hidden");
    document.getElementById("imgLoadMoreBtn").textContent = `加载更多图片（已显示 ${limit} / ${fmtNum(arr.length)}）`;
  } else {
    lm.classList.add("hidden");
  }
}

function renderVideosPanel() {
  const vids = [...STATE.gallery.videos].sort((a, b) => (b.available ? 1 : 0) - (a.available ? 1 : 0) || b.dt.localeCompare(a.dt));
  const grid = document.getElementById("videoGrid");
  grid.innerHTML = vids.map(v => `
    <article class="video-card">
      ${v.available ? `
        <video controls preload="none" ${v.poster ? `poster="${esc(v.poster)}"` : ""}>
          <source src="${esc(v.full)}" type="video/mp4" />
        </video>
      ` : `
        <div class="video-placeholder">
          <span>🎬 视频索引记录</span>
          <span class="mono-meta">本机微信未缓存该视频原文件</span>
        </div>
      `}
      <div class="video-card-body">
        <div class="arc-top">
          <strong>${esc(v.sender || "群成员")}</strong>
          <span class="pill ${v.available ? "pill-green" : "pill-neutral"}">${v.available ? `可在线播放 · ${fmtBytes(v.size)}` : "仅元数据"}</span>
        </div>
        <span class="mono-meta">${esc(v.dt)}</span>
        ${v.context ? `<p class="radar-note">${esc(v.context)}</p>` : ""}
        <div>
          <button class="btn-mini btn-jump-msg" data-month="${esc(v.month)}" data-id="${v.id}">定位原对话 →</button>
        </div>
      </div>
    </article>
  `).join("");
  grid.querySelectorAll(".btn-jump-msg").forEach(b => {
    b.addEventListener("click", () => jumpToChat({ month: b.dataset.month, targetMsgId: Number(b.dataset.id) }));
  });
}

function renderChannelsPanel() {
  const grid = document.getElementById("channelGrid");
  grid.innerHTML = STATE.gallery.channels.map(c => `
    <article class="link-card">
      <div>
        <div class="link-card-top">
          <span class="pill pill-green">微信视频号</span>
          <span class="mono-meta">${c.duration ? `时长 ${c.duration}s` : c.dt.slice(0, 10)}</span>
        </div>
        <div class="link-card-title" style="margin-top:8px;">${esc(c.author || "视频号创作者")}</div>
        <div class="link-card-desc" style="margin-top:6px;">${esc(c.desc || "（无描述）")}</div>
      </div>
      <div class="link-card-foot">
        <span>分享人：<strong>${esc(c.sender)}</strong> · ${esc(c.dt.slice(0, 10))}</span>
        <button class="btn-mini btn-jump-msg" data-month="${esc(c.month)}" data-id="${c.id}">定位原对话</button>
      </div>
    </article>
  `).join("");
  grid.querySelectorAll(".btn-jump-msg").forEach(b => {
    b.addEventListener("click", () => jumpToChat({ month: b.dataset.month, targetMsgId: Number(b.dataset.id) }));
  });
}

function renderFilesPanel() {
  const files = [...STATE.gallery.files].sort((a, b) => (b.available ? 1 : 0) - (a.available ? 1 : 0) || b.dt.localeCompare(a.dt));
  const grid = document.getElementById("filesGrid");
  grid.innerHTML = files.map(f => `
    <article class="file-tile">
      <div>
        <div class="arc-top">
          <span class="pill ${f.available ? "pill-green" : "pill-neutral"}">${esc((f.ext || "FILE").toUpperCase())}</span>
          <span class="mono-meta">${fmtBytes(f.size)}</span>
        </div>
        <div class="link-card-title" style="margin-top:8px;">${esc(f.name)}</div>
      </div>
      <div class="link-card-foot">
        <span>${esc(f.sender)} · ${esc(f.dt.slice(0, 10))}</span>
        <div style="display:flex;gap:6px;">
          ${f.available ? `<a class="btn-mini" href="${esc(f.url)}" target="_blank" rel="noopener">预览/下载</a>` : ""}
          <button class="btn-mini btn-jump-msg" data-month="${esc(f.month)}" data-id="${f.id}">原对话</button>
        </div>
      </div>
    </article>
  `).join("");
  grid.querySelectorAll(".btn-jump-msg").forEach(b => {
    b.addEventListener("click", () => jumpToChat({ month: b.dataset.month, targetMsgId: Number(b.dataset.id) }));
  });
}

function renderVoicesPanel() {
  const grid = document.getElementById("voicesGrid");
  grid.innerHTML = STATE.gallery.voices.map(v => `
    <article class="file-tile">
      <div class="arc-top">
        <strong>${esc(v.sender)}</strong>
        <span class="mono-meta">${esc(v.dt)}</span>
      </div>
      <audio controls preload="none" src="${esc(v.url)}" style="width:100%;"></audio>
      <div>
        <button class="btn-mini btn-jump-msg" data-month="${esc(v.month)}" data-id="${v.id}">定位原对话 →</button>
      </div>
    </article>
  `).join("");
  grid.querySelectorAll(".btn-jump-msg").forEach(b => {
    b.addEventListener("click", () => jumpToChat({ month: b.dataset.month, targetMsgId: Number(b.dataset.id) }));
  });
}

// ==================== RENDER TAB 6: COMMUNITY ====================
function renderCommunity() {
  document.getElementById("awardsGrid").innerHTML = (STATE.insights.community_awards || []).map(a => `
    <article class="award-card">
      <span class="award-badge">★ ${esc(a.award)}</span>
      <div class="award-name">${esc(a.recipient)}</div>
      <div class="award-stat">${esc(a.stat)}</div>
      <p class="award-reason">${esc(a.reason)}</p>
    </article>
  `).join("");

  const speakers = STATE.meta.top_speakers || [];
  const maxTot = Math.max(1, speakers[0]?.total || 1);
  const rows = speakers.map((s, idx) => {
    const wTot = Math.max(4, Math.round((s.total / maxTot) * 100));
    const pText = Math.round(((s.text + s.quote) / Math.max(1, s.total)) * 100);
    const pImg = Math.round((s.image / Math.max(1, s.total)) * 100);
    const pLink = Math.max(0, 100 - pText - pImg);
    return `
      <tr>
        <td class="lb-rank">${String(idx + 1).padStart(2, "0")}</td>
        <td><button class="lb-speaker-btn" data-speaker="${esc(s.name)}">${esc(s.name)}</button></td>
        <td class="mono-meta" style="font-weight:600;color:var(--ink);">${fmtNum(s.total)}</td>
        <td class="mono-meta">${fmtNum(s.text + s.quote)}</td>
        <td class="mono-meta">${fmtNum(s.image)}</td>
        <td class="mono-meta">${fmtNum(s.link)}</td>
        <td class="mono-meta">${fmtNum(s.file + s.video)}</td>
        <td style="width:200px;">
          <div class="stack-bar" style="width:${wTot}%" title="文本/引用 ${pText}% · 图片 ${pImg}% · 其他 ${pLink}%">
            <span style="width:${pText}%;background:var(--accent)"></span>
            <span style="width:${pImg}%;background:var(--accent-2)"></span>
            <span style="width:${pLink}%;background:var(--gold)"></span>
          </div>
        </td>
      </tr>
    `;
  }).join("");

  const wrap = document.getElementById("leaderboardWrap");
  wrap.innerHTML = `
    <table class="lb-table">
      <thead>
        <tr>
          <th>#</th><th>成员昵称</th><th>总消息</th><th>文本/引用</th><th>图片</th><th>链接</th><th>视频/文件</th><th>活跃占比</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  `;
  wrap.querySelectorAll(".lb-speaker-btn").forEach(b => {
    b.addEventListener("click", () => jumpToChat({ speaker: b.dataset.speaker, scopeAll: true }));
  });
}

// ==================== LIGHTBOX ====================
function openLightbox(list, index) {
  STATE.lbList = list;
  STATE.lbIndex = index;
  document.getElementById("lightbox").classList.remove("hidden");
  document.body.style.overflow = "hidden";
  renderLightboxCurrent();
}

function closeLightbox() {
  document.getElementById("lightbox").classList.add("hidden");
  document.body.style.overflow = "";
}

function renderLightboxCurrent() {
  const item = STATE.lbList[STATE.lbIndex];
  if (!item) return;
  document.getElementById("lbImg").src = item.full;
  document.getElementById("lbSender").textContent = item.sender || "群成员";
  document.getElementById("lbTime").textContent = item.dt || "";
  document.getElementById("lbCounter").textContent = `${STATE.lbIndex + 1} / ${STATE.lbList.length}`;
  document.getElementById("lbContext").textContent = item.context || "";
  document.getElementById("lbOpenRaw").href = item.full;
  document.getElementById("lbPrev").style.visibility = STATE.lbList.length > 1 ? "visible" : "hidden";
  document.getElementById("lbNext").style.visibility = STATE.lbList.length > 1 ? "visible" : "hidden";
}

function initLightbox() {
  document.getElementById("lbClose").addEventListener("click", closeLightbox);
  document.getElementById("lightbox").addEventListener("click", e => {
    if (e.target.id === "lightbox") closeLightbox();
  });
  document.getElementById("lbPrev").addEventListener("click", () => {
    STATE.lbIndex = (STATE.lbIndex - 1 + STATE.lbList.length) % STATE.lbList.length;
    renderLightboxCurrent();
  });
  document.getElementById("lbNext").addEventListener("click", () => {
    STATE.lbIndex = (STATE.lbIndex + 1) % STATE.lbList.length;
    renderLightboxCurrent();
  });
  document.getElementById("lbJumpChat").addEventListener("click", () => {
    const item = STATE.lbList[STATE.lbIndex];
    closeLightbox();
    if (item) jumpToChat({ month: item.month, targetMsgId: item.id });
  });
}

// ==================== GLOBAL QUICK SEARCH MODAL ====================
function initQuickSearch() {
  const modal = document.getElementById("searchModal");
  const inp = document.getElementById("modalSearchInput");
  const resEl = document.getElementById("modalSearchResults");
  const hintEl = document.getElementById("modalSearchHint");

  const open = () => {
    modal.classList.remove("hidden");
    inp.focus();
    inp.select();
  };
  const close = () => modal.classList.add("hidden");

  document.getElementById("openQuickSearch").addEventListener("click", open);
  document.getElementById("closeSearchModal").addEventListener("click", close);
  modal.addEventListener("click", e => { if (e.target === modal) close(); });

  document.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      if (!document.getElementById("lightbox").classList.contains("hidden")) closeLightbox();
      else close();
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault(); open();
    } else if (e.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) {
      e.preventDefault(); open();
    } else if (!document.getElementById("lightbox").classList.contains("hidden")) {
      if (e.key === "ArrowLeft") { STATE.lbIndex = (STATE.lbIndex - 1 + STATE.lbList.length) % STATE.lbList.length; renderLightboxCurrent(); }
      if (e.key === "ArrowRight") { STATE.lbIndex = (STATE.lbIndex + 1) % STATE.lbList.length; renderLightboxCurrent(); }
    }
  });

  inp.addEventListener("keydown", async e => {
    if (e.key !== "Enter") return;
    const q = inp.value.trim();
    if (!q) return;
    hintEl.textContent = "正在检索全年 27,908 条聊天记录与 510 个链接…";
    resEl.innerHTML = "";
    await ensureAllMonthsLoaded();

    const ql = q.toLowerCase();
    const hits = [];
    for (const m of MONTHS_ORDER) {
      for (const msg of (STATE.monthCache[m] || [])) {
        const hay = `${msg.sender} ${msg.text} ${msg.link?.title || ""} ${msg.link?.url || ""}`.toLowerCase();
        if (hay.includes(ql)) {
          hits.push({ month: m, msg });
          if (hits.length >= 60) break;
        }
      }
      if (hits.length >= 60) break;
    }

    hintEl.innerHTML = `找到前 ${hits.length} 条预览命中 · <button class="btn-mini" id="smOpenAllInChat">在全量聊天记录中查看全部匹配 →</button>`;
    document.getElementById("smOpenAllInChat").addEventListener("click", () => {
      close();
      jumpToChat({ query: q, scopeAll: true });
    });

    resEl.innerHTML = hits.map(h => `
      <div class="sm-item" data-month="${h.month}" data-id="${h.msg.id}">
        <div class="arc-top">
          <strong>${esc(h.msg.sender || "系统")}</strong>
          <span class="mono-meta">${esc(h.msg.dt)}</span>
        </div>
        <div style="font-size:13px;color:var(--ink-soft);">${linkifyAndHighlight((h.msg.text || h.msg.link?.title || "").slice(0, 140), q)}</div>
      </div>
    `).join("") || `<div style="padding:20px;text-align:center;color:var(--ink-muted);">未找到包含「${esc(q)}」的记录</div>`;

    resEl.querySelectorAll(".sm-item").forEach(item => {
      item.addEventListener("click", () => {
        close();
        jumpToChat({ month: item.dataset.month, targetMsgId: Number(item.dataset.id) });
      });
    });
  });
}

// ==================== BOOTSTRAP ====================
async function boot() {
  initTheme();
  initLightbox();
  initQuickSearch();

  document.getElementById("brandHome").addEventListener("click", () => switchTab("overview"));
  document.querySelectorAll("#navTabs .nav-tab").forEach(b => {
    b.addEventListener("click", () => switchTab(b.dataset.tab));
  });

  try {
    const [meta, insights, links, gallery] = await Promise.all([
      fetchJSON("data/meta.json"),
      fetchJSON("data/insights.json"),
      fetchJSON("data/links.json"),
      fetchJSON("data/gallery.json"),
    ]);
    STATE.meta = meta;
    STATE.insights = insights;
    STATE.links = links;
    STATE.gallery = gallery;

    document.getElementById("badgeTotal").textContent = (meta.totals.messages / 1000).toFixed(1) + "k";
    document.getElementById("badgeLinks").textContent = meta.totals.links_unique;
    document.getElementById("badgeMedia").textContent = ((meta.totals.images + meta.totals.videos_total + meta.totals.files_total) / 1000).toFixed(1) + "k";

    renderOverview();
    renderKnowledge();
    initChatControls();
    initLinksTab();
    initMediaTab();
    renderCommunity();

    document.getElementById("bootLoader").classList.add("hidden");
    document.getElementById("tab-overview").classList.remove("hidden");
  } catch (err) {
    document.getElementById("bootLoader").innerHTML = `<p style="color:var(--accent);">加载档案数据失败：${esc(err.message)}</p>`;
  }
}

boot();
