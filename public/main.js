let inventory = [];
let technicians = [];
let spareParts = [];
let selectedDepartment = 'ALL';
let selectedLocation = 'ALL';
let activeDetailsCompId = null;
let currentUser = null;
let currentLabelUnits = [];

const HISTORY_STORAGE_KEY = 'inventory_168_activity_history_v1';
let activityHistory = loadActivityHistoryFromStorage();

function loadActivityHistoryFromStorage() {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveActivityHistoryToStorage() {
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(activityHistory.slice(0, 300)));
  } catch (err) {
    console.warn('Could not save history log:', err);
  }
}

function recordHistoryAction(action, target, details = '') {
  const entry = {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toLocaleString(),
    actor: currentUser?.username || 'Admin',
    action,
    target,
    details
  };
  activityHistory.unshift(entry);
  saveActivityHistoryToStorage();
  calculateLocalStats();
}

window.clearActivityHistory = function() {
  if (!isAdmin()) return alert('Admin access required.');
  if (!confirm('Clear all recorded activity history entries?')) return;
  activityHistory = [];
  saveActivityHistoryToStorage();
  calculateLocalStats();
  openStatCardModal('history');
};

const PART_TYPE_ORDER = [
  'cpu',
  'motherboard',
  'ram',
  'ssd',
  'hdd',
  'case',
  'monitor',
  'keyboard',
  'mouse',
  'ups',
  'printer'
];

function getPartTypeRank(itemType) {
  const normalized = String(itemType || '').trim().toLowerCase();
  if (normalized === 'storage') return PART_TYPE_ORDER.indexOf('ssd');
  const idx = PART_TYPE_ORDER.indexOf(normalized);
  return idx === -1 ? PART_TYPE_ORDER.length : idx;
}

function sortPartsByType(partsList) {
  return [...(partsList || [])].sort((a, b) => {
    const rankA = getPartTypeRank(a.item_type);
    const rankB = getPartTypeRank(b.item_type);
    if (rankA !== rankB) return rankA - rankB;
    return (a.item_type || '').localeCompare(b.item_type || '', undefined, {
      numeric: true,
      sensitivity: 'base'
    });
  });
}

// GLOBAL MODAL CONTROLS
window.openModal = function(id) {
  const modal = document.getElementById(id);
  if (modal) modal.classList.add('active');
};

window.closeModal = function(id) {
  const modal = document.getElementById(id);
  if (modal) {
    modal.classList.remove('active');

    if (id === 'workstation-details-modal') {
      activeDetailsCompId = null;
      const content = document.getElementById('workstation-details-content');
      if (content) content.innerHTML = '';
    }
    if (id === 'stat-overview-modal') {
      const clearBtn = document.getElementById('clear-history-btn');
      if (clearBtn) clearBtn.style.display = 'none';
      const body = document.getElementById('stat-overview-body');
      if (body) body.innerHTML = '';
    }
    if (id === 'workstation-modal') {
      document.getElementById('edit-comp-id').value = '';
      const cloneFromInput = document.getElementById('clone-from-comp-id');
      if (cloneFromInput) cloneFromInput.value = '';
      const cloneRow = document.getElementById('clone-parts-row');
      if (cloneRow) cloneRow.style.display = 'none';
      const cloneCheckbox = document.getElementById('clone-parts-checkbox');
      if (cloneCheckbox) cloneCheckbox.checked = true;
      document.getElementById('workstation-modal-title').innerText = 'Add Workstation';
      document.getElementById('add-workstation-form').reset();
    }
    if (id === 'part-modal') {
      document.getElementById('part-id').value = '';
      document.getElementById('part-modal-title').innerText = 'Add Part';
      document.getElementById('add-part-form').reset();
    }
    if (id === 'repair-modal') {
      document.getElementById('repair-id').value = '';
      document.getElementById('repair-modal-title').innerText = 'Log Repair';
      document.getElementById('add-repair-form').reset();
    }
    if (id === 'import-modal') {
      document.getElementById('import-inventory-form')?.reset();
      const statusBox = document.getElementById('import-status-box');
      if (statusBox) statusBox.innerText = '';
    }
    if (id === 'label-print-modal') {
      const preview = document.getElementById('label-print-preview');
      if (preview) preview.innerHTML = '';
      currentLabelUnits = [];
    }
  }
};

window.onclick = function(event) {
  if (event.target.classList.contains('modal')) {
    const modalId = event.target.id;
    if (modalId) {
      window.closeModal(modalId);
    } else {
      event.target.classList.remove('active');
    }
  }
};

function getId(obj) {
  return obj ? (obj.id || obj._id || '') : '';
}

function isAdmin() {
  return currentUser && currentUser.role === 'administrator';
}

function escapeHtmlText(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlAttr(str) {
  return escapeHtmlText(str).replace(/"/g, '&quot;');
}

function populateInventoryFilters() {
  const deptSelect = document.getElementById('department-filter');
  const locSelect = document.getElementById('location-filter');

  const departments = Array.from(new Set(
    inventory.map(item => (item.department || '').trim()).filter(Boolean)
  )).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));

  const locations = Array.from(new Set(
    inventory.map(item => (item.location || '').trim()).filter(Boolean)
  )).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));

  if (selectedDepartment !== 'ALL' && !departments.includes(selectedDepartment)) {
    selectedDepartment = 'ALL';
  }
  if (selectedLocation !== 'ALL' && !locations.includes(selectedLocation)) {
    selectedLocation = 'ALL';
  }

  if (deptSelect) {
    deptSelect.innerHTML = `<option value="ALL">All Departments</option>` +
      departments.map(dept => `<option value="${escapeHtmlAttr(dept)}">${escapeHtmlText(dept)}</option>`).join('');
    deptSelect.value = selectedDepartment;
  }

  if (locSelect) {
    locSelect.innerHTML = `<option value="ALL">All Locations</option>` +
      locations.map(loc => `<option value="${escapeHtmlAttr(loc)}">${escapeHtmlText(loc)}</option>`).join('');
    locSelect.value = selectedLocation;
  }

  renderActiveFilterChips();
}

function renderActiveFilterChips() {
  const chipsContainer = document.getElementById('active-filter-chips');
  const clearBtn = document.getElementById('clear-filters-btn');
  const query = (document.getElementById('search-input')?.value || '').trim();
  if (!chipsContainer) return;

  const chips = [];
  if (selectedDepartment !== 'ALL') {
    chips.push(`
      <span class="filter-chip">
        Dept: ${escapeHtmlText(selectedDepartment)}
        <button type="button" title="Remove department filter" onclick="clearDepartmentFilter()">×</button>
      </span>
    `);
  }
  if (selectedLocation !== 'ALL') {
    chips.push(`
      <span class="filter-chip">
        Location: ${escapeHtmlText(selectedLocation)}
        <button type="button" title="Remove location filter" onclick="clearLocationFilter()">×</button>
      </span>
    `);
  }

  chipsContainer.innerHTML = chips.join('');
  if (clearBtn) {
    clearBtn.style.display = (chips.length > 0 || query.length > 0) ? 'inline-flex' : 'none';
  }
}

window.clearDepartmentFilter = function() {
  selectedDepartment = 'ALL';
  filterData();
};

window.clearLocationFilter = function() {
  selectedLocation = 'ALL';
  filterData();
};

function resetInventoryFilters() {
  selectedDepartment = 'ALL';
  selectedLocation = 'ALL';
  const searchInput = document.getElementById('search-input');
  if (searchInput) searchInput.value = '';
  filterData();
}

document.addEventListener('DOMContentLoaded', () => {
  const applyAutofillProtections = () => {
    document.querySelectorAll('input').forEach(input => {
      input.setAttribute('autocomplete', 'off');
      if (input.type === 'password') {
        input.setAttribute('autocomplete', 'new-password');
      }
    });
  };

  applyAutofillProtections();

  const observer = new MutationObserver(() => {
    applyAutofillProtections();
  });
  observer.observe(document.body, { childList: true, subtree: true });

  checkAuth();
  loadInventory();
  loadTechnicians();
  loadSpareParts();

  document.getElementById('search-input')?.addEventListener('input', () => filterData());

  document.getElementById('department-filter')?.addEventListener('change', (e) => {
    selectedDepartment = e.target.value || 'ALL';
    filterData();
  });

  document.getElementById('location-filter')?.addEventListener('change', (e) => {
    selectedLocation = e.target.value || 'ALL';
    filterData();
  });

  document.getElementById('clear-filters-btn')?.addEventListener('click', () => {
    resetInventoryFilters();
  });

  // LOGIN FORM
  const loginForm = document.getElementById('login-form');
  if (loginForm) {
    loginForm.onsubmit = async (e) => {
      e.preventDefault();
      const username = document.getElementById('login-username').value;
      const password = document.getElementById('login-password').value;

      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password })
        });

        if (res.ok) {
          closeModal('login-modal');
          await checkAuth();
          loadInventory();
          loadSpareParts();
          recordHistoryAction('Login', username, 'Signed into inventory portal');
        } else {
          alert('Invalid credentials!');
        }
      } catch (err) {
        alert('Login failed: ' + err.message);
      }
    };
  }

  // WORKSTATION FORM (ADD / EDIT / CLONE)
  const workstationForm = document.getElementById('add-workstation-form');
  if (workstationForm) {
    workstationForm.onsubmit = async (e) => {
      e.preventDefault();
      const editId = document.getElementById('edit-comp-id').value;
      const cloneFromId = document.getElementById('clone-from-comp-id')?.value || '';
      const shouldCopyParts = Boolean(document.getElementById('clone-parts-checkbox')?.checked);

      const payload = {
        property_name: document.getElementById('prop-name').value.trim(),
        property_code: document.getElementById('prop-code').value.trim(),
        location: document.getElementById('prop-loc').value.trim(),
        department: document.getElementById('prop-dept').value.trim(),
        drp1: document.getElementById('prop-drp1').value.trim(),
        drp2: document.getElementById('prop-drp2').value.trim()
      };

      const url = editId ? `/api/computers/${editId}` : '/api/computers';
      const method = editId ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (res.status === 401 || res.status === 403) return alert('Admin access required.');

      if (!res.ok) {
        let errDetail = '';
        try {
          const errData = await res.json();
          errDetail = errData.error || errData.message || JSON.stringify(errData);
        } catch {
          errDetail = await res.text().catch(() => '');
        }
        console.error('Workstation save failed:', res.status, errDetail, payload);
        return alert(`Failed to save workstation (${res.status})${errDetail ? `: ${errDetail}` : '.'}`);
      }

      const createdPayload = !editId ? await res.clone().json().catch(() => null) : null;
      const newCompObj = createdPayload ? (createdPayload.data || createdPayload) : null;
      const newCompId = getId(newCompObj);

      if (!editId && cloneFromId && shouldCopyParts) {
        const sourceComp = inventory.find(c => getId(c) === cloneFromId);
        const partsToCopy = sourceComp?.parts || [];
        if (partsToCopy.length > 0 && newCompId) {
          for (const part of partsToCopy) {
            await fetch('/api/components', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                computer_id: newCompId,
                item_type: part.item_type || '',
                brand: part.brand || '',
                model: part.model || '',
                specs: part.specs || '',
                serial_number: part.serial_number || '',
                date_purchased: part.date_purchased || ''
              })
            });
          }
        }
      }

      if (editId) {
        recordHistoryAction('Edited Workstation', `${payload.property_name} (${payload.property_code})`, `Dept: ${payload.department || '-'}, Loc: ${payload.location || '-'}`);
      } else if (cloneFromId) {
        recordHistoryAction('Cloned Workstation', `${payload.property_name} (${payload.property_code})`, shouldCopyParts ? 'Copied parts from source unit' : 'Workstation info only');
      } else {
        recordHistoryAction('Added Workstation', `${payload.property_name} (${payload.property_code})`, `Dept: ${payload.department || '-'}, Loc: ${payload.location || '-'}`);
      }

      closeModal('workstation-modal');
      await loadInventory();
      refreshActiveDetailsModal();

      if (!editId) {
        const savedUnit = inventory.find(c =>
          (newCompId && getId(c) === newCompId) ||
          (c.property_code || '').toLowerCase() === payload.property_code.toLowerCase()
        );
        if (savedUnit && confirm(`Workstation "${savedUnit.property_name}" saved! Print its QR property sticker now?`)) {
          openLabelPrintModal(getId(savedUnit));
        }
      }
    };
  }

  // PART FORM
  const partForm = document.getElementById('add-part-form');
  if (partForm) {
    partForm.onsubmit = async (e) => {
      e.preventDefault();
      const partId = document.getElementById('part-id').value;
      const compId = document.getElementById('part-comp-id').value;
      const comp = inventory.find(c => getId(c) === String(compId));
      const pcLabel = comp ? (comp.property_name || comp.property_code || compId) : compId;

      const payload = {
        computer_id: compId,
        item_type: document.getElementById('part-type').value,
        brand: document.getElementById('part-brand').value,
        model: document.getElementById('part-model').value,
        specs: document.getElementById('part-specs').value,
        serial_number: document.getElementById('part-sn').value,
        date_purchased: document.getElementById('part-date').value
      };

      const url = partId ? `/api/components/${partId}` : '/api/components';
      const method = partId ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (res.status === 401 || res.status === 403) return alert('Admin access required.');

      const partSummary = `${payload.item_type} ${[payload.brand, payload.model].filter(Boolean).join(' ')}`.trim();
      recordHistoryAction(partId ? 'Edited Part' : 'Added Part', `${pcLabel} — ${partSummary}`, cleanParsedValue(payload.specs) || '');

      closeModal('part-modal');
      await loadInventory();
      refreshActiveDetailsModal();
    };
  }

  // REPAIR FORM
  const repairForm = document.getElementById('add-repair-form');
  if (repairForm) {
    repairForm.onsubmit = async (e) => {
      e.preventDefault();
      const repairId = document.getElementById('repair-id').value;
      const compId = document.getElementById('repair-comp-id').value;
      const comp = inventory.find(c => getId(c) === String(compId));
      const pcLabel = comp ? (comp.property_name || comp.property_code || compId) : compId;

      const payload = {
        computer_id: compId,
        log_date: document.getElementById('repair-date').value,
        item: document.getElementById('repair-item').value,
        description: document.getElementById('repair-desc').value,
        remarks: document.getElementById('repair-remarks').value
      };

      const url = repairId ? `/api/repair-logs/${repairId}` : '/api/repair-logs';
      const method = repairId ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (res.status === 401 || res.status === 403) return alert('Admin access required.');

      recordHistoryAction(repairId ? 'Edited Repair' : 'Logged Repair', `${pcLabel} — ${payload.item}`, `${payload.description} (Tech: ${payload.remarks})`);

      closeModal('repair-modal');
      await loadInventory();
      refreshActiveDetailsModal();
    };
  }

  // TECHNICIAN FORM
  const techForm = document.getElementById('add-tech-form');
  if (techForm) {
    techForm.onsubmit = async (e) => {
      e.preventDefault();
      const input = document.getElementById('new-tech-name');
      const name = input.value.trim();
      if (!name) return;

      const res = await fetch('/api/technicians', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name })
      });

      if (res.status === 401 || res.status === 403) return alert('Admin access required.');

      if (res.ok) {
        input.value = '';
        recordHistoryAction('Added Technician', name, 'Technician roster updated');
        loadTechnicians();
      } else {
        alert('Technician already exists or failed to add.');
      }
    };
  }

  // SPREADSHEET IMPORT FORM
  const importForm = document.getElementById('import-inventory-form');
  if (importForm) {
    importForm.onsubmit = handleSpreadsheetImport;
  }
});

/* AUTH & DASHBOARD FUNCTIONS */
async function checkAuth() {
  try {
    const res = await fetch('/api/auth/me');
    const data = await res.json();
    currentUser = data.user;

    const userInfoEl = document.getElementById('user-info');
    const authBtn = document.getElementById('auth-btn');

    if (currentUser) {
      if (userInfoEl) userInfoEl.innerHTML = `<span>Logged in as: <b>${currentUser.username}</b> (${currentUser.role})</span>`;
      if (authBtn) {
        authBtn.innerText = '🔓 Logout';
        authBtn.className = 'btn btn-danger';
        authBtn.onclick = logout;
      }
      loadDashboardStats();
    } else {
      if (userInfoEl) userInfoEl.innerHTML = `<span>View Only Mode</span>`;
      if (authBtn) {
        authBtn.innerText = '🔒 Login';
        authBtn.className = 'btn btn-secondary';
        authBtn.onclick = () => openModal('login-modal');
      }
      calculateLocalStats();
    }

    toggleAdminControls();
    renderTechManageList();
    filterData();
  } catch (err) {
    console.error('Auth check error:', err);
  }
}

function toggleAdminControls() {
  document.body.classList.toggle('is-admin', isAdmin());
}

async function logout() {
  recordHistoryAction('Logout', currentUser?.username || 'Admin', 'Signed out of inventory portal');
  await fetch('/api/auth/logout', { method: 'POST' });
  currentUser = null;
  checkAuth();
  loadInventory();
}

async function loadDashboardStats() {
  try {
    const res = await fetch('/api/dashboard/stats');
    if (!res.ok) return calculateLocalStats();
    await res.json();
    calculateLocalStats();
  } catch (err) {
    calculateLocalStats();
  }
}

async function loadSpareParts() {
  const endpoints = ['/api/spare-parts', '/api/spares'];
  for (const url of endpoints) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        const list = Array.isArray(data) ? data : (data.data || data.spares || data.spareParts || []);
        if (Array.isArray(list)) {
          spareParts = list;
          calculateLocalStats();
          return;
        }
      }
    } catch {
      // Try next endpoint if needed
    }
  }
  spareParts = [];
  calculateLocalStats();
}

function getSpareQuantity(part) {
  const q = Number(part?.quantity ?? part?.qty ?? part?.stock ?? 1);
  return Number.isFinite(q) && q > 0 ? q : 1;
}

function detectInkColor(part) {
  const explicitColor = cleanParsedValue(
    part?.color || part?.ink_color || part?.inkColor || part?.colour || ''
  );
  if (explicitColor) {
    return explicitColor.replace(/\b\w/g, c => c.toUpperCase());
  }

  const haystack = [
    part?.item_type,
    part?.type,
    part?.category,
    part?.brand,
    part?.model,
    part?.name,
    part?.specs,
    part?.description
  ]
    .filter(Boolean)
    .join(' ');

  const knownColors = [
    'Light Cyan',
    'Light Magenta',
    'Photo Black',
    'Matte Black',
    'Tri-Color',
    'Tricolor',
    'Black',
    'Cyan',
    'Magenta',
    'Yellow',
    'Red',
    'Blue',
    'Green',
    'Gray',
    'Grey'
  ];

  for (const colorName of knownColors) {
    const pattern = new RegExp(`\\b${colorName.replace(/[\s-]/g, '[\\s-]?')}\\b`, 'i');
    if (pattern.test(haystack)) {
      return colorName === 'Tricolor' ? 'Tri-Color' : colorName;
    }
  }

  return '';
}

function formatSpareDisplayType(part) {
  const rawType = String(part?.item_type || part?.type || part?.category || 'Component').trim();
  const normalizedType = normalizeCategoryType(rawType);
  const displayType = normalizedType === 'Component' && rawType ? rawType : normalizedType;

  if (/^ink\b/i.test(displayType) || /^ink$/i.test(rawType)) {
    const color = detectInkColor(part);
    const baseLabel = /^ink$/i.test(displayType) ? 'Ink' : displayType;
    if (color && !baseLabel.toLowerCase().includes(color.toLowerCase())) {
      return `${baseLabel} ${color}`;
    }
    return baseLabel;
  }

  return displayType;
}

function calculateLocalStats() {
  const totalSpares = spareParts.reduce((sum, p) => sum + getSpareQuantity(p), 0);

  const pcEl = document.getElementById('stat-pcs');
  const historyEl = document.getElementById('stat-history');
  const sparesEl = document.getElementById('stat-spares');
  const techEl = document.getElementById('stat-techs');

  if (pcEl) pcEl.innerText = inventory.length;
  if (historyEl) historyEl.innerText = isAdmin() ? activityHistory.length : '🔒';
  if (sparesEl) sparesEl.innerText = totalSpares;
  if (techEl) techEl.innerText = technicians.length;
}

/* CLICKABLE STAT CARDS HANDLER */
async function openStatCardModal(type) {
  if (type === 'history') {
    if (!isAdmin()) {
      alert('Admin privileges required to view History.');
      return openModal('login-modal');
    }
  }

  if (type === 'techs') {
    if (!isAdmin()) {
      alert('Admin privileges required to manage technicians.');
      return openModal('login-modal');
    }
    renderTechManageList();
    return openModal('tech-modal');
  }

  const titleEl = document.getElementById('stat-modal-title');
  const bodyEl = document.getElementById('stat-overview-body');
  const clearHistoryBtn = document.getElementById('clear-history-btn');
  if (!titleEl || !bodyEl) return;

  if (clearHistoryBtn) {
    clearHistoryBtn.style.display = type === 'history' && isAdmin() && activityHistory.length ? 'inline-flex' : 'none';
  }

  if (type === 'pcs') {
    titleEl.innerText = `💻 Total PCs (${inventory.length})`;
    const rows = [...inventory]
      .sort((a, b) => (a.property_name || '').localeCompare(b.property_name || '', undefined, { numeric: true, sensitivity: 'base' }))
      .map(item => {
        const id = getId(item);
        return `
          <tr>
            <td><strong>${escapeHtmlText(item.property_name || '-')}</strong></td>
            <td>${escapeHtmlText(item.property_code || '-')}</td>
            <td>${escapeHtmlText(item.department || '-')}</td>
            <td>${escapeHtmlText(item.location || '-')}</td>
            <td><button type="button" class="btn btn-sm btn-outline" onclick="closeModal('stat-overview-modal'); openWorkstationDetailsModal('${id}')">View</button></td>
          </tr>
        `;
      }).join('');

    bodyEl.innerHTML = `
      <table>
        <thead><tr><th>Name</th><th>Code</th><th>Dept</th><th>Location</th><th>Details</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="5">No PCs found.</td></tr>'}</tbody>
      </table>
    `;
  } else if (type === 'history') {
    titleEl.innerText = `📜 Activity History (${activityHistory.length})`;
    const rows = activityHistory.map(h => `
      <tr>
        <td style="white-space: nowrap;">${escapeHtmlText(h.timestamp || '-')}</td>
        <td><strong>${escapeHtmlText(h.action || '-')}</strong></td>
        <td>${escapeHtmlText(h.target || '-')}</td>
        <td>${escapeHtmlText(h.details || '-')}</td>
        <td>${escapeHtmlText(h.actor || '-')}</td>
      </tr>
    `).join('');

    bodyEl.innerHTML = `
      <p style="font-size: 0.82rem; color: #64748b; margin-top: 0;">Tracks actions performed in this browser (Add, Edit, Delete, Clone, Import, Repair, Login/Logout).</p>
      <table>
        <thead><tr><th>When</th><th>Action</th><th>Item / Unit</th><th>Details</th><th>User</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="5">No activity recorded yet. Add, edit, or delete an item to see it here.</td></tr>'}</tbody>
      </table>
    `;
  } else if (type === 'spares') {
    await loadSpareParts();
    const totalQty = spareParts.reduce((sum, p) => sum + getSpareQuantity(p), 0);
    titleEl.innerText = `📦 Spare Parts Details (${totalQty})`;

    const sortedSpares = sortPartsByType(spareParts.map(p => ({
      ...p,
      item_type: formatSpareDisplayType(p)
    })));

    const rows = sortedSpares.map(p => {
      const partType = formatSpareDisplayType(p) || '-';
      const brandModel = `${p.brand || ''} ${p.model || ''}`.trim() || (p.name || '-');
      const specsAndSN = formatPartSpecsAndSN(p) || '-';
      const qty = getSpareQuantity(p);
      const dateVal = p.date_purchased || p.date || p.updated_at || '-';

      return `
        <tr>
          <td><strong>${escapeHtmlText(partType)}</strong></td>
          <td>${escapeHtmlText(brandModel)}</td>
          <td>${escapeHtmlText(specsAndSN)}</td>
          <td>${escapeHtmlText(String(qty))}</td>
          <td>${escapeHtmlText(dateVal)}</td>
        </tr>
      `;
    }).join('');

    const adminBanner = isAdmin()
      ? `
        <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 0.9rem; flex-wrap: wrap;">
          <span style="font-size: 0.85rem; color: #64748b;">Read-only view of spare parts. To add, edit, or delete spare parts, open the Spare Parts page:</span>
          <a href="spares.html" class="btn btn-sm btn-warning" style="text-decoration: none;">📦 Open Spare Parts Page</a>
        </div>
      `
      : `
        <div style="margin-bottom: 0.9rem;">
          <span style="font-size: 0.85rem; color: #64748b;">Read-only view of spare parts.</span>
        </div>
      `;

    bodyEl.innerHTML = `
      ${adminBanner}
      <table>
        <thead>
          <tr>
            <th>Type</th>
            <th>Brand / Model</th>
            <th>Specs / SN</th>
            <th>Qty</th>
            <th>Date</th>
          </tr>
        </thead>
        <tbody>${rows || '<tr><td colspan="5">No spare parts found in Spare Parts.</td></tr>'}</tbody>
      </table>
    `;
  }

  openModal('stat-overview-modal');
}

function exportToExcel() {
  if (!isAdmin()) {
    alert('Admin privileges required to export inventory reports.');
    return openModal('login-modal');
  }
  recordHistoryAction('Exported Excel', 'Inventory Report', 'Downloaded Excel spreadsheet');
  window.location.href = `/api/export/excel?computerId=ALL`;
}

/* SPREADSHEET IMPORT FUNCTIONS */
function openImportModal() {
  if (!isAdmin()) {
    alert('Admin privileges required to import inventory.');
    return openModal('login-modal');
  }
  const form = document.getElementById('import-inventory-form');
  const statusBox = document.getElementById('import-status-box');
  if (form) form.reset();
  if (statusBox) statusBox.innerText = '';
  openModal('import-modal');
}

function normalizeRowKeys(row) {
  const normalized = {};
  Object.keys(row || {}).forEach(key => {
    const cleanKey = String(key).trim().toLowerCase().replace(/[\s\-]+/g, '_');
    normalized[cleanKey] = row[key] !== undefined && row[key] !== null ? String(row[key]).trim() : '';
  });
  return normalized;
}

function pickField(row, keys) {
  for (const k of keys) {
    if (row[k] !== undefined && String(row[k]).trim() !== '') return String(row[k]).trim();
  }
  return '';
}

function isIgnoredComputerLabel(val) {
  const clean = String(val || '').trim().toLowerCase();
  if (!clean) return true;

  const blockedExact = new Set([
    'sap computer install',
    'others',
    'other',
    'summary',
    'all (2026)',
    'all',
    'auxiliary',
    'laptop all',
    '28',
    '35',
    '38',
    '28 printers',
    '38 printers',
    'property name',
    'property code',
    '168 computer inventory',
    'umaga',
    'hapon',
    'gabi',
    'date',
    'item',
    'description',
    'remarks',
    'tech',
    'technician'
  ]);

  if (blockedExact.has(clean)) return true;
  if (/^(transfer|transfered|transferred)\s+(to|from)\b/i.test(clean)) return true;
  if (/^\d+(\s+printers?)?$/i.test(clean)) return true;
  if (/^\d{1,2}\/\d{1,2}(\/\d{2,4})?$/.test(clean)) return true;
  if (/^updated\s+date/i.test(clean)) return true;
  return false;
}

function cleanParsedValue(val) {
  if (!val) return '';
  const cleaned = String(val)
    .replace(/,\s*Control\s*No\.?\s*[^,;]*/gi, '')
    .replace(/^[\s,:-]+|[\s,:-]+$/g, '')
    .trim();
  if (!cleaned || cleaned.toLowerCase() === 'n/a' || cleaned.toLowerCase() === 'na') return '';
  return cleaned;
}

function normalizeCategoryType(rawType) {
  const t = cleanParsedValue(rawType);
  const lower = t.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!lower) return 'Component';
  if (lower === 'cpu' || lower === 'systemunit') return 'CPU';
  if (lower === 'ram' || lower === 'memory') return 'RAM';
  if (lower === 'ssd') return 'SSD';
  if (lower === 'hdd') return 'HDD';
  if (lower === 'storage') return 'Storage';
  if (lower === 'gpu' || lower === 'vga' || lower === 'graphicscard') return 'GPU';
  if (lower === 'motherboard' || lower === 'mobo' || lower === 'mb') return 'Motherboard';
  if (lower === 'case' || lower === 'chassis') return 'Case';
  if (lower === 'monitor' || lower === 'display') return 'Monitor';
  if (lower === 'keyboard') return 'Keyboard';
  if (lower === 'mouse') return 'Mouse';
  if (lower === 'ups') return 'UPS';
  if (lower === 'printer') return 'Printer';
  return t;
}

function formatCleanDate(rawDate) {
  const cleaned = cleanParsedValue(rawDate);
  if (!cleaned) return '';
  const parts = cleaned.split(/[\/\-]/);
  if (parts.length === 3) {
    const mm = parts[0].padStart(2, '0');
    const dd = parts[1].padStart(2, '0');
    let yyyy = parts[2];
    if (yyyy.length === 2) yyyy = parseInt(yyyy, 10) > 50 ? `19${yyyy}` : `20${yyyy}`;
    return `${mm}/${dd}/${yyyy}`;
  }
  return cleaned;
}

function parsePartsFromDescription(descText, fallbackType = '', sharedMeta = {}) {
  const raw = String(descText || '').trim();
  if (!raw) return [];

  const segments = /item\s*:/i.test(raw)
    ? raw.split(/(?=item\s*:)/i).map(s => s.trim()).filter(Boolean)
    : [raw];

  const parts = [];

  segments.forEach(seg => {
    const itemMatch = seg.match(/item\s*:\s*([^,;]+)/i);
    const brandMatch = seg.match(/brand\s*:\s*([^,;]+)/i);
    const modelMatch = seg.match(/model\s*:\s*([^,;]+)/i);
    const specsMatch = seg.match(/specs?\s*:\s*([\s\S]*?)(?=,\s*(?:case|color|brand|model|serial\s*no|date\s*purchased|control\s*no)\b|$)/i);
    const caseMatch = seg.match(/case\s*:\s*([^,;]+)/i);
    const serialMatch = seg.match(/(?:serial\s*no\.?|serial\s*number|sn)\s*:\s*([^,;]+)/i);
    const dateMatch = seg.match(/(?:date\s*purchased|purchase\s*date|date)\s*:\s*([^,;]+)/i);

    let itemType = itemMatch ? normalizeCategoryType(itemMatch[1]) : normalizeCategoryType(fallbackType);
    let brand = brandMatch ? cleanParsedValue(brandMatch[1]) : cleanParsedValue(sharedMeta.brand);
    let model = modelMatch ? cleanParsedValue(modelMatch[1]) : cleanParsedValue(sharedMeta.model);
    let specs = specsMatch ? cleanParsedValue(specsMatch[1]) : '';
    const caseVal = caseMatch ? cleanParsedValue(caseMatch[1]) : '';
    let serialNumber = serialMatch ? cleanParsedValue(serialMatch[1]) : cleanParsedValue(sharedMeta.serial);
    let datePurchased = dateMatch ? formatCleanDate(dateMatch[1]) : formatCleanDate(sharedMeta.date);

    if (itemType === 'CPU' && specs) {
      const tokens = specs.split(',').map(t => t.trim()).filter(Boolean);
      const primarySpecs = [];

      tokens.forEach(tok => {
        const lowerTok = tok.toLowerCase();
        if (/\bssd\b/i.test(tok) && !/core\s*i\d/i.test(tok)) {
          parts.push({
            item_type: 'SSD',
            brand: '',
            model: '',
            specs: tok,
            serial_number: '',
            date_purchased: datePurchased
          });
        } else if (/\b(ram|ddr\d|gb\s*ram|ram\s*\d+gb)\b/i.test(lowerTok)) {
          parts.push({
            item_type: 'RAM',
            brand: '',
            model: '',
            specs: tok,
            serial_number: '',
            date_purchased: datePurchased
          });
        } else if (/\b(motherboard|mobo|\bmb\b|h310|h81|b450|b550|z170|z370|z490)\b/i.test(lowerTok)) {
          parts.push({
            item_type: 'Motherboard',
            brand: '',
            model: tok,
            specs: '',
            serial_number: '',
            date_purchased: datePurchased
          });
        } else {
          primarySpecs.push(tok);
        }
      });

      specs = primarySpecs.join(', ');
    }

    if (caseVal) {
      parts.push({
        item_type: 'Case',
        brand: caseVal,
        model: '',
        specs: '',
        serial_number: '',
        date_purchased: datePurchased
      });
    }

    if (!itemMatch && !brandMatch && !modelMatch && !specsMatch && !serialMatch) {
      const cleanedWhole = cleanParsedValue(seg);
      if (cleanedWhole) {
        itemType = normalizeCategoryType(fallbackType || 'Component');
        specs = cleanedWhole;
      }
    }

    if (itemType || brand || model || specs || serialNumber) {
      parts.push({
        item_type: itemType,
        brand,
        model,
        specs,
        serial_number: serialNumber,
        date_purchased: datePurchased
      });
    }
  });

  const seen = new Set();
  return parts.filter(p => {
    const key = `${p.item_type}|${p.brand}|${p.model}|${p.specs}|${p.serial_number}|${p.date_purchased}`.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function extractSheetStream(sheet) {
  const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
  if (!matrix || !matrix.length) return [];

  let invHeaders = null;
  let repairHeaders = null;
  const stream = [];

  for (let i = 0; i < matrix.length; i++) {
    const rawCells = matrix[i].map(c => String(c || '').trim());
    if (rawCells.every(c => c === '')) continue;

    const normCells = rawCells.map(c => c.toLowerCase().replace(/[\s\-]+/g, '_'));

    const invMatches = ['property_name', 'property_code', 'description', 'loc', 'department'].filter(t => normCells.includes(t)).length;
    if (invMatches >= 2) {
      invHeaders = normCells.map((h, idx) => h || `col_${idx}`);
      repairHeaders = null;
      continue;
    }

    const repairMatches = ['date', 'item', 'description', 'remarks'].filter(t => normCells.includes(t)).length;
    if (repairMatches >= 3) {
      repairHeaders = normCells.map((h, idx) => h || `col_${idx}`);
      continue;
    }

    if (repairHeaders) {
      const obj = {};
      repairHeaders.forEach((h, idx) => {
        obj[h] = rawCells[idx] || '';
      });
      stream.push({ kind: 'repair', row: obj });
    } else if (invHeaders) {
      const obj = {};
      invHeaders.forEach((h, idx) => {
        obj[h] = rawCells[idx] || '';
      });
      stream.push({ kind: 'inventory', row: obj });
    }
  }

  return stream;
}

async function handleSpreadsheetImport(e) {
  e.preventDefault();
  if (!isAdmin()) return alert('Admin access required.');

  const fileInput = document.getElementById('import-file-input');
  const statusBox = document.getElementById('import-status-box');
  const submitBtn = document.getElementById('import-submit-btn');
  const file = fileInput?.files?.[0];

  if (!file) return alert('Please select a spreadsheet file first.');
  if (typeof XLSX === 'undefined') return alert('Spreadsheet parser (SheetJS) failed to load.');

  submitBtn.disabled = true;
  statusBox.innerText = 'Reading spreadsheet...';

  try {
    if (!technicians.length) {
      await loadTechnicians();
    }

    const knownTechNames = new Set(
      (technicians || []).map(t => String(t.name || '').trim().toLowerCase()).filter(Boolean)
    );

    const resolveTechnician = (rawTech) => {
      const cleaned = String(rawTech || '').trim();
      if (!cleaned) return 'N/A';
      return knownTechNames.has(cleaned.toLowerCase()) ? cleaned : 'N/A';
    };

    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array' });

    if (!workbook.SheetNames || !workbook.SheetNames.length) {
      statusBox.innerText = 'No sheets found in the spreadsheet.';
      submitBtn.disabled = false;
      return;
    }

    const groupedPCs = new Map();

    const ensurePCGroup = (nameVal, codeVal, meta = {}) => {
      const validName = !isIgnoredComputerLabel(nameVal) ? String(nameVal).trim() : '';
      const validCode = !isIgnoredComputerLabel(codeVal) ? String(codeVal).trim() : '';
      if (!validName && !validCode) return '';

      const resolvedName = validName || validCode;
      const resolvedCode = validCode || validName;

      for (const [existingKey, existingGroup] of groupedPCs.entries()) {
        if (
          (existingGroup.computer.property_code && existingGroup.computer.property_code.toLowerCase() === resolvedCode.toLowerCase()) ||
          (existingGroup.computer.property_name && existingGroup.computer.property_name.toLowerCase() === resolvedName.toLowerCase()) ||
          existingGroup.computer.property_name.toLowerCase() === resolvedCode.toLowerCase() ||
          existingGroup.computer.property_code.toLowerCase() === resolvedName.toLowerCase()
        ) {
          return existingKey;
        }
      }

      const groupKey = (resolvedCode || resolvedName).toLowerCase();
      groupedPCs.set(groupKey, {
        computer: {
          property_name: resolvedName,
          property_code: resolvedCode,
          location: meta.location || '',
          department: meta.department || '',
          drp1: meta.drp1 || '',
          drp2: meta.drp2 || ''
        },
        parts: [],
        seenParts: new Set(),
        repairs: []
      });
      return groupKey;
    };

    workbook.SheetNames.forEach(sheetName => {
      const sheet = workbook.Sheets[sheetName];
      const stream = extractSheetStream(sheet);
      let sheetPcKey = '';

      const tabPcName = !isIgnoredComputerLabel(sheetName) ? String(sheetName).trim() : '';

      stream.forEach(entryItem => {
        if (entryItem.kind === 'inventory') {
          const r = normalizeRowKeys(entryItem.row);
          const pcCode = pickField(r, ['property_code', 'pc_code', 'code']);
          const pcName = pickField(r, ['property_name', 'pc_name', 'computer_name', 'name']);

          const groupKey = ensurePCGroup(pcName, pcCode, {
            location: pickField(r, ['location', 'loc', 'room']),
            department: pickField(r, ['department', 'dept']),
            drp1: pickField(r, ['drp1', 'drp_1']),
            drp2: pickField(r, ['drp2', 'drp_2'])
          });

          if (!groupKey) return;
          sheetPcKey = groupKey;

          const groupEntry = groupedPCs.get(groupKey);
          const descText = pickField(r, ['description', 'desc', 'specs', 'specifications']);
          const explicitType = pickField(r, ['item_type', 'part_type', 'component_type', 'type']);
          const sharedMeta = {
            brand: pickField(r, ['brand', 'part_brand']),
            model: pickField(r, ['model', 'part_model']),
            serial: pickField(r, ['serial_number', 'serial_no', 'serial', 'sn']),
            date: pickField(r, ['date_purchased', 'purchase_date', 'date'])
          };

          const parsedParts = parsePartsFromDescription(descText, explicitType, sharedMeta);
          if (parsedParts.length > 0) {
            parsedParts.forEach(part => {
              const partKey = `${part.item_type}|${part.brand}|${part.model}|${part.specs}|${part.serial_number}|${part.date_purchased}`.toLowerCase();
              if (!groupEntry.seenParts.has(partKey)) {
                groupEntry.seenParts.add(partKey);
                groupEntry.parts.push(part);
              }
            });
          } else if (explicitType || sharedMeta.brand || sharedMeta.model || sharedMeta.serial) {
            const part = {
              item_type: normalizeCategoryType(explicitType || 'Component'),
              brand: cleanParsedValue(sharedMeta.brand),
              model: cleanParsedValue(sharedMeta.model),
              specs: '',
              serial_number: cleanParsedValue(sharedMeta.serial),
              date_purchased: formatCleanDate(sharedMeta.date)
            };
            const partKey = `${part.item_type}|${part.brand}|${part.model}|${part.specs}|${part.serial_number}|${part.date_purchased}`.toLowerCase();
            if (!groupEntry.seenParts.has(partKey)) {
              groupEntry.seenParts.add(partKey);
              groupEntry.parts.push(part);
            }
          }
        } else if (entryItem.kind === 'repair') {
          const r = normalizeRowKeys(entryItem.row);
          const repairDate = pickField(r, ['date', 'log_date', 'repair_date']);
          const repairItem = pickField(r, ['item', 'repair_item', 'issue', 'problem']);
          const repairDesc = pickField(r, ['description', 'repair_description', 'work_done', 'action_taken']);
          const rawTech = pickField(r, ['remarks', 'technician', 'tech', 'tech_name', 'technician_name', 'assigned_to']);

          if (!repairDate && !repairItem && !repairDesc && !rawTech) return;
          if (repairItem.toLowerCase() === 'item' && repairDesc.toLowerCase() === 'description') return;

          const repairObj = {
            log_date: formatCleanDate(repairDate),
            item: repairItem || 'Maintenance / Work',
            description: repairDesc || '-',
            remarks: resolveTechnician(rawTech)
          };

          let targetKey = sheetPcKey;
          if (!targetKey && tabPcName) {
            targetKey = ensurePCGroup(tabPcName, '');
            sheetPcKey = targetKey;
          }

          if (targetKey && groupedPCs.has(targetKey)) {
            groupedPCs.get(targetKey).repairs.push(repairObj);
          }
        }
      });
    });

    const entries = Array.from(groupedPCs.values());
    if (!entries.length) {
      statusBox.innerText = 'No valid workstation rows found.';
      submitBtn.disabled = false;
      return;
    }

    let createdPCs = 0;
    let skippedPCs = 0;
    let createdParts = 0;
    let createdRepairs = 0;

    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      statusBox.innerText = `Processing ${i + 1} of ${entries.length} (${entry.computer.property_name})...`;

      const existingComp = inventory.find(c =>
        (c.property_code && entry.computer.property_code && c.property_code.trim().toLowerCase() === entry.computer.property_code.trim().toLowerCase()) ||
        (c.property_name && entry.computer.property_name && c.property_name.trim().toLowerCase() === entry.computer.property_name.trim().toLowerCase()) ||
        (c.property_name && entry.computer.property_code && c.property_name.trim().toLowerCase() === entry.computer.property_code.trim().toLowerCase()) ||
        (c.property_code && entry.computer.property_name && c.property_code.trim().toLowerCase() === entry.computer.property_name.trim().toLowerCase())
      );

      if (existingComp) {
        const existingId = getId(existingComp);
        const existingHistory = existingComp.history || [];

        for (const repair of entry.repairs) {
          const isDuplicateRepair = existingHistory.some(h =>
            String(h.log_date || '').trim().toLowerCase() === String(repair.log_date || '').trim().toLowerCase() &&
            String(h.item || '').trim().toLowerCase() === String(repair.item || '').trim().toLowerCase() &&
            String(h.description || '').trim().toLowerCase() === String(repair.description || '').trim().toLowerCase()
          );

          if (!isDuplicateRepair) {
            const repairRes = await fetch('/api/repair-logs', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                computer_id: existingId,
                ...repair
              })
            });
            if (repairRes.ok) createdRepairs++;
          }
        }

        skippedPCs++;
        continue;
      }

      const compRes = await fetch('/api/computers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(entry.computer)
      });

      if (compRes.status === 401 || compRes.status === 403) {
        throw new Error('Admin access required.');
      }
      if (!compRes.ok) {
        throw new Error(`Failed to create workstation "${entry.computer.property_name}".`);
      }

      const createdComp = await compRes.json();
      const computerId = getId(createdComp.data || createdComp);
      createdPCs++;

      for (const part of entry.parts) {
        const partRes = await fetch('/api/components', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            computer_id: computerId,
            ...part
          })
        });

        if (partRes.ok) {
          createdParts++;
        }
      }

      for (const repair of entry.repairs) {
        const repairRes = await fetch('/api/repair-logs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            computer_id: computerId,
            ...repair
          })
        });

        if (repairRes.ok) {
          createdRepairs++;
        }
      }
    }

    await loadInventory();
    recordHistoryAction(
      'Imported Spreadsheet',
      file.name,
      `Added ${createdPCs} PC(s), ${createdParts} part(s), ${createdRepairs} repair(s)`
    );
    statusBox.innerText = `Done! Added ${createdPCs} PC(s), skipped ${skippedPCs} existing PC(s), added ${createdParts} part(s), and ${createdRepairs} repair log(s).`;
    setTimeout(() => closeModal('import-modal'), 1200);
  } catch (err) {
    console.error('Import error:', err);
    statusBox.innerText = `Import failed: ${err.message}`;
  } finally {
    submitBtn.disabled = false;
  }
}

/* DATA LOADERS & RENDERERS */
async function loadInventory() {
  const res = await fetch('/api/inventory');
  inventory = await res.json();
  populateInventoryFilters();
  filterData();
  calculateLocalStats();
}

async function loadTechnicians() {
  const res = await fetch('/api/technicians');
  technicians = await res.json();
  populateTechDropdown();
  renderTechManageList();
  calculateLocalStats();
}

function populateTechDropdown() {
  const select = document.getElementById('repair-remarks');
  if (!select) return;
  select.innerHTML = '<option value="" disabled selected>-- Select Technician --</option>';
  technicians.forEach(t => {
    const opt = document.createElement('option');
    opt.value = t.name;
    opt.textContent = t.name;
    select.appendChild(opt);
  });
}

function renderTechManageList() {
  const list = document.getElementById('tech-manage-list');
  if (!list) return;
  list.innerHTML = technicians.length ? '' : '<li style="text-align:center; padding:0.5rem; color:#94a3b8;">No technicians found.</li>';

  technicians.forEach(t => {
    const techId = getId(t);
    const li = document.createElement('li');
    li.className = 'tech-item';
    li.style.cssText = 'display: flex; justify-content: space-between; align-items: center; padding: 0.5rem 0; border-bottom: 1px solid #e2e8f0;';

    li.innerHTML = `
      <span>👤 ${escapeHtmlText(t.name)}</span>
      ${isAdmin() ? `<button type="button" class="btn btn-sm btn-danger" style="padding: 2px 8px; cursor: pointer;" onclick="deleteTech('${techId}')">❌</button>` : ''}
    `;
    list.appendChild(li);
  });
}

async function deleteTech(id) {
  if (!isAdmin()) return alert('Admin access required.');
  const techObj = technicians.find(t => getId(t) === String(id));
  const techName = techObj?.name || id;
  if (confirm('Remove this technician?')) {
    const res = await fetch(`/api/technicians/${id}`, { method: 'DELETE' });
    if (res.status === 401 || res.status === 403) return alert('Admin access required.');
    recordHistoryAction('Deleted Technician', techName, 'Removed from technician roster');
    loadTechnicians();
  }
}

function filterData() {
  const queryInput = document.getElementById('search-input');
  const query = queryInput ? queryInput.value.toLowerCase().trim() : '';
  let filtered = inventory;

  if (selectedDepartment !== 'ALL') {
    filtered = filtered.filter(i => (i.department || '').trim() === selectedDepartment);
  }

  if (selectedLocation !== 'ALL') {
    filtered = filtered.filter(i => (i.location || '').trim() === selectedLocation);
  }

  if (query) {
    filtered = filtered.filter(i => {
      const matchesPC =
        (i.property_code || '').toLowerCase().includes(query) ||
        (i.property_name || '').toLowerCase().includes(query) ||
        (i.location || '').toLowerCase().includes(query) ||
        (i.department || '').toLowerCase().includes(query) ||
        (i.drp1 || '').toLowerCase().includes(query) ||
        (i.drp2 || '').toLowerCase().includes(query);

      const matchesPart = (i.parts || []).some(p =>
        (p.item_type || '').toLowerCase().includes(query) ||
        (p.brand || '').toLowerCase().includes(query) ||
        (p.model || '').toLowerCase().includes(query) ||
        (p.specs || '').toLowerCase().includes(query) ||
        (p.serial_number || '').toLowerCase().includes(query)
      );

      const matchesRepair = (i.history || []).some(h =>
        (h.item || '').toLowerCase().includes(query) ||
        (h.description || '').toLowerCase().includes(query) ||
        (h.remarks || '').toLowerCase().includes(query)
      );

      return matchesPC || matchesPart || matchesRepair;
    });
  }

  const deptSelect = document.getElementById('department-filter');
  const locSelect = document.getElementById('location-filter');
  if (deptSelect) deptSelect.value = selectedDepartment;
  if (locSelect) locSelect.value = selectedLocation;
  renderActiveFilterChips();

  filtered.sort((a, b) =>
    (a.property_name || '').localeCompare(b.property_name || '', undefined, { numeric: true, sensitivity: 'base' })
  );

  render(filtered);
}

function formatPartSpecsAndSN(p) {
  const cleanSpecs = cleanParsedValue(p.specs);
  const cleanSN = cleanParsedValue(p.serial_number);
  if (cleanSpecs && cleanSN) return `${cleanSpecs} (SN: ${cleanSN})`;
  if (cleanSpecs) return cleanSpecs;
  if (cleanSN) return `(SN: ${cleanSN})`;
  return '';
}

function buildWorkstationDetailsHtml(item) {
  const itemId = getId(item);
  const actionHeader = isAdmin() ? '<th>Action</th>' : '';
  const tableColspan = isAdmin() ? 5 : 4;

  const uniqueParts = [];
  const seenPartKeys = new Set();
  (item.parts || []).forEach(p => {
    const key = `${p.item_type || ''}|${p.brand || ''}|${p.model || ''}|${cleanParsedValue(p.specs)}|${cleanParsedValue(p.serial_number)}|${p.date_purchased || ''}`.toLowerCase();
    if (!seenPartKeys.has(key)) {
      seenPartKeys.add(key);
      uniqueParts.push(p);
    }
  });

  const sortedParts = sortPartsByType(uniqueParts);

  const partsRows = sortedParts.map(p => {
    const partId = getId(p);
    const brandModel = `${p.brand || ''} ${p.model || ''}`.trim();
    const specsAndSN = formatPartSpecsAndSN(p);
    return `
      <tr>
        <td><strong>${escapeHtmlText(p.item_type || '-')}</strong></td>
        <td>${escapeHtmlText(brandModel)}</td>
        <td>${escapeHtmlText(specsAndSN)}</td>
        <td>${escapeHtmlText(p.date_purchased || '-')}</td>
        ${isAdmin() ? `
          <td style="white-space: nowrap;">
            <button type="button" class="btn btn-sm btn-warning" onclick="editPart('${itemId}', '${partId}')">✏️</button>
            <button type="button" class="btn btn-sm btn-danger" onclick="deletePart('${partId}')">❌</button>
          </td>
        ` : ''}
      </tr>
    `;
  }).join('');

  const repairRows = (item.history || []).map(h => {
    const repairId = getId(h);
    return `
      <tr>
        <td>${escapeHtmlText(h.log_date || '-')}</td>
        <td><strong>${escapeHtmlText(h.item || '-')}</strong></td>
        <td>${escapeHtmlText(h.description || '-')}</td>
        <td>${escapeHtmlText(h.remarks || '-')}</td>
        ${isAdmin() ? `
          <td style="white-space: nowrap;">
            <button type="button" class="btn btn-sm btn-warning" onclick="editRepair('${itemId}', '${repairId}')">✏️</button>
            <button type="button" class="btn btn-sm btn-danger" onclick="deleteRepair('${repairId}')">❌</button>
          </td>
        ` : ''}
      </tr>
    `;
  }).join('');

  return `
    <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 1rem; margin-bottom: 1.25rem;">
      <div class="device-meta">
        <div class="meta-item"><label>CODE</label><span>${escapeHtmlText(item.property_code || '-')}</span></div>
        <div class="meta-item"><label>NAME</label><span>${escapeHtmlText(item.property_name || '-')}</span></div>
        <div class="meta-item"><label>LOCATION</label><span>${escapeHtmlText(item.location || '-')}</span></div>
        <div class="meta-item"><label>DEPT</label><span>${escapeHtmlText(item.department || '-')}</span></div>
        <div class="meta-item"><label>DRP 1</label><span>${escapeHtmlText(item.drp1 || '-')}</span></div>
        <div class="meta-item"><label>DRP 2</label><span>${escapeHtmlText(item.drp2 || '-')}</span></div>
      </div>
    </div>

    <div class="sub-header" style="display: flex; justify-content: space-between; align-items: center;">
      <h4 style="margin: 0;">Parts & Peripherals</h4>
      ${isAdmin() ? `<button type="button" class="btn btn-sm btn-outline" onclick="openPartModal('${itemId}')">+ Add Part</button>` : ''}
    </div>
    <table>
      <thead><tr><th>Type</th><th>Brand/Model</th><th>Specs / SN</th><th>Date</th>${actionHeader}</tr></thead>
      <tbody>${partsRows || `<tr><td colspan="${tableColspan}">No parts recorded.</td></tr>`}</tbody>
    </table>

    <div class="sub-header" style="display: flex; justify-content: space-between; align-items: center; margin-top: 1.25rem;">
      <h4 style="margin: 0;">🛠️ Maintenance & Repair History</h4>
      ${isAdmin() ? `<button type="button" class="btn btn-sm btn-outline" onclick="openRepairModal('${itemId}')">+ Log Repair</button>` : ''}
    </div>
    <table>
      <thead><tr><th>Date</th><th>Item</th><th>Description</th><th>Tech</th>${actionHeader}</tr></thead>
      <tbody>${repairRows || `<tr><td colspan="${tableColspan}">No repair logs recorded.</td></tr>`}</tbody>
    </table>
  `;
}

function openWorkstationDetailsModal(id) {
  const item = inventory.find(c => getId(c) === String(id));
  if (!item) return;

  activeDetailsCompId = getId(item);
  const titleEl = document.getElementById('details-modal-title');
  const contentEl = document.getElementById('workstation-details-content');

  if (titleEl) {
    titleEl.innerText = `🖥️ ${item.property_name || 'Workstation'} (${item.property_code || 'No Code'})`;
  }
  if (contentEl) {
    contentEl.innerHTML = buildWorkstationDetailsHtml(item);
  }

  openModal('workstation-details-modal');
}

function refreshActiveDetailsModal() {
  if (!activeDetailsCompId) return;
  const modal = document.getElementById('workstation-details-modal');
  if (!modal || !modal.classList.contains('active')) return;
  const updated = inventory.find(c => getId(c) === String(activeDetailsCompId));
  if (!updated) {
    closeModal('workstation-details-modal');
    return;
  }
  const contentEl = document.getElementById('workstation-details-content');
  if (contentEl) {
    contentEl.innerHTML = buildWorkstationDetailsHtml(updated);
  }
}

function render(data) {
  const container = document.getElementById('inventory-list');
  if (!container) return;
  container.innerHTML = data.length ? '' : '<p style="text-align:center; padding: 2rem;">No records found.</p>';

  data.forEach(item => {
    const itemId = getId(item);
    const card = document.createElement('div');
    card.className = 'device-card';
    card.style.cursor = 'pointer';
    card.onclick = () => openWorkstationDetailsModal(itemId);

    card.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 12px;">
        <div class="device-meta" style="flex: 1;">
          <div class="meta-item"><label>CODE</label><span>${escapeHtmlText(item.property_code || '-')}</span></div>
          <div class="meta-item"><label>NAME</label><span>${escapeHtmlText(item.property_name || '-')}</span></div>
          <div class="meta-item"><label>LOCATION</label><span>${escapeHtmlText(item.location || '-')}</span></div>
          <div class="meta-item"><label>DEPT</label><span>${escapeHtmlText(item.department || '-')}</span></div>
          <div class="meta-item"><label>DRP 1</label><span>${escapeHtmlText(item.drp1 || '-')}</span></div>
          <div class="meta-item"><label>DRP 2</label><span>${escapeHtmlText(item.drp2 || '-')}</span></div>
        </div>
        ${isAdmin() ? `
          <div class="card-actions" onclick="event.stopPropagation()">
            <button type="button" class="btn btn-sm btn-outline" onclick="openLabelPrintModal('${itemId}')" title="Print QR Property Sticker">🏷️ Label</button>
            <button type="button" class="btn btn-sm btn-secondary" onclick="cloneWorkstation('${itemId}')">📑 Clone</button>
            <button type="button" class="btn btn-sm btn-warning" onclick="editWorkstation('${itemId}')">✏️ Edit</button>
            <button type="button" class="btn btn-sm btn-danger" onclick="deleteComp('${itemId}')">Delete Unit</button>
          </div>
        ` : ''}
      </div>
    `;
    container.appendChild(card);
  });
}

/* EDIT/OPEN/CLONE HANDLERS */
function openPartModal(compId) {
  if (!isAdmin()) return alert('Admin access required.');
  document.getElementById('part-id').value = '';
  document.getElementById('part-comp-id').value = compId;
  document.getElementById('part-modal-title').innerText = 'Add Part';
  openModal('part-modal');
}

function openRepairModal(compId) {
  if (!isAdmin()) return alert('Admin access required.');
  document.getElementById('repair-id').value = '';
  document.getElementById('repair-comp-id').value = compId;
  document.getElementById('repair-modal-title').innerText = 'Log Repair';
  openModal('repair-modal');
}

function openTechModal() {
  if (!isAdmin()) return alert('Admin access required.');
  openModal('tech-modal');
}

function cloneWorkstation(id) {
  if (!isAdmin()) return alert('Admin access required.');
  const item = inventory.find(c => getId(c) === id);
  if (!item) return;

  document.getElementById('edit-comp-id').value = '';
  const cloneFromInput = document.getElementById('clone-from-comp-id');
  if (cloneFromInput) cloneFromInput.value = getId(item);

  document.getElementById('prop-name').value = `${item.property_name || ''} Copy`.trim();
  document.getElementById('prop-code').value = item.property_code ? `${item.property_code}-COPY` : '';
  document.getElementById('prop-loc').value = item.location || '';
  document.getElementById('prop-dept').value = item.department || '';
  document.getElementById('prop-drp1').value = item.drp1 || '';
  document.getElementById('prop-drp2').value = item.drp2 || '';

  const cloneRow = document.getElementById('clone-parts-row');
  const cloneCheckbox = document.getElementById('clone-parts-checkbox');
  if (cloneRow) cloneRow.style.display = 'block';
  if (cloneCheckbox) cloneCheckbox.checked = true;

  document.getElementById('workstation-modal-title').innerText = `Clone Workstation (${item.property_name || 'Unit'})`;
  openModal('workstation-modal');
}

function editWorkstation(id) {
  if (!isAdmin()) return alert('Admin access required.');
  const item = inventory.find(c => getId(c) === id);
  if (!item) return;

  document.getElementById('edit-comp-id').value = getId(item);
  const cloneFromInput = document.getElementById('clone-from-comp-id');
  if (cloneFromInput) cloneFromInput.value = '';
  const cloneRow = document.getElementById('clone-parts-row');
  if (cloneRow) cloneRow.style.display = 'none';

  document.getElementById('prop-name').value = item.property_name || '';
  document.getElementById('prop-code').value = item.property_code || '';
  document.getElementById('prop-loc').value = item.location || '';
  document.getElementById('prop-dept').value = item.department || '';
  document.getElementById('prop-drp1').value = item.drp1 || '';
  document.getElementById('prop-drp2').value = item.drp2 || '';

  document.getElementById('workstation-modal-title').innerText = 'Edit Workstation';
  openModal('workstation-modal');
}

function editPart(compId, partId) {
  if (!isAdmin()) return alert('Admin access required.');
  const comp = inventory.find(c => getId(c) === compId);
  if (!comp) return;
  const part = (comp.parts || []).find(p => getId(p) === partId);
  if (!part) return;

  const typeSelect = document.getElementById('part-type');
  const partTypeVal = part.item_type || '';
  if (typeSelect && partTypeVal) {
    const exists = Array.from(typeSelect.options).some(
      opt => opt.value.toLowerCase() === partTypeVal.toLowerCase()
    );
    if (!exists) {
      const customOpt = document.createElement('option');
      customOpt.value = partTypeVal;
      customOpt.textContent = partTypeVal;
      typeSelect.appendChild(customOpt);
    }
  }

  document.getElementById('part-id').value = getId(part);
  document.getElementById('part-comp-id').value = compId;
  if (typeSelect) typeSelect.value = partTypeVal;
  document.getElementById('part-brand').value = part.brand || '';
  document.getElementById('part-model').value = part.model || '';
  document.getElementById('part-date').value = part.date_purchased || '';
  document.getElementById('part-sn').value = part.serial_number || '';
  document.getElementById('part-specs').value = part.specs || '';

  document.getElementById('part-modal-title').innerText = 'Edit Part';
  openModal('part-modal');
}

function editRepair(compId, repairId) {
  if (!isAdmin()) return alert('Admin access required.');
  const comp = inventory.find(c => getId(c) === compId);
  if (!comp) return;
  const log = (comp.history || []).find(h => getId(h) === repairId);
  if (!log) return;

  document.getElementById('repair-id').value = getId(log);
  document.getElementById('repair-comp-id').value = compId;
  document.getElementById('repair-date').value = log.log_date || '';
  document.getElementById('repair-item').value = log.item || '';
  document.getElementById('repair-desc').value = log.description || '';
  document.getElementById('repair-remarks').value = log.remarks || '';

  document.getElementById('repair-modal-title').innerText = 'Edit Repair Log';
  openModal('repair-modal');
}

/* DELETE OPERATIONS */
function refreshAfterLocalMutation() {
  populateInventoryFilters();
  filterData();
  calculateLocalStats();
  refreshActiveDetailsModal();
}

async function deleteAllPCs() {
  if (!isAdmin()) return alert('Admin access required.');
  if (!inventory.length) return alert('There are no PCs to delete.');

  const countBeforeDelete = inventory.length;
  if (!confirm(`Are you sure you want to delete ALL ${countBeforeDelete} PC(s) and their recorded parts/repairs? This cannot be undone.`)) {
    return;
  }

  const btn = document.getElementById('delete-all-pcs-btn');
  const originalText = btn ? btn.innerText : '';
  if (btn) {
    btn.disabled = true;
    btn.innerText = '⏳ Deleting...';
  }

  try {
    const ids = [...inventory].map(item => getId(item)).filter(Boolean);
    const batchSize = 10;

    for (let i = 0; i < ids.length; i += batchSize) {
      const chunk = ids.slice(i, i + batchSize);
      if (btn) {
        btn.innerText = `⏳ Deleting ${Math.min(i + chunk.length, ids.length)}/${ids.length}...`;
      }

      const results = await Promise.all(
        chunk.map(id => fetch(`/api/computers/${id}`, { method: 'DELETE' }))
      );

      if (results.some(res => res.status === 401 || res.status === 403)) {
        alert('Admin access required.');
        break;
      }
    }

    closeModal('workstation-details-modal');
    await loadInventory();
    recordHistoryAction('Deleted All PCs', `${countBeforeDelete} Workstations`, 'Bulk deleted all workstations');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerText = originalText || '🗑️ Delete All PC';
    }
  }
}

async function deleteComp(id) {
  if (!isAdmin()) return alert('Admin access required.');
  const targetComp = inventory.find(c => getId(c) === String(id));
  const targetLabel = targetComp ? `${targetComp.property_name || ''} (${targetComp.property_code || ''})`.trim() : id;
  if (!confirm('Delete workstation?')) return;

  const res = await fetch(`/api/computers/${id}`, { method: 'DELETE' });
  if (res.status === 401 || res.status === 403) return alert('Admin access required.');
  if (!res.ok) return alert('Failed to delete workstation.');

  inventory = inventory.filter(c => getId(c) !== id);
  if (activeDetailsCompId === String(id)) {
    closeModal('workstation-details-modal');
  }
  recordHistoryAction('Deleted Workstation', targetLabel, 'Removed workstation unit');
  refreshAfterLocalMutation();
}

async function deletePart(id) {
  if (!isAdmin()) return alert('Admin access required.');
  let partLabel = id;
  inventory.forEach(comp => {
    const found = (comp.parts || []).find(p => getId(p) === String(id));
    if (found) {
      const unitName = comp.property_name || comp.property_code || '';
      const partName = `${found.item_type || 'Part'} ${[found.brand, found.model].filter(Boolean).join(' ')}`.trim();
      partLabel = unitName ? `${unitName} — ${partName}` : partName;
    }
  });
  if (!confirm('Delete part?')) return;

  const res = await fetch(`/api/components/${id}`, { method: 'DELETE' });
  if (res.status === 401 || res.status === 403) return alert('Admin access required.');
  if (!res.ok) return alert('Failed to delete part.');

  inventory = inventory.map(comp => ({
    ...comp,
    parts: (comp.parts || []).filter(p => getId(p) !== id)
  }));
  recordHistoryAction('Deleted Part', partLabel, 'Removed part from workstation');
  refreshAfterLocalMutation();
}

async function deleteRepair(id) {
  if (!isAdmin()) return alert('Admin access required.');
  let repairLabel = id;
  inventory.forEach(comp => {
    const found = (comp.history || []).find(h => getId(h) === String(id));
    if (found) {
      const unitName = comp.property_name || comp.property_code || '';
      repairLabel = unitName ? `${unitName} — ${found.item || 'Repair'}` : (found.item || 'Repair');
    }
  });
  if (!confirm('Delete log?')) return;

  const res = await fetch(`/api/repair-logs/${id}`, { method: 'DELETE' });
  if (res.status === 401 || res.status === 403) return alert('Admin access required.');
  if (!res.ok) return alert('Failed to delete repair log.');

  inventory = inventory.map(comp => ({
    ...comp,
    history: (comp.history || []).filter(h => getId(h) !== id)
  }));
  recordHistoryAction('Deleted Repair', repairLabel, 'Removed repair log entry');
  refreshAfterLocalMutation();
}

/* QR / PROPERTY LABEL PRINT VIEW */
function getCurrentlyFilteredWorkstations() {
  const query = (document.getElementById('search-input')?.value || '').toLowerCase().trim();
  let filtered = [...inventory];

  if (selectedDepartment !== 'ALL') {
    filtered = filtered.filter(i => (i.department || '').trim() === selectedDepartment);
  }
  if (selectedLocation !== 'ALL') {
    filtered = filtered.filter(i => (i.location || '').trim() === selectedLocation);
  }
  if (query) {
    filtered = filtered.filter(i =>
      (i.property_code || '').toLowerCase().includes(query) ||
      (i.property_name || '').toLowerCase().includes(query) ||
      (i.location || '').toLowerCase().includes(query) ||
      (i.department || '').toLowerCase().includes(query)
    );
  }

  return filtered.sort((a, b) =>
    (a.property_name || '').localeCompare(b.property_name || '', undefined, { numeric: true, sensitivity: 'base' })
  );
}

function formatPartForQr(part) {
  const typeLabel = (part.item_type || 'Part').trim();
  const brand = cleanParsedValue(part.brand);
  const model = cleanParsedValue(part.model);
  const specs = cleanParsedValue(part.specs);

  const brandModel = [brand, model].filter(Boolean).join(' ').trim();
  const combined = [brandModel, specs].filter(Boolean).join(' - ').trim();
  const shortDetails = combined.length > 48 ? `${combined.slice(0, 45)}...` : combined;

  return `${typeLabel}: ${shortDetails || 'N/A'}`;
}

function buildQrPayloadText(unit) {
  const lines = [
    '168 ASSET',
    `Code: ${unit.property_code || 'N/A'}`,
    `Name: ${unit.property_name || 'N/A'}`,
    `Dept: ${unit.department || 'N/A'}`,
    `Loc: ${unit.location || 'N/A'}`
  ];

  const uniqueParts = [];
  const seenPartKeys = new Set();
  (unit.parts || []).forEach(p => {
    const key = `${p.item_type || ''}|${p.brand || ''}|${p.model || ''}|${cleanParsedValue(p.specs)}`.toLowerCase();
    if (!seenPartKeys.has(key)) {
      seenPartKeys.add(key);
      uniqueParts.push(p);
    }
  });

  const sortedParts = sortPartsByType(uniqueParts);
  let payload = lines.join('\n');

  for (const part of sortedParts) {
    const line = formatPartForQr(part);
    if ((payload + '\n' + line).length > 320) break;
    payload += '\n' + line;
  }

  return payload;
}

function openLabelPrintModal(singleCompId = null) {
  if (!isAdmin()) return alert('Admin access required.');
  if (singleCompId) {
    const unit = inventory.find(c => getId(c) === singleCompId);
    if (!unit) return alert('Workstation not found.');
    currentLabelUnits = [unit];
  } else {
    currentLabelUnits = getCurrentlyFilteredWorkstations();
    if (!currentLabelUnits.length) return alert('No workstations available to print.');
  }

  const titleEl = document.getElementById('label-modal-title');
  if (titleEl) {
    titleEl.innerText = currentLabelUnits.length === 1
      ? `🏷️ Property Label — ${currentLabelUnits[0].property_name || currentLabelUnits[0].property_code}`
      : `🏷️ Print Property Labels (${currentLabelUnits.length} Units)`;
  }

  renderLabelPreviewGrid();
  openModal('label-print-modal');
}

function refreshLabelPreviewSize() {
  renderLabelPreviewGrid();
}

function renderLabelPreviewGrid() {
  const container = document.getElementById('label-print-preview');
  if (!container) return;

  const sizeMode = document.getElementById('label-size-select')?.value || 'standard';
  const qrSize = sizeMode === 'compact' ? 84 : 104;

  container.innerHTML = '';

  currentLabelUnits.forEach((unit, index) => {
    const sticker = document.createElement('div');
    sticker.className = 'property-sticker-card';
    sticker.style.cssText = `
      background: #ffffff;
      border: 2px solid #0f172a;
      border-radius: 6px;
      padding: ${sizeMode === 'compact' ? '8px 10px' : '12px 14px'};
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      color: #0f172a;
      font-family: Arial, Helvetica, sans-serif;
    `;

    sticker.innerHTML = `
      <div style="flex: 1; min-width: 0;">
        <div style="font-size: 0.65rem; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #475569; border-bottom: 1px solid #cbd5e1; padding-bottom: 3px; margin-bottom: 5px;">
          168 IT ASSET TAG
        </div>
        <div style="font-size: ${sizeMode === 'compact' ? '0.95rem' : '1.1rem'}; font-weight: 800; line-height: 1.2; word-break: break-word;">
          ${escapeHtmlText(unit.property_code || 'NO CODE')}
        </div>
        <div style="font-size: ${sizeMode === 'compact' ? '0.8rem' : '0.9rem'}; font-weight: 600; color: #1e293b; margin-top: 2px; word-break: break-word;">
          ${escapeHtmlText(unit.property_name || '-')}
        </div>
        <div style="font-size: 0.75rem; color: #334155; margin-top: 6px; line-height: 1.35;">
          <div><strong>Dept:</strong> ${escapeHtmlText(unit.department || '-')}</div>
          <div><strong>Loc:</strong> ${escapeHtmlText(unit.location || '-')}</div>
        </div>
      </div>
      <div id="sticker-qr-${index}" style="flex-shrink: 0; width: ${qrSize + 12}px; height: ${qrSize + 12}px; padding: 6px; background: #ffffff; box-sizing: border-box; display: flex; align-items: center; justify-content: center;"></div>
    `;

    container.appendChild(sticker);

    const qrTarget = document.getElementById(`sticker-qr-${index}`);
    if (qrTarget && typeof QRCode !== 'undefined') {
      new QRCode(qrTarget, {
        text: buildQrPayloadText(unit),
        width: qrSize,
        height: qrSize,
        colorDark: '#0f172a',
        colorLight: '#ffffff',
        correctLevel: QRCode.CorrectLevel.L
      });
    }
  });
}

function printPropertyLabels() {
  if (!isAdmin()) return alert('Admin access required.');
  const preview = document.getElementById('label-print-preview');
  if (!preview || !currentLabelUnits.length) return;

  const sizeMode = document.getElementById('label-size-select')?.value || 'standard';
  const stickerWidth = sizeMode === 'compact' ? '2.5in' : '3.5in';
  const stickerMinHeight = sizeMode === 'compact' ? '1.25in' : '2in';

  const cloneContainer = preview.cloneNode(true);
  const origCanvases = preview.querySelectorAll('canvas');
  const clonedQrBoxes = cloneContainer.querySelectorAll('[id^="sticker-qr-"]');

  origCanvases.forEach((canvas, idx) => {
    const box = clonedQrBoxes[idx];
    if (box) {
      box.innerHTML = `<img src="${canvas.toDataURL('image/png')}" style="width: 100%; height: 100%; display: block;">`;
    }
  });

  recordHistoryAction('Printed Labels', `${currentLabelUnits.length} Sticker(s)`, `Size: ${sizeMode}`);

  const printWin = window.open('', '_blank', 'width=900,height=700');
  if (!printWin) return alert('Please allow pop-ups in your browser to print labels.');

  printWin.document.write(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>168 Property Labels</title>
      <style>
        @page { margin: 0.4in; }
        body {
          margin: 0;
          padding: 0;
          font-family: Arial, Helvetica, sans-serif;
          background: #ffffff;
        }
        .sheet {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
          align-items: flex-start;
        }
        .property-sticker-card {
          width: ${stickerWidth};
          min-height: ${stickerMinHeight};
          box-sizing: border-box;
          page-break-inside: avoid;
          break-inside: avoid;
        }
      </style>
    </head>
    <body>
      <div class="sheet">${cloneContainer.innerHTML}</div>
      <script>
        window.onload = function() {
          window.focus();
          window.print();
          window.onafterprint = function() { window.close(); };
        };
      </script>
    </body>
    </html>
  `);
  printWin.document.close();
}