// app.js — Main Dashboard Logic Controller
import { auth, db } from './firebase-config.js';
import {
  onAuthStateChanged, signOut,
} from "https://www.gstatic.com/firebasejs/10.11.1/firebase-auth.js";
import {
  collection, doc, addDoc, updateDoc, deleteDoc,
  onSnapshot, query, orderBy, where,
  serverTimestamp, getDocs,
} from "https://www.gstatic.com/firebasejs/10.11.1/firebase-firestore.js";

// ── Apply saved theme ─────────────────────────────────────────
(function() {
  const t = localStorage.getItem('miq-theme') || 'dark';
  document.documentElement.setAttribute('data-theme', t);
})();

// ── State ─────────────────────────────────────────────────────
let allTickets  = [];
let allAssets   = [];
let technicianList = [];
let activeFilter   = 'all';
let currentTicketId = null;
let unsubTickets = null;
let unsubAssets  = null;

// ── Auth Guard ────────────────────────────────────────────────
onAuthStateChanged(auth, async (user) => {
  const guard = document.getElementById('authGuard');
  if (!user) {
    window.location.href = 'index.html';
    return;
  }
  // Show dashboard
  document.getElementById('appShell').style.display = '';
  guard.classList.add('hide');
  setTimeout(() => guard.style.display = 'none', 600);

  // Populate user info
  const name  = user.displayName || user.email.split('@')[0];
  const initials = name.split(' ').map(w => w[0]).join('').substring(0, 2).toUpperCase();
  document.getElementById('userName').textContent   = name;
  document.getElementById('userAvatar').textContent = initials;

  // Attempt to load role from Firestore users collection
  try {
    const userSnap = await getDocs(query(collection(db, 'users'), where('uid', '==', user.uid)));
    if (!userSnap.empty) {
      document.getElementById('userRole').textContent = userSnap.docs[0].data().role || 'Admin';
    } else {
      document.getElementById('userRole').textContent = 'Admin';
    }
  } catch { document.getElementById('userRole').textContent = 'Admin'; }

  // Load technician list for assignment selects
  loadTechnicianList();
  // Subscribe to live data
  subscribeToTickets();
  subscribeToAssets();
});

// ── Logout ───────────────────────────────────────────────────
window.handleLogout = async function() {
  try {
    if (unsubTickets) unsubTickets();
    if (unsubAssets)  unsubAssets();
    await signOut(auth);
    window.location.href = 'index.html';
  } catch(e) {
    toast('error', 'Logout failed', e.message);
  }
};

// ── Toast ─────────────────────────────────────────────────────
function toast(type, title, msg) {
  const icons = {
    success: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="toast-icon"><polyline points="20 6 9 17 4 12"/></svg>`,
    error:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="toast-icon"><circle cx="12" cy="12" r="10"/><path d="M15 9l-6 6M9 9l6 6"/></svg>`,
    info:    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="toast-icon"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`,
    warn:    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="toast-icon"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
  };
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.innerHTML = `
    ${icons[type] || icons.info}
    <div class="toast-content">
      <span class="toast-title">${title}</span>
      <span class="toast-msg">${msg || ''}</span>
    </div>
    <button class="toast-close" onclick="this.parentElement.remove()">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:14px;height:14px">
        <path d="M18 6 6 18M6 6l12 12"/>
      </svg>
    </button>`;
  document.getElementById('toastContainer').appendChild(el);
  setTimeout(() => { el.classList.add('leaving'); setTimeout(() => el.remove(), 300); }, 5500);
}

// ── Helpers ───────────────────────────────────────────────────
function esc(s) {
  return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function fmtDate(ts) {
  if (!ts) return '—';
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function fmtDateTime(ts) {
  if (!ts) return '—';
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function statusBadgeClass(s) {
  return { 'Reported': 'badge-reported', 'In Progress': 'badge-inprogress', 'Resolved': 'badge-resolved' }[s] || 'badge-reported';
}

function urgencyBadgeClass(u) {
  return { 'Low': 'badge-low', 'Medium': 'badge-medium', 'High': 'badge-high' }[u] || 'badge-low';
}

// ── Navigation ────────────────────────────────────────────────
const pageLabels = {
  overview: ['Overview',          'Dashboard'],
  tickets:  ['Issue Triage',      'Maintenance Tickets'],
  assets:   ['Asset Registry',    'Assets'],
  ai:       ['AI Recommendations','Preventive Analysis'],
};

window.switchPage = function(btn) {
  const pageId = btn.dataset.page;
  switchPageById(pageId);
  closeSidebar();
};

window.switchPageById = function(pageId) {
  document.querySelectorAll('.nav-item').forEach(n => {
    n.classList.toggle('active', n.dataset.page === pageId);
  });
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.getElementById(`page-${pageId}`)?.classList.add('active');

  const labels = pageLabels[pageId] || ['MaintainIQ', ''];
  document.getElementById('topbarTitle').textContent = labels[0];
  document.getElementById('topbarSub').textContent   = labels[1];

  const isTickets = pageId === 'tickets';
  const isAssets  = pageId === 'assets';
  const actionBtn = document.getElementById('topbarActionBtn');
  document.getElementById('topbarActionLabel').textContent = isAssets ? 'Add Asset' : isTickets ? '' : 'Add Asset';
  actionBtn.style.display = (isAssets || pageId === 'overview') ? '' : 'none';

  if (pageId === 'ai') renderAIPage();
};

// ── Sidebar (mobile) ──────────────────────────────────────────
window.toggleSidebar = function() {
  document.getElementById('sidebar').classList.toggle('open');
  document.getElementById('sidebarOverlay').classList.toggle('open');
};

window.closeSidebar = function() {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('sidebarOverlay').classList.remove('open');
};

// ── Theme ──────────────────────────────────────────────────────
window.toggleTheme = function() {
  const html = document.documentElement;
  const next = html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  html.setAttribute('data-theme', next);
  localStorage.setItem('miq-theme', next);
  const icon = document.getElementById('themeNavIcon');
  if (next === 'light') {
    icon.innerHTML = `<circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/>`;
  } else {
    icon.innerHTML = `<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>`;
  }
};

// ── Modal helpers ──────────────────────────────────────────────
window.openModal = function(id) {
  document.getElementById(id).classList.add('open');
  document.body.style.overflow = 'hidden';
};

window.closeModal = function(id) {
  document.getElementById(id).classList.remove('open');
  document.body.style.overflow = '';
};

// close on overlay click
document.querySelectorAll('.modal-overlay').forEach(overlay => {
  overlay.addEventListener('click', e => {
    if (e.target === overlay) closeModal(overlay.id);
  });
});

// ── Load Technician List ──────────────────────────────────────
async function loadTechnicianList() {
  try {
    const snap = await getDocs(collection(db, 'users'));
    technicianList = [];
    snap.forEach(d => technicianList.push({ id: d.id, ...d.data() }));
  } catch { technicianList = []; }
}

// ── Live Ticket Subscription ──────────────────────────────────
function subscribeToTickets() {
  const q = query(collection(db, 'tickets'), orderBy('reportedAt', 'desc'));
  unsubTickets = onSnapshot(q, snap => {
    allTickets = [];
    snap.forEach(d => allTickets.push({ id: d.id, ...d.data() }));
    updateTicketStats();
    renderTickets();
    renderOverviewRecent();
    renderAIBadge();
    if (document.getElementById('page-ai').classList.contains('active')) renderAIPage();
  }, err => {
    toast('error', 'Sync Error', 'Could not load tickets: ' + err.message);
  });
}

// ── Live Asset Subscription ───────────────────────────────────
function subscribeToAssets() {
  const q = query(collection(db, 'assets'), orderBy('createdAt', 'desc'));
  unsubAssets = onSnapshot(q, snap => {
    allAssets = [];
    snap.forEach(d => allAssets.push({ id: d.id, ...d.data() }));
    document.getElementById('statTotalAssets').textContent = allAssets.length;
    renderAssetsTable();
    renderAssetHealth();
  }, err => {
    toast('error', 'Sync Error', 'Could not load assets: ' + err.message);
  });
}

// ── Stats Update ──────────────────────────────────────────────
function updateTicketStats() {
  const open       = allTickets.filter(t => t.status !== 'Resolved').length;
  const inProgress = allTickets.filter(t => t.status === 'In Progress').length;
  const resolved   = allTickets.filter(t => t.status === 'Resolved').length;
  const highP      = allTickets.filter(t => t.urgency === 'High' && t.status !== 'Resolved').length;

  document.getElementById('statOpenTickets').textContent = open;
  document.getElementById('statInProgress').textContent  = inProgress;
  document.getElementById('statResolved').textContent    = resolved;
  document.getElementById('statHighPriority').textContent = highP;
  document.getElementById('openBadge').textContent = open;
  document.getElementById('openBadge').style.display = open > 0 ? '' : 'none';
}

// ── Render Tickets ────────────────────────────────────────────
function getFilteredTickets() {
  const search = (document.getElementById('ticketSearch')?.value || '').toLowerCase();
  return allTickets.filter(t => {
    const matchFilter = activeFilter === 'all' ? true
      : activeFilter === 'High' ? t.urgency === 'High'
      : t.status === activeFilter;
    const matchSearch = !search ||
      t.title?.toLowerCase().includes(search) ||
      t.description?.toLowerCase().includes(search) ||
      t.assetName?.toLowerCase().includes(search) ||
      t.reportedBy?.toLowerCase().includes(search);
    return matchFilter && matchSearch;
  });
}

window.filterTickets = function() { renderTickets(); };

window.applyTicketFilter = function(btn) {
  document.querySelectorAll('.filter-chip').forEach(c => c.classList.remove('active'));
  btn.classList.add('active');
  activeFilter = btn.dataset.filter;
  renderTickets();
};

window.onGlobalSearch = function(val) {
  if (val) switchPageById('tickets');
  const el = document.getElementById('ticketSearch');
  if (el) el.value = val;
  renderTickets();
};

function renderTickets() {
  const grid  = document.getElementById('ticketGrid');
  const empty = document.getElementById('ticketEmpty');
  const tickets = getFilteredTickets();

  if (!tickets.length) {
    grid.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }
  empty.classList.add('hidden');

  grid.innerHTML = tickets.map(t => `
    <div class="ticket-card" id="tc-${t.id}">
      <div class="ticket-card-header">
        <div>
          <div class="ticket-id-tag">#${t.id.substring(0,8).toUpperCase()}</div>
          <div class="ticket-card-title" style="margin-top:6px">${esc(t.title)}</div>
        </div>
        <span class="badge ${urgencyBadgeClass(t.urgency)}">${t.urgency || 'Low'}</span>
      </div>
      <div class="ticket-card-meta">
        <span>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:12px;height:12px;display:inline;vertical-align:-1px">
            <rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>
          </svg>
          ${esc(t.assetName || 'Unknown Asset')}
        </span>
        <span>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:12px;height:12px;display:inline;vertical-align:-1px">
            <rect x="3" y="4" width="18" height="18" rx="2"/><line x1="3" y1="10" x2="21" y2="10"/>
          </svg>
          ${fmtDate(t.reportedAt)}
        </span>
        ${t.assignedTo ? `<span style="color:var(--accent)">→ ${esc(t.assignedTo)}</span>` : ''}
      </div>
      <p class="ticket-card-desc">${esc(t.description || '')}</p>
      <div class="ticket-card-footer">
        <span class="badge ${statusBadgeClass(t.status)}">${t.status}</span>
        <div class="ticket-actions">
          <button class="btn btn-secondary btn-icon sm" title="View & Edit" onclick="openTicketModal('${t.id}')">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:14px;height:14px">
              <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
              <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
            </svg>
          </button>
          <button class="btn btn-danger btn-icon sm" title="Delete" onclick="confirmDeleteTicket('${t.id}', '${esc(t.title)}')">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:14px;height:14px">
              <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
            </svg>
          </button>
        </div>
      </div>
    </div>`).join('');
}

// ── Ticket Modal (view & edit) ────────────────────────────────
window.openTicketModal = function(ticketId) {
  const t = allTickets.find(x => x.id === ticketId);
  if (!t) return;
  currentTicketId = ticketId;

  document.getElementById('ticketModalTitle').textContent = t.title;
  document.getElementById('ticketModalId').textContent    = '#' + ticketId.substring(0, 8).toUpperCase();

  const techOptions = ['', ...technicianList.map(u => u.name || u.email)].map(name =>
    `<option value="${esc(name)}" ${t.assignedTo === name ? 'selected' : ''}>${name || 'Unassigned'}</option>`
  ).join('');

  const statusSteps = ['Reported', 'In Progress', 'Resolved'];
  const stepIdx     = statusSteps.indexOf(t.status);

  document.getElementById('ticketModalBody').innerHTML = `
    <div class="status-steps" style="margin-bottom:var(--sp-5)">
      ${statusSteps.map((s, i) => `
        <div class="status-step ${i < stepIdx ? 'done' : ''} ${i === stepIdx ? 'active' : ''}">
          <div class="step-dot">${i < stepIdx ? '✓' : i + 1}</div>
          <div class="step-label">${s}</div>
        </div>`).join('')}
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:var(--sp-4);margin-bottom:var(--sp-4)">
      <div>
        <div class="form-label">Asset</div>
        <div style="font-size:var(--fs-sm);font-weight:var(--fw-medium)">${esc(t.assetName || '—')}</div>
      </div>
      <div>
        <div class="form-label">Reported By</div>
        <div style="font-size:var(--fs-sm);font-weight:var(--fw-medium)">${esc(t.reportedBy || 'Anonymous')}</div>
      </div>
      <div>
        <div class="form-label">Reported Date</div>
        <div style="font-size:var(--fs-sm)">${fmtDateTime(t.reportedAt)}</div>
      </div>
      <div>
        <div class="form-label">Priority</div>
        <span class="badge ${urgencyBadgeClass(t.urgency)}">${t.urgency || 'Low'}</span>
      </div>
    </div>

    <div class="form-group">
      <label class="form-label">Description</label>
      <div style="font-size:var(--fs-sm);color:var(--text-secondary);line-height:1.6;padding:var(--sp-3);background:var(--bg-elevated);border-radius:var(--r-md);border:1px solid var(--border)">${esc(t.description || '—')}</div>
    </div>

    <hr class="divider" />

    <div class="form-group">
      <label class="form-label" for="tStatus">Update Status</label>
      <div class="pill-select" id="statusPillSelect">
        ${statusSteps.map(s => `
          <button type="button" class="pill-option ${t.status === s ? 'selected-' + s.replace(' ', '.') : ''}"
            data-status="${s}" onclick="selectStatusPill(this)">${s}</button>`).join('')}
      </div>
    </div>

    <div class="form-group">
      <label class="form-label" for="tAssign">Assign To Technician</label>
      <select class="form-control" id="tAssign">${techOptions}</select>
    </div>

    <div class="form-group">
      <label class="form-label" for="tEvidence">Completion Notes / Evidence</label>
      <textarea class="form-control" id="tEvidence" rows="3" placeholder="Describe work performed, parts replaced, etc.">${esc(t.evidence || '')}</textarea>
    </div>

    <div class="form-group">
      <label class="form-label" for="tImageUrl">Evidence Image URL</label>
      <input class="form-control" type="url" id="tImageUrl" value="${esc(t.imageUrl || '')}" placeholder="https://example.com/photo.jpg" oninput="previewImage(this.value)" />
      ${t.imageUrl
        ? `<img src="${esc(t.imageUrl)}" alt="Evidence" class="evidence-img" id="evidenceImgPreview" onerror="this.style.display='none'" />`
        : `<div class="img-placeholder" id="evidenceImgPreview" style="display:none">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" style="width:24px;height:24px"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
            Image preview
           </div>`}
    </div>
  `;

  document.getElementById('saveTicketBtn').onclick = () => saveTicketChanges(ticketId);
  openModal('ticketModal');
};

window.selectStatusPill = function(btn) {
  document.querySelectorAll('#statusPillSelect .pill-option').forEach(p => {
    p.className = 'pill-option';
  });
  const s = btn.dataset.status;
  btn.classList.add('selected-' + s.replace(' ', '.'));
};

window.previewImage = function(url) {
  const preview = document.getElementById('evidenceImgPreview');
  if (!preview) return;
  if (url) {
    preview.src = url;
    preview.style.display = '';
    preview.tagName === 'DIV' && (preview.outerHTML = `<img src="${esc(url)}" alt="Evidence" class="evidence-img" id="evidenceImgPreview" onerror="this.style.display='none'" />`);
  } else {
    preview.style.display = 'none';
  }
};

async function saveTicketChanges(ticketId) {
  const selectedPill = document.querySelector('#statusPillSelect .pill-option[class*="selected"]');
  const newStatus   = selectedPill ? selectedPill.dataset.status : allTickets.find(t => t.id === ticketId)?.status;
  const assignedTo  = document.getElementById('tAssign').value;
  const evidence    = document.getElementById('tEvidence').value.trim();
  const imageUrl    = document.getElementById('tImageUrl').value.trim();

  const saveBtn = document.getElementById('saveTicketBtn');
  saveBtn.disabled = true;
  saveBtn.textContent = 'Saving…';

  try {
    const updates = {
      status: newStatus,
      assignedTo,
      evidence,
      imageUrl,
      updatedAt: serverTimestamp(),
    };
    if (newStatus === 'Resolved') updates.resolvedAt = serverTimestamp();
    await updateDoc(doc(db, 'tickets', ticketId), updates);
    toast('success', 'Ticket Updated', `Status set to "${newStatus}".`);
    closeModal('ticketModal');
  } catch(e) {
    toast('error', 'Update Failed', e.message);
    saveBtn.disabled = false;
    saveBtn.textContent = 'Save Changes';
  }
}

// ── Delete Ticket ─────────────────────────────────────────────
let pendingDeleteId   = null;
let pendingDeleteType = null;

window.confirmDeleteTicket = function(id, title) {
  pendingDeleteId   = id;
  pendingDeleteType = 'ticket';
  document.getElementById('deleteTargetInfo').innerHTML =
    `<strong>${esc(title)}</strong><br><span style="color:var(--text-muted);font-size:var(--fs-xs)">Ticket ID: ${id.substring(0,8).toUpperCase()}</span>`;
  document.getElementById('confirmDeleteBtn').onclick = executeDelete;
  openModal('deleteModal');
};

window.confirmDeleteAsset = function(id, name) {
  pendingDeleteId   = id;
  pendingDeleteType = 'asset';
  document.getElementById('deleteTargetInfo').innerHTML =
    `<strong>${esc(name)}</strong><br><span style="color:var(--text-muted);font-size:var(--fs-xs)">Asset ID: ${id.substring(0,8).toUpperCase()}</span>`;
  document.getElementById('confirmDeleteBtn').onclick = executeDelete;
  openModal('deleteModal');
};

async function executeDelete() {
  const btn = document.getElementById('confirmDeleteBtn');
  btn.disabled = true;
  btn.textContent = 'Deleting…';
  try {
    const colName = pendingDeleteType === 'ticket' ? 'tickets' : 'assets';
    await deleteDoc(doc(db, colName, pendingDeleteId));
    toast('success', 'Deleted', `${pendingDeleteType === 'ticket' ? 'Ticket' : 'Asset'} removed successfully.`);
    closeModal('deleteModal');
  } catch(e) {
    toast('error', 'Delete Failed', e.message);
    btn.disabled = false;
    btn.textContent = 'Delete Permanently';
  }
}

// ── Asset Registry ────────────────────────────────────────────
window.openAddAssetModal = function(assetId) {
  const editing = assetId ? allAssets.find(a => a.id === assetId) : null;
  document.getElementById('assetEditId').value = assetId || '';
  document.getElementById('assetModalTitle').textContent = editing ? 'Edit Asset' : 'Add New Asset';
  document.getElementById('assetNameInput').value        = editing?.name || '';
  document.getElementById('assetLocationInput').value   = editing?.location || '';
  document.getElementById('assetCategoryInput').value   = editing?.category || 'HVAC';
  document.getElementById('assetDescInput').value       = editing?.description || '';
  const saveBtn = document.getElementById('saveAssetBtn');
  saveBtn.textContent = editing ? 'Save Changes' : 'Add Asset';
  saveBtn.onclick = () => saveAsset();
  openModal('assetModal');
};

async function saveAsset() {
  const name = document.getElementById('assetNameInput').value.trim();
  if (!name) { toast('warn', 'Name required', 'Please enter an asset name.'); return; }

  const editId = document.getElementById('assetEditId').value;
  const saveBtn = document.getElementById('saveAssetBtn');
  saveBtn.disabled = true;
  saveBtn.textContent = 'Saving…';

  const data = {
    name,
    location:    document.getElementById('assetLocationInput').value.trim(),
    category:    document.getElementById('assetCategoryInput').value,
    description: document.getElementById('assetDescInput').value.trim(),
    updatedAt:   serverTimestamp(),
  };

  try {
    if (editId) {
      await updateDoc(doc(db, 'assets', editId), data);
      toast('success', 'Asset Updated', `"${name}" has been updated.`);
    } else {
      data.createdAt = serverTimestamp();
      const ref = await addDoc(collection(db, 'assets'), data);
      toast('success', 'Asset Added', `"${name}" is now registered.`);
    }
    closeModal('assetModal');
  } catch(e) {
    toast('error', 'Save Failed', e.message);
    saveBtn.disabled = false;
    saveBtn.textContent = editId ? 'Save Changes' : 'Add Asset';
  }
}

function renderAssetsTable() {
  const tbody = document.getElementById('assetsTableBody');
  const empty = document.getElementById('assetsEmpty');

  if (!allAssets.length) {
    tbody.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }
  empty.classList.add('hidden');

  tbody.innerHTML = allAssets.map(a => {
    const openCount = allTickets.filter(t => t.assetId === a.id && t.status !== 'Resolved').length;
    const publicUrl = `${location.origin}${location.pathname.replace('dashboard.html', '')}asset.html?assetId=${a.id}`;
    return `
      <tr>
        <td>
          <div style="font-weight:var(--fw-medium)">${esc(a.name)}</div>
          <div style="font-size:var(--fs-xs);color:var(--text-secondary);margin-top:2px">${esc(a.description || '')}</div>
        </td>
        <td><span class="tag">${esc(a.category || '—')}</span></td>
        <td style="color:var(--text-secondary)">${esc(a.location || '—')}</td>
        <td>
          ${openCount > 0
            ? `<span class="badge badge-reported">${openCount} open</span>`
            : `<span class="badge badge-resolved">Clean</span>`}
        </td>
        <td>
          <a href="${publicUrl}" target="_blank" rel="noopener" class="asset-qr-link">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
              <polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>
            </svg>
            Public Link
          </a>
        </td>
        <td>
          <div style="display:flex;gap:var(--sp-2);align-items:center">
            <button class="btn btn-ghost btn-icon sm" title="Edit" onclick="openAddAssetModal('${a.id}')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:14px;height:14px">
                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
              </svg>
            </button>
            <button class="btn btn-danger btn-icon sm" title="Delete" onclick="confirmDeleteAsset('${a.id}', '${esc(a.name)}')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:14px;height:14px">
                <polyline points="3 6 5 6 21 6"/>
                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
              </svg>
            </button>
          </div>
        </td>
      </tr>`;
  }).join('');
}

// ── Overview: Recent Tickets ───────────────────────────────────
function renderOverviewRecent() {
  const el = document.getElementById('recentTicketsList');
  const recent = allTickets.slice(0, 6);
  if (!recent.length) {
    el.innerHTML = `<div class="empty-state" style="padding:var(--sp-8) var(--sp-4)"><p>No issues reported yet.</p></div>`;
    return;
  }
  el.innerHTML = recent.map(t => `
    <div style="display:flex;align-items:center;gap:var(--sp-3);padding:var(--sp-3) var(--sp-5);border-bottom:1px solid var(--border);cursor:pointer"
         onclick="openTicketModal('${t.id}')">
      <span class="badge ${urgencyBadgeClass(t.urgency)}" style="min-width:56px;justify-content:center">${t.urgency}</span>
      <div style="flex:1;min-width:0">
        <div style="font-size:var(--fs-sm);font-weight:var(--fw-medium);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(t.title)}</div>
        <div style="font-size:var(--fs-xs);color:var(--text-secondary)">${esc(t.assetName || '—')} &middot; ${fmtDate(t.reportedAt)}</div>
      </div>
      <span class="badge ${statusBadgeClass(t.status)}" style="font-size:10px">${t.status}</span>
    </div>`).join('');
}

// ── Overview: Asset Health ─────────────────────────────────────
function renderAssetHealth() {
  const el = document.getElementById('assetHealthList');
  if (!allAssets.length) {
    el.innerHTML = `<div class="empty-state" style="padding:var(--sp-8) var(--sp-4)"><p>No assets registered yet.</p></div>`;
    return;
  }
  const items = allAssets.slice(0, 6).map(a => {
    const open     = allTickets.filter(t => t.assetId === a.id && t.status !== 'Resolved').length;
    const total    = allTickets.filter(t => t.assetId === a.id).length;
    const critical = open >= 4;
    return { a, open, total, critical };
  });

  el.innerHTML = items.map(({ a, open, total, critical }) => `
    <div style="display:flex;align-items:center;gap:var(--sp-3);padding:var(--sp-3) var(--sp-5);border-bottom:1px solid var(--border)">
      <div style="width:36px;height:36px;background:${critical ? 'var(--danger-bg)' : 'var(--bg-elevated)'};border-radius:var(--r-md);display:flex;align-items:center;justify-content:center;flex-shrink:0;color:${critical ? 'var(--danger-400)' : 'var(--text-muted)'}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:16px;height:16px">
          <rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>
        </svg>
      </div>
      <div style="flex:1;min-width:0">
        <div style="font-size:var(--fs-sm);font-weight:var(--fw-medium);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(a.name)}</div>
        <div style="font-size:var(--fs-xs);color:var(--text-secondary)">${total} total issues</div>
      </div>
      ${critical
        ? `<span class="badge badge-high">${open} open</span>`
        : open > 0
          ? `<span class="badge badge-reported">${open} open</span>`
          : `<span class="badge badge-resolved">Clean</span>`}
    </div>`).join('');
}

// ── AI Recommendations ────────────────────────────────────────
function renderAIBadge() {
  const flaggedCount = allAssets.filter(a => {
    const issues = allTickets.filter(t => t.assetId === a.id);
    const unresolved = issues.filter(t => t.status !== 'Resolved').length;
    return issues.length > 3 || unresolved > 3;
  }).length;
  const badge = document.getElementById('aiBadge');
  badge.textContent = flaggedCount;
  badge.style.display = flaggedCount > 0 ? '' : 'none';
  if (flaggedCount > 0) badge.style.background = 'var(--warn-400)';
}

function renderAIPage() {
  const container = document.getElementById('aiContent');

  // Compute per-asset metrics
  const analyses = allAssets.map(a => {
    const tickets   = allTickets.filter(t => t.assetId === a.id);
    const unresolved = tickets.filter(t => t.status !== 'Resolved');
    const highP      = tickets.filter(t => t.urgency === 'High');
    const resolved   = tickets.filter(t => t.status === 'Resolved');
    const score      = tickets.length + unresolved.length * 2 + highP.length * 1.5;
    return { a, tickets, unresolved, highP, resolved, score };
  }).sort((x, y) => y.score - x.score);

  const flagged  = analyses.filter(x => x.tickets.length > 3 || x.unresolved.length > 3);
  const healthy  = analyses.filter(x => x.tickets.length <= 3 && x.unresolved.length <= 3);

  const noData = !allAssets.length;

  container.innerHTML = `
    ${noData ? `
      <div class="empty-state">
        <div class="empty-state-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z"/><path d="M12 16v-4M12 8h.01"/></svg>
        </div>
        <h3>No Data Available</h3>
        <p>Add assets and receive maintenance reports to activate the AI analysis engine.</p>
      </div>` : ''}

    ${flagged.length ? `
      <div style="margin-bottom:var(--sp-6)">
        <h2 style="font-size:var(--fs-xl);font-weight:var(--fw-semi);margin-bottom:var(--sp-4)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:20px;height:20px;display:inline;vertical-align:-3px;color:var(--warn-400)">
            <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
            <line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
          </svg>
          Critical Assets Requiring Attention
        </h2>
        <div style="display:flex;flex-direction:column;gap:var(--sp-4)">
          ${flagged.map(x => `
            <div class="ai-warning">
              <div class="ai-warning-header">
                <div class="ai-warning-icon">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
                    <line x1="12" y1="9" x2="12" y2="13"/>
                    <line x1="12" y1="17" x2="12.01" y2="17"/>
                  </svg>
                </div>
                <div>
                  <div class="ai-warning-title">Proactive Warning: ${esc(x.a.name)}</div>
                  <div class="ai-warning-subtitle">${esc(x.a.category || 'Asset')} &bull; ${esc(x.a.location || 'Unknown location')}</div>
                </div>
                <span class="badge badge-high" style="margin-left:auto">URGENT</span>
              </div>
              <div class="ai-warning-body">
                This asset requires <strong>urgent replacement or overhaul</strong> based on historical failure frequency metrics.
                The system has detected a pattern of recurring issues indicating systemic deterioration beyond normal wear thresholds.
                Recommend scheduling a full inspection and maintenance review within the next 30 days.
              </div>
              <div class="ai-warning-metrics">
                <div class="ai-metric"><strong>${x.tickets.length}</strong>Total Issues</div>
                <div class="ai-metric"><strong>${x.unresolved.length}</strong>Unresolved</div>
                <div class="ai-metric"><strong>${x.highP.length}</strong>High Priority</div>
                <div class="ai-metric"><strong>${x.resolved.length}</strong>Resolved</div>
                <div class="ai-metric"><strong>${Math.round(x.score)}</strong>Risk Score</div>
              </div>
            </div>`).join('')}
        </div>
      </div>` : ''}

    ${healthy.length ? `
      <div>
        <h2 style="font-size:var(--fs-xl);font-weight:var(--fw-semi);margin-bottom:var(--sp-4)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:20px;height:20px;display:inline;vertical-align:-3px;color:var(--success-400)">
            <polyline points="20 6 9 17 4 12"/>
          </svg>
          Assets Within Normal Parameters
        </h2>
        <div class="section-grid">
          ${healthy.map(x => `
            <div class="card">
              <div class="card-body">
                <div style="display:flex;align-items:center;gap:var(--sp-3);margin-bottom:var(--sp-3)">
                  <div style="width:40px;height:40px;background:var(--success-bg);border:1px solid rgba(34,197,94,.2);border-radius:var(--r-md);display:flex;align-items:center;justify-content:center;color:var(--success-400);flex-shrink:0">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:18px;height:18px">
                      <rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>
                    </svg>
                  </div>
                  <div>
                    <div style="font-weight:var(--fw-semi)">${esc(x.a.name)}</div>
                    <div style="font-size:var(--fs-xs);color:var(--text-secondary)">${esc(x.a.category || '—')}</div>
                  </div>
                </div>
                <div style="display:flex;gap:var(--sp-3)">
                  <div class="ai-metric" style="border-color:rgba(34,197,94,.2)"><strong style="color:var(--success-400)">${x.tickets.length}</strong>Total Issues</div>
                  <div class="ai-metric" style="border-color:rgba(34,197,94,.2)"><strong style="color:var(--success-400)">${x.unresolved.length}</strong>Unresolved</div>
                </div>
                <div style="margin-top:var(--sp-3);font-size:var(--fs-xs);color:var(--success-400)">
                  ✓ No preventive action required at this time
                </div>
              </div>
            </div>`).join('')}
        </div>
      </div>` : ''}
  `;
}
