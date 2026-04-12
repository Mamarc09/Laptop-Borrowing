/*  STORAGE  */
// This is our mini database wrapper. It reads and writes everything to the
// browser's localStorage using JSON serialization. The "get" function returns
// a fallback value if the key doesn't exist yet, and "set" saves any value
// as a JSON string. We use this everywhere instead of calling localStorage directly.
var DB = {
  get: function(k, fb) {
    try {
      var r = localStorage.getItem(k);
      return r !== null ? JSON.parse(r) : (fb !== undefined ? fb : null);
    } catch(e) {
      return fb !== undefined ? fb : null;
    }
  },
  set: function(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch(e) {
      notif('Storage error');
    }
  }
};

// These are the keys we use in localStorage so we don't hardcode strings everywhere.
// "laps" = laptop units, "borrows" = active borrows, "hist" = borrow history,
// "admins" = registered admins, "total" = fleet size, "sa" = superadmin info,
// "session" = who's currently logged in.
var K = {
  laps: 'ls_laps', borrows: 'ls_borrows', hist: 'ls_hist',
  admins: 'ls_admins', total: 'ls_total', sa: 'ls_sa', session: 'ls_session'
};

// Shortcut functions that fetch each data type from storage with safe defaults.
function getLaps()    { return DB.get(K.laps, {}); }
function getBorrows() { return DB.get(K.borrows, {}); }
function getHist()    { return DB.get(K.hist, []); }
function getTotal()   { return DB.get(K.total, 10); }
function getAdmins()  { return DB.get(K.admins, null) || defaultAdmins(); }
function getSA()      { return DB.get(K.sa, { user: 'Superadmin', pw: 'admin123' }); }

// Creates the default admin account used when the app runs for the first time.
// The Superadmin account is hardcoded and cannot be deleted.
function defaultAdmins() {
  return [
    { id: 'SuperAdmin-01', name: 'SUPERADMIN', uid: 'Superadmin', pw: 'admin123', status: 'SA', role: 'Super Admin', ys: '', created: '2025-01-01 08:00' },
  ];
}

/* ═══ INIT ═══ */
// This runs once when the app first loads. It sets up all the default data in
// localStorage if it doesn't exist yet — laptop units, admin accounts, etc.
// If something goes wrong (like corrupted data), it clears everything and starts fresh.
function initData() {
  try {
    if (!DB.get(K.total))   { DB.set(K.total, 10); }
    if (!DB.get(K.hist))    { DB.set(K.hist, []); }
    if (!DB.get(K.borrows)) { DB.set(K.borrows, {}); }
    if (!DB.get(K.admins))  { DB.set(K.admins, defaultAdmins()); }
    if (!DB.get(K.laps)) {
      // Generate all laptop units from 1 to the fleet total, all starting as available.
      var laps = {};
      for (var i = 1; i <= getTotal(); i++)
        laps[i] = { unit: i, status: 'available', borrower: null, borrowedTime: null, issuedBy: null, code: null };
      DB.set(K.laps, laps);
    }
  } catch(e) {
    // If data is corrupted, wipe localStorage and start from scratch with 10 units.
    console.error('Init data error:', e);
    localStorage.clear();
    notif('Data corrupted, reset to defaults');
    if (!DB.get(K.total))   { DB.set(K.total, 10); }
    if (!DB.get(K.hist))    { DB.set(K.hist, []); }
    if (!DB.get(K.borrows)) { DB.set(K.borrows, {}); }
    if (!DB.get(K.admins))  { DB.set(K.admins, defaultAdmins()); }
    var laps = {};
    for (var i = 1; i <= 10; i++)
      laps[i] = { unit: i, status: 'available', borrower: null, borrowedTime: null, issuedBy: null, code: null };
    DB.set(K.laps, laps);
  }
}

// Wipes all data and resets to factory defaults. Requires confirmation.
// Used as an emergency reset if things go very wrong.
function resetToDefaults() {
  if (!confirm('This will reset all data to defaults. Continue?')) return;
  try {
    localStorage.clear();
  } catch(e) {
    console.error('Clear storage error:', e);
  }
  initData();
  state.session = null;
  updateSidebar();
  renderDashboard();
  notif('Data reset to defaults');
}

// Developer utility — dumps current admins, session, and fleet count to the console.
function checkData() {
  console.log('Admins:', getAdmins());
  console.log('Session:', DB.get(K.session));
  console.log('Total:', getTotal());
}

/* HELPERS  */
// Generates a unique borrow code like "LB-XK7QP3" to identify each transaction.
function genCode() {
  var c = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', r = 'LB-';
  for (var i = 0; i < 6; i++) r += c[Math.floor(Math.random() * c.length)];
  return r;
}

// Checks if a laptop has been borrowed for more than 24 hours (overdue).
function isOverdue(bt) { return bt && (new Date() - new Date(bt)) > 86400000; }

// Calculates how long a borrow lasted and returns it as a human-readable string
// like "2h 15m" or "45m 30s".
function calcDur(s, e) {
  if (!s || !e) return '—';
  var ms = new Date(e) - new Date(s);
  if (ms < 0) return '—';
  var h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), sec = Math.floor((ms % 60000) / 1000);
  return h > 0 ? h + 'h ' + m + 'm' : m > 0 ? m + 'm ' + sec + 's' : sec + 's';
}

// Formats an ISO date string into something readable like "Apr 12, 02:30 PM".
function fmtDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-PH', { month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: true });
}

// Converts any string to uppercase and trims whitespace. Used for normalizing
// student IDs, usernames, and names before saving or comparing them.
function toUpper(s) { return (s || '').toUpperCase().trim(); }

/* STATE  */
// Holds the app's live runtime state. "session" tracks who is logged in,
// "recFilter" is the current filter on the Records page,
// and the locked flags prevent duplicate QR scans from firing multiple times.

var state = { session: null, recFilter: 'ALL', scanLocked: false, loginLocked: false };

// QR scanner instances and camera stream for the main scanner and the login page.
var scannerQR = null, loginQR = null;
var scannerStream = null, torchOn = false;

/* CAMERA LOADING */
// Fetches the list of available cameras on the device and populates both the
// login and scanner camera dropdowns. Shows a friendly error if permission is denied.
async function loadCameras() {
  try {
    var devs = await Html5Qrcode.getCameras();
    // Sort: prioritize environment/back cameras first
    devs.sort(function(a, b) {
      var getMode = function(d) {
        if (d.facingMode) return d.facingMode;
        var label = (d.label || '').toLowerCase();
        if (label.includes('back') || label.includes('rear') || label.includes('environment') || label.includes('external')) return 'environment';
        return 'user';
      };
      var modeA = getMode(a), modeB = getMode(b);
      if (modeA === 'environment' && modeB !== 'environment') return -1;
      if (modeB === 'environment' && modeA !== 'environment') return 1;
      return 0;
    });
    
    ['login-cam-select', 'scan-cam-select'].forEach(function(id) {
      var sel = document.getElementById(id);
      if (!sel) return;
      sel.innerHTML = devs.length
        ? '<option value="">Auto-select best camera</option>' + devs.map(function(d, i) { 
            return '<option value="' + d.id + '">' + (d.label || 'Camera ' + (i + 1)) + (getMode(d) === 'environment' ? ' 🌟 (Recommended)' : '') + '</option>'; 
          }).join('')
        : '<option value="">No cameras found</option>';
      
      // Auto-select best camera
      var bestId = getBestCamId(devs);
      if (bestId) sel.value = bestId;
    });
    
    // Update torch visibility based on best cam support
    updateTorchSupport();
  } catch(e) {
    ['login-cam-select', 'scan-cam-select'].forEach(function(id) {
      var sel = document.getElementById(id);
      if (sel) sel.innerHTML = '<option value="">Camera permission denied</option>';
    });
    console.error('loadCameras error:', e);
  }
}

/*  LOGIN QR CAMERA  */
// Starts the camera on the login page so an admin can scan their ID
// to log in without typing. Once a QR code is successfully scanned, the camera stops.
// FIX: Added disableFlip, higher resolution videoConstraints, smaller qrbox, and
// lower fps for better front cam / webcam compatibility.
function startLoginQR() {
  var cam = document.getElementById('login-cam-select').value;
  if (!cam) { notif('Select a camera first'); return; }
  if (loginQR) stopLoginQR();
  loginQR = new Html5Qrcode('login-qr-reader');
  loginQR.start(
    cam,
    {
      fps: 6,
      qrbox: { width: 200, height: 200 },
      disableFlip: true,
      videoConstraints: {
        width: { ideal: 1280 },
        height: { ideal: 720 }
      }
    },
    function(txt) {
      // Lock briefly to prevent the same scan from triggering multiple times.
      if (!state.loginLocked) {
        state.loginLocked = true;
        processLoginScan(txt.trim());
        setTimeout(function() { state.loginLocked = false; }, 3000);
      }
    },
    function() {}
  ).then(function() {
    document.getElementById('login-cam-start').style.display = 'none';
    document.getElementById('login-cam-stop').style.display = 'flex';
  }).catch(function(e) {
    notif('Camera error: ' + e);
    loginQR = null;
  });
}

// Stops the login QR camera and resets the button states.
function stopLoginQR() {
  if (loginQR) { loginQR.stop().then(function() { loginQR.clear(); loginQR = null; }).catch(function() { loginQR = null; }); }
  document.getElementById('login-cam-start').style.display = 'flex';
  document.getElementById('login-cam-stop').style.display = 'none';
}

// Handles the result of a QR scan on the login page. Looks up the scanned value
// against the admin list and logs them in if found.
function processLoginScan(scannedId) {
  var admins = getAdmins();
  var admin = admins.find(function(a) { return a.id === toUpper(scannedId) || a.uid === scannedId; });
  if (!admin) { document.getElementById('l-qr-err').style.display = ''; return; }
  document.getElementById('l-qr-err').style.display = 'none';
  stopLoginQR();
  loginAs({ name: admin.name, id: admin.id, role: admin.role, status: admin.status });
}

/* ═══ PASSWORD LOGIN ═══ */
// Handles regular username + password login. Checks the entered credentials
// against all admin accounts and logs in if there's a match.
function doLogin() {
  var u = (document.getElementById('l-user').value || '').trim();
  var p = (document.getElementById('l-pw').value || '').trim();
  var err = document.getElementById('l-err');
  var admins = getAdmins();
  // Match by username, admin ID, or name — any of those should work.
  var admin = admins.find(function(a) {
    return (a.uid === u || a.id === toUpper(u) || a.name === toUpper(u)) && a.pw === p;
  });
  if (admin) { err.style.display = 'none'; loginAs({ name: admin.name, id: admin.id, role: admin.role, status: admin.status }); return; }
  err.style.display = '';
}

// Saves the logged-in admin's info to state and localStorage, updates the sidebar,
// and redirects to the scanner page.
function loginAs(session) {
  state.session = session;
  DB.set(K.session, session);
  updateSidebar();
  showPage('scanner');
  notif('Logged in as ' + session.name);
}

// Clears the session and returns to the dashboard. Also stops any active cameras.
function doLogout() {
  if (!confirm('Are you sure you want to log out?')) return;
  stopScanner(); stopLoginQR();
  state.session = null;
  DB.set(K.session, null);
  updateSidebar();
  showPage('dashboard');
  notif('Logged out.');
}

/* ═══ SIDEBAR ═══ */
// Updates the sidebar to show the correct user info and hide/show nav items based
// on whether someone is logged in and what their role is.
// Super Admin gets an extra "Register Admin" link that regular admins can't see.
function updateSidebar() {
  var s = state.session;
  document.getElementById('sb-uname').textContent = s ? s.name : 'Public';
  document.getElementById('sb-urole').textContent = s ? s.role : '';
  document.getElementById('sb-uid').textContent = s ? s.id : '';
  document.getElementById('admin-nav').style.display = '';
  document.getElementById('nav-login').style.display = s ? 'none' : '';
  document.getElementById('nav-logout').style.display = s ? '' : 'none';
  var adminItems = ['nav-scanner', 'nav-records', 'nav-overview', 'nav-history', 'nav-laptops'];
  adminItems.forEach(function(id) { document.getElementById(id).style.display = s ? '' : 'none'; });
  document.getElementById('nav-registered').style.display = (s && s.role === 'Super Admin') ? '' : 'none';
}

/* ═══ PAGE NAV ═══ */
// Returns the display title for a given page, used to update the topbar heading.
function getPageTitle(name) {
  var titles = {
    dashboard: 'CSD LendSync', status: 'Status',
    login: 'Admin Login', scanner: 'QR Scanner',
    records: 'Records', overview: 'Overview',
    history: 'History Logs', laptops: 'Laptops',
    registered: 'Register Admin'
  };
  return titles[name] || 'CSD LendSync';
}

// The main page-switching function. Hides all pages, shows the requested one,
// and triggers the right render/setup function for that page.
function showPage(name) {
  var brand = document.querySelector('.topbar-brand');
  if (brand) brand.textContent = getPageTitle(name);
  document.querySelectorAll('.page').forEach(function(p) { p.classList.remove('active'); });
  document.querySelectorAll('[data-page]').forEach(function(b) { b.classList.remove('active'); });
  var pg = document.getElementById('page-' + name);
  if (pg) pg.classList.add('active');
  document.querySelectorAll('[data-page="' + name + '"]').forEach(function(b) { b.classList.add('active'); });
  if (name !== 'scanner') stopScanner();
  if (name === 'dashboard') renderDashboard();
  if (name === 'status') renderStatus();
  if (name === 'overview') renderOverview();
  if (name === 'history') renderHistory();
  if (name === 'laptops') renderLaptops();
  if (name === 'records') { renderRecords(); showRecordsSAActions(); }
  if (name === 'registered') {
    document.getElementById('reg-search').value = '';
    renderRegistered();
  }
  if (name === 'login') loadCameras();
  if (name === 'scanner') {
    var el = document.getElementById('scanner-admin-name');
    if (el && state.session) el.textContent = state.session.name;
    loadCameras();
  }
}

/* ═══ DASHBOARD ═══ */
// Renders the public-facing dashboard with the fleet summary (total/available/borrowed),
// the visual tile grid showing each unit's status at a glance, and the recent activity feed.
function renderDashboard() {
  var laps = getLaps(), total = getTotal(), vals = Object.values(laps);
  var avail = vals.filter(function(l) { return l.status === 'available'; }).length;
  var bor   = vals.filter(function(l) { return l.status === 'borrowed'; }).length;
  document.getElementById('d-total').textContent = total;
  document.getElementById('d-avail').textContent = avail;
  document.getElementById('d-borrow').textContent = bor;
  // Build the laptop tile grid — each tile shows the unit number and color-coded status.
  var grid = document.getElementById('dash-grid');
  grid.innerHTML = '';
  for (var i = 1; i <= total; i++) {
    var l = laps[i] || { unit: i, status: 'available' };
    var od = l.status === 'borrowed' && isOverdue(l.borrowedTime);
    var st = od ? 'overdue' : l.status;
    grid.innerHTML += '<div class="laptop-tile"><div class="lt-icon ' + st + '"><svg fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/></svg></div><span>Unit-' + i + '</span><span class="lt-status ' + st + '">' + (od ? 'Overdue' : (st.charAt(0).toUpperCase() + st.slice(1))) + '</span></div>';
  }
  // Show the 20 most recent borrow/return actions in the public activity table.
  var hist = getHist().slice(0, 20), tb = document.getElementById('pub-hist-tbody');
  if (tb) {
    tb.innerHTML = hist.length === 0
      ? '<tr class="empty-row"><td colspan="4">No activity yet.</td></tr>'
      : hist.map(function(h) { return '<tr><td>Unit #' + h.unit + '</td><td>' + h.studentId + '</td><td><span class="badge ' + (h.action === 'OUT' ? 'borrowed' : 'available') + '">' + (h.action === 'OUT' ? 'Borrowed' : 'Returned') + '</span></td><td>' + fmtDate(h.time) + '</td></tr>'; }).join('');
  }
}

/* ═══ STATUS ═══ */
// Shows a live table of every laptop that's currently borrowed, including who has it,
// when they took it, how long they've had it, and whether it's overdue.
function renderStatus() {
  var laps = getLaps(), active = Object.values(laps).filter(function(l) { return l.status === 'borrowed'; });
  var tb = document.getElementById('status-tbody');
  if (active.length === 0) {
    tb.innerHTML = '<tr class="empty-row"><td colspan="5"><svg width="36" height="36" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.5"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/></svg><p>All laptops are currently available</p></td></tr>';
    return;
  }
  tb.innerHTML = active.map(function(l) {
    var od = isOverdue(l.borrowedTime);
    return '<tr><td>Unit #' + l.unit + '</td><td>' + (l.borrower || '—') + '</td><td>' + fmtDate(l.borrowedTime) + '</td><td style="font-family:var(--font-mono);font-size:.7rem;">' + calcDur(l.borrowedTime, new Date().toISOString()) + '</td><td>' + (od ? '<span class="badge overdue">Overdue</span>' : '<span class="badge available">Active</span>') + '</td></tr>';
  }).join('');
}

/* ═══ OVERVIEW ═══ */
// Shows summary stats for admins: how many laptops are available/borrowed,
// how many were returned today, and the total number of registered admin accounts.
function renderOverview() {
  var laps = getLaps(), hist = getHist(), today = new Date().toDateString();
  var ret = hist.filter(function(h) { return h.action === 'IN' && new Date(h.time).toDateString() === today; }).length;
  var avail = Object.values(laps).filter(function(l) { return l.status === 'available'; }).length;
  document.getElementById('ov-avail').textContent = avail;
  document.getElementById('ov-borrow').textContent = Object.values(laps).filter(function(l) { return l.status === 'borrowed'; }).length;
  document.getElementById('ov-returned').textContent = ret;
  document.getElementById('ov-admins').textContent = getAdmins().length;
}

/* ═══ HISTORY ═══ */
// Renders the full borrow history log in a table, showing each transaction's
// unit, student ID, borrow time, which admin issued it, return time, and who accepted the return.
function renderHistory() {
  var hist = getHist(), tb = document.getElementById('hist-tbody');
  if (hist.length === 0) {
    tb.innerHTML = '<tr class="empty-row"><td colspan="6"><svg width="36" height="36" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.5"><path d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/></svg><p>No transactions yet</p></td></tr>';
    return;
  }
  tb.innerHTML = hist.map(function(h) {
    return '<tr><td>Unit #' + h.unit + '</td><td>' + h.studentId + '</td><td>' + fmtDate(h.borrowedTime || h.time) + '</td><td style="font-size:.7rem;">' + (h.issuedBy || '—') + '</td><td>' + fmtDate(h.timeReturned) + '</td><td style="font-size:.7rem;">' + (h.returnedBy || '—') + '</td></tr>';
  }).join('');
}

/* ═══ RECORDS ═══ */
// Renders the searchable, filterable records table. Admins can filter by action type
// (All / Borrowed / Returned) and search by student ID, borrow code, or unit number.
function renderRecords() {
  var q = (document.getElementById('rec-search').value || '').toLowerCase();
  var hist = getHist().filter(function(h) {
    var mf = state.recFilter === 'ALL' || h.action === state.recFilter;
    var ms = !q || h.studentId.toLowerCase().includes(q) || (h.code || '').toLowerCase().includes(q) || String(h.unit).includes(q);
    return mf && ms;
  });
  var tb = document.getElementById('rec-tbody');
  if (hist.length === 0) {
    tb.innerHTML = '<tr class="empty-row"><td colspan="8"><svg width="36" height="36" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.5"><path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2"/><path d="M9 12h6M9 16h4"/></svg><p>No records found</p></td></tr>';
    return;
  }
  tb.innerHTML = hist.map(function(h) {
    return '<tr><td style="font-family:var(--font-mono);font-size:.68rem;">' + (h.code || '—') + '</td><td>' + h.studentId + '</td><td>Unit #' + h.unit + '</td><td><span class="badge ' + (h.action === 'OUT' ? 'borrowed' : 'available') + '">' + (h.action === 'OUT' ? 'Borrowed' : 'Returned') + '</span></td><td style="font-size:.7rem;">' + (h.issuedBy || '—') + '</td><td style="font-size:.7rem;">' + (h.returnedBy || '—') + '</td><td style="font-size:.7rem;">' + fmtDate(h.borrowedTime || h.time) + '</td><td style="font-size:.7rem;">' + (h.action === 'IN' ? fmtDate(h.timeReturned) : '—') + '</td></tr>';
  }).join('');
}

// Switches the active filter pill on the Records page and re-renders the table.
function setRecFilter(f, el) {
  state.recFilter = f;
  document.querySelectorAll('.fpill').forEach(function(b) { b.classList.remove('active'); });
  el.classList.add('active');
  renderRecords();
}

/* ═══ RECORDS - CLEAR ═══ */
// Shows or hides the "Clear All Records" button based on whether the current
// user is a Super Admin. Regular admins don't get this option.
function showRecordsSAActions() {
  var el = document.getElementById('rec-sa-actions');
  if (el) el.style.display = (state.session && state.session.role === 'Super Admin') ? 'flex' : 'none';
}

// Permanently deletes all borrow history records. Only Super Admin can do this,
// and it requires a confirmation. This action cannot be undone.
function clearAllRecords() {
  if (!state.session || state.session.role !== 'Super Admin') { showErr('Only Super Admin can clear records.', 'Access Denied'); return; }
  if (!confirm('This will permanently delete ALL borrow history records. This cannot be undone.\n\nAre you sure?')) return;
  DB.set(K.hist, []);
  renderRecords();
  notif('All records cleared.');
}

/* ═══ FORGOT PASSWORD (Login Page) ═══ */
// Handles the password reset form on the login page. Looks up the admin by their
// ID, validates the new password, and saves the update.
function submitForgotPw() {
  var id  = (document.getElementById('fp-id').value  || '').trim().toUpperCase();
  var pw  =  document.getElementById('fp-pw').value;
  var cpw =  document.getElementById('fp-cpw').value;
  var err =  document.getElementById('fp-err');
  if (!id || !pw) { err.textContent = 'Please fill in all fields.'; err.style.display = ''; return; }
  if (pw !== cpw) { err.textContent = 'Passwords do not match.';    err.style.display = ''; return; }
  var admins = getAdmins();
  var idx = admins.findIndex(function(a) { return a.id === id; });
  if (idx < 0) { err.textContent = 'Super Admin ID not found.'; err.style.display = ''; return; }
  admins[idx].pw = pw;
  DB.set(K.admins, admins);
  closeModal('forgot-pw-modal');
  ['fp-id', 'fp-pw', 'fp-cpw'].forEach(function(i) { document.getElementById(i).value = ''; });
  notif('Password reset successfully.');
}

/* ═══ LAPTOPS ═══ */
// Renders the Laptops management page. Shows fleet stats, a color-coded dot grid
// for quick status overview, and a full table with Force Return buttons for Super Admins.
function renderLaptops() {
  var isSA  = state.session && state.session.role === 'Super Admin';
  var laps  = getLaps(), total = getTotal();
  var avail = Object.values(laps).filter(function(l) { return l.status === 'available'; }).length;
  var bor   = Object.values(laps).filter(function(l) { return l.status === 'borrowed'; }).length;
  document.getElementById('fleet-count').textContent = total;
  document.getElementById('fleet-info').textContent = avail + ' available · ' + bor + ' borrowed · Range: 1–50';
  // Build the dot grid — a compact visual showing every unit's status as a colored square.
  document.getElementById('fleet-dots').innerHTML = Object.values(laps).map(function(l) {
    var od  = l.status === 'borrowed' && isOverdue(l.borrowedTime);
    var cls = od ? 'overdue' : l.status;
    return '<div class="fleet-dot ' + cls + '" title="Unit ' + l.unit + '">' + String(l.unit).padStart(2, '0') + '</div>';
  }).join('');
  // Only Super Admin sees the fleet size controls and Force Return buttons.
  document.getElementById('sa-fleet-ctrl').style.display = isSA ? '' : 'none';
  document.getElementById('laptops-tbody').innerHTML = Object.values(laps).map(function(l) {
    var od = l.status === 'borrowed' && isOverdue(l.borrowedTime);
    var st = od ? 'overdue' : l.status;
    return '<tr><td>Unit #' + String(l.unit).padStart(2, '0') + '</td><td><span class="badge ' + st + '">' + (od ? 'Overdue' : (st.charAt(0).toUpperCase() + st.slice(1))) + '</span></td><td>' + (l.borrower || '—') + '</td><td style="font-size:.7rem;">' + fmtDate(l.borrowedTime) + '</td><td>' + (isSA && l.status === 'borrowed' ? '<button class="btn btn-danger btn-sm" onclick="forceReturn(' + l.unit + ')">Force Return</button>' : '—') + '</td></tr>';
  }).join('');
}

// Adds or removes a laptop unit from the fleet. Prevents removing units that are
// currently borrowed, and caps the fleet between 1 and 50 units.
function adjustFleet(delta) {
  var laps = getLaps(), total = getTotal();
  var bor  = Object.values(laps).filter(function(l) { return l.status === 'borrowed'; }).length;
  var nw   = total + delta;
  if (nw < bor)  { showErr('Cannot remove borrowed units.', 'Cannot Remove'); return; }
  if (nw < 1 || nw > 50) return;
  if (delta > 0) { laps[nw] = { unit: nw, status: 'available', borrower: null, borrowedTime: null, issuedBy: null, code: null }; }
  else { delete laps[total]; }
  DB.set(K.total, nw); DB.set(K.laps, laps); renderLaptops();
}

// Forces an overdue or unreturned laptop back to "available" without the borrower
// scanning in. Updates history to show who force-returned it and when.
function forceReturn(unitNum) {
  var laps = getLaps(), bors = getBorrows(), hist = getHist();
  var lap  = laps[unitNum];
  if (!lap || lap.status !== 'borrowed') return;
  var sid = lap.borrower, now = new Date().toISOString();
  // Clear the laptop's borrow data and free it up.
  lap.status = 'available'; lap.borrower = null; lap.borrowedTime = null; lap.issuedBy = null; lap.code = null;
  delete bors[sid];
  // Find the open history record and mark it as returned.
  var rec = hist.find(function(h) { return h.studentId === sid && h.action === 'OUT' && !h.timeReturned; });
  if (rec) { rec.timeReturned = now; rec.returnedBy = (state.session ? state.session.name : '?') + ' (Force)'; rec.action = 'IN'; }
  DB.set(K.laps, laps); DB.set(K.borrows, bors); DB.set(K.hist, hist);
  notif('Force returned Unit #' + unitNum);
  renderLaptops(); renderDashboard();
}

/* ═══ REGISTERED ═══ */
// Renders the admin management table with search filtering. Super Admins get action
// buttons to reset passwords, edit info, and delete accounts. The Superadmin-01
// account always appears but can't be deleted.
function renderRegistered() {
  var q = (document.getElementById('reg-search').value || '').toLowerCase();
  var admins = getAdmins().filter(function(a) {
    return a.name.toLowerCase().includes(q) || a.id.toLowerCase().includes(q) || (a.uid || '').toLowerCase().includes(q);
  });
  var tb = document.getElementById('reg-tbody');
  if (admins.length === 0) {
    tb.innerHTML = '<tr class="empty-row"><td colspan="7"><svg width="36" height="36" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg><p>No admins found</p></td></tr>';
    return;
  }
  var isSA = state.session && state.session.role === 'Super Admin';
  tb.innerHTML = admins.map(function(a) {
    var statusClass = a.status === 'SA' ? 'sa' : (a.status === 'PROF' ? 'prof' : 'pa');
    var statusLabel = a.status === 'SA' ? 'S.A' : (a.status === 'PROF' ? 'Professor' : 'P.A');
    var actions = '';
    if (isSA) {
      actions += '<button class="btn btn-outline btn-sm btn-icon" title="Reset Password" onclick="openForgotPwAdmin(\'' + a.id + '\')"><svg width="13" height="13" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0110 0v4"/></svg></button> ';
      actions += '<button class="btn btn-outline btn-sm btn-icon" title="Edit Info" onclick="openEditAdmin(\'' + a.id + '\')"><svg width="13" height="13" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></button> ';
      // The Superadmin-01 account cannot be deleted — no delete button for it.
      if (a.id !== 'SuperAdmin-01') actions += '<button class="btn btn-danger btn-sm btn-icon" onclick="removeAdmin(\'' + a.id + '\')"><svg width="13" height="13" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg></button>';
    }
    return '<tr><td><input type="checkbox" class="reg-check" value="' + a.id + '"></td><td style="font-family:var(--font-mono);font-size:.73rem">' + a.id + '</td><td>' + a.name + '<br><span style="font-size:.63rem;color:var(--text-muted);font-family:var(--font-mono);">' + a.uid + '</span></td><td><span class="badge ' + statusClass + '">' + statusLabel + '</span> <span style="font-size:.7rem;color:var(--text-muted)">' + a.role + '</span></td><td>' + (a.ys || '—') + '</td><td>' + actions + '</td><td style="font-size:.7rem">' + (a.created || '—') + '</td></tr>';
  }).join('');
}

// Deletes a single admin account by ID. Prevents deleting the main Superadmin.
function removeAdmin(id) {
  if (id === 'SuperAdmin-01') { showErr('Cannot remove the Super Admin.'); return; }
  if (!confirm('Are you sure you want to delete this admin account?')) return;
  DB.set(K.admins, getAdmins().filter(function(a) { return a.id !== id; }));
  renderRegistered();
  notif('Admin removed.');
  showSuccessModal('Admin Removed', 'The admin account has been successfully deleted.');
}

// Deletes all admin accounts that have their checkbox ticked, except Superadmin-01.
function bulkRemove() {
  var checks = document.querySelectorAll('.reg-check:checked');
  if (checks.length === 0) { notif('No admins selected.'); return; }
  if (!confirm('Are you sure you want to delete these selected admin accounts?')) return;
  var admins = getAdmins();
  var removedCount = 0;
  checks.forEach(function(c) {
    if (c.value !== 'SuperAdmin-01') {
      admins = admins.filter(function(a) { return a.id !== c.value; });
      removedCount++;
    }
  });
  DB.set(K.admins, admins);
  document.getElementById('reg-check-all').checked = false;
  renderRegistered();
  notif('Selected admins removed.');
  showSuccessModal('Admins Removed', removedCount + ' admin account(s) deleted successfully.');
}

// Selects or deselects all checkboxes in the admin table when the header checkbox is toggled.
function toggleAllChecks(m) { document.querySelectorAll('.reg-check').forEach(function(c) { c.checked = m.checked; }); }

// Clears the registration form fields and opens the "Register New Admin" modal.
function openRegModal() {
  ['rg-name', 'rg-uid', 'rg-ys'].forEach(function(id) { document.getElementById(id).value = ''; });
  document.getElementById('rg-pw').value = '';
  document.getElementById('rg-cpw').value = '';
  document.getElementById('rg-status').value = 'SA';
  document.getElementById('rg-role').value = 'Admin';
  document.getElementById('rg-err').style.display = 'none';
  openModal('reg-modal');
}

// Validates and saves a new admin account. Auto-generates an admin ID based on
// their role and status (e.g. PA-001, PROF-002, SuperAdmin-03).
function submitRegister() {
  var name   = document.getElementById('rg-name').value.trim().toUpperCase();
  var uid    = document.getElementById('rg-uid').value.trim();
  var pw     = document.getElementById('rg-pw').value;
  var cpw    = document.getElementById('rg-cpw').value;
  var status = document.getElementById('rg-status').value;
  var role   = document.getElementById('rg-role').value;
  var ys     = document.getElementById('rg-ys').value.trim();
  var err    = document.getElementById('rg-err');
  if (!name || !uid || !pw) { err.textContent = 'Please fill in all required fields.'; err.style.display = ''; return; }
  if (pw !== cpw)           { err.textContent = 'Passwords do not match.';              err.style.display = ''; return; }
  err.style.display = 'none';
  var admins = getAdmins();
  // Block duplicate usernames.
  if (admins.find(function(a) { return a.uid === uid; })) { err.textContent = 'Username/ID already exists.'; err.style.display = ''; return; }
  // Build the ID prefix based on status/role, then count existing accounts with that prefix to get the next number.
  var statusUp = status.toUpperCase();
  var prefix = (statusUp === 'SA') ? 'SA' : (statusUp === 'PA') ? 'PA' : (statusUp === 'PROF') ? 'PROF' : statusUp;
  var isSuperAdmin   = role === 'Super Admin';
  var filterPrefix   = isSuperAdmin ? 'SuperAdmin-' : prefix + '-';
  var cnt    = admins.filter(function(a) { return a.id.startsWith(filterPrefix); }).length;
  var newId  = isSuperAdmin ? 'SuperAdmin-' + String(cnt + 1).padStart(2, '0') : prefix + '-' + String(cnt + 1).padStart(3, '0');
  var now = new Date();
  var created = now.toLocaleDateString() + ' ' + now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  admins.push({ id: newId, name, uid, pw, status, role, ys, created });
  DB.set(K.admins, admins);
  closeModal('reg-modal');
  renderRegistered();
  notif('Admin registered: ' + newId);
}

/* ═══ QR SCANNER ═══ */
// Returns all available cameras on the device. Used to populate the camera dropdown.
function getScanCameras() {
  return Html5Qrcode.getCameras();
}

function getBestCamId(devs) {
  if (!devs || devs.length === 0) return null;
  
  // Helper to determine facing mode
  var getMode = function(d) {
    if (d.facingMode) return d.facingMode;
    var label = (d.label || '').toLowerCase();
    if (label.includes('back') || label.includes('rear') || label.includes('environment') || label.includes('external')) return 'environment';
    return 'user';
  };
  
  // Prefer environment-facing first
  var envCam = devs.find(function(d) { return getMode(d) === 'environment'; });
  if (envCam) return envCam.id;
  
  // Fallback to first available
  return devs[0].id;
}

// Detects whether the selected camera is a front-facing / user-facing camera
// by inspecting the option label text in the dropdown.
function isFrontCam(camId) {
  var sel = document.getElementById('scan-cam-select');
  var opt = sel ? sel.querySelector('option[value="' + camId + '"]') : null;
  var label = opt ? opt.textContent.toLowerCase() : '';
  return label.includes('front') || label.includes('user') || label.includes('face');
}

function updateTorchSupport() {
  // Check if torch is likely supported (has environment cam)
  Html5Qrcode.getCameras().then(function(devs) {
    var hasEnvCam = devs.some(function(d) {
      var label = (d.label || '').toLowerCase();
      return label.includes('back') || label.includes('rear') || label.includes('environment');
    });
    var torchBtn = document.getElementById('scan-torch-btn');
    if (torchBtn) {
      torchBtn.style.opacity = hasEnvCam ? '1' : '0.5';
      torchBtn.title = hasEnvCam ? 'Toggle flashlight' : 'Flashlight not supported on this device';
    }
  }).catch(() => {});
}

// Starts the main QR scanner. Auto-stops after a successful scan to prevent
// duplicate processing, then passes the scanned value to processStudentId().
// FIX: disableFlip stops the mirrored-frame confusion on front cams and webcams.
//      videoConstraints requests 720p so the decoder has enough pixels to work with.
//      aspectRatio removed — forcing a square crop fights the camera's native ratio
//      and reduces effective resolution. qrbox shrunk to 200px for faster decode lock.
//      fps lowered to 8 to give each frame more processing time on weaker cameras.
function startScanner() {
  var camId = document.getElementById('scan-cam-select').value;
  if (!camId || camId === '') {
    notif('No camera selected');
    return;
  }
  
  if (scannerQR) stopScanner();
  
  torchOn = false;
  updateTorchBtn();
  
  scannerQR = new Html5Qrcode('qr-reader');
  
  var config = {
    fps: 8,
    qrbox: { width: 200, height: 200 },
    disableFlip: true,
    videoConstraints: {
      width: { ideal: 1280 },
      height: { ideal: 720 },
      facingMode: isFrontCam(camId) ? 'user' : 'environment'
    }
  };
  
  scannerQR.start(
    camId,
    config,
    function(decodedText) {
      if (!state.scanLocked) {
        state.scanLocked = true;
        stopScanner();
        processStudentId(decodedText.trim());
        setTimeout(function() { state.scanLocked = false; }, 2000);
      }
    },
    function(error) {
      console.warn('QR scan error:', error);
    }
  ).then(function() {
    document.getElementById('scan-start-btn').style.display = 'none';
    document.getElementById('scan-stop-btn').style.display = 'flex';
    document.getElementById('scan-torch-btn').style.display = 'flex';
    document.getElementById('scan-flip-btn').style.display = 'flex';
    
    // Get stream reference for torch control
    var vid = document.querySelector('#qr-reader video');
    if (vid && vid.srcObject) scannerStream = vid.srcObject;
    
    setTimeout(function() {
      var v = document.querySelector('#qr-reader video');
      if (v && v.srcObject) scannerStream = v.srcObject;
    }, 1000);
    
    notif('Scanner ready! Hold QR code 15–25cm away and keep it steady.');
  }).catch(function(e) {
    console.error('startScanner error:', e);
    notif('Camera start failed: ' + (e || 'Unknown error. Try another camera.'));
    scannerQR = null;
  });
}

// Stops the scanner and resets all scanner button states back to their defaults.
function stopScanner() {
  torchOn = false;
  updateTorchBtn();
  if (scannerQR) {
    scannerQR.stop().then(function() { scannerQR.clear(); scannerQR = null; scannerStream = null; })
      .catch(function() { scannerQR = null; scannerStream = null; });
  }
  document.getElementById('scan-start-btn').style.display = 'flex';
  document.getElementById('scan-stop-btn').style.display = 'none';
  document.getElementById('scan-torch-btn').style.display = 'none';
  document.getElementById('scan-flip-btn').style.display = 'none';
}

// Toggles the device's flashlight/torch on or off while the camera is active.
// Falls back gracefully if the device doesn't support torch control.
function toggleTorch() {
  if (!scannerStream) { notif('Camera not active'); return; }
  
  // Quick check if torch likely supported
  var torchBtn = document.getElementById('scan-torch-btn');
  if (torchBtn && torchBtn.style.opacity === '0.5') {
    notif('Torch not supported on front camera/laptop (use back camera)');
    return;
  }
  
  var track = scannerStream.getVideoTracks()[0];
  if (!track) { notif('Torch not supported'); return; }
  
  torchOn = !torchOn;
  track.applyConstraints({ advanced: [{ torch: torchOn }] })
    .then(function() {
      updateTorchBtn();
      notif(torchOn ? 'Flashlight ON' : 'Flashlight OFF');
    })
    .catch(function(e) {
      torchOn = false;
      updateTorchBtn();
      notif('Torch failed: ' + (e.message || 'Not supported'));
    });
}

// Updates the torch button's visual state (yellow highlight when on, normal when off).
function updateTorchBtn() {
  var btn = document.getElementById('scan-torch-btn');
  if (!btn) return;
  btn.style.background = torchOn ? 'var(--yellow)' : '';
  btn.style.color = torchOn ? '#000' : '';
  btn.title = torchOn ? 'Turn off flashlight' : 'Turn on flashlight';
}

// Switches to the next camera in the list (useful on phones with front and back cameras).
// Stops the current scanner, selects the next camera, then restarts.
function flipCamera() {
  stopScanner();
  
  Html5Qrcode.getCameras().then(function(devs) {
    if (devs.length < 2) { 
      notif('Only one camera available');
      startScanner(); // Restart current
      return; 
    }
    
    var sel = document.getElementById('scan-cam-select');
    var currentId = sel.value;
    var currentIdx = devs.findIndex(function(d) { return d.id === currentId; });
    
    // Prefer opposite facing mode
    var getMode = function(d) {
      var label = (d.label || '').toLowerCase();
      if (label.includes('back') || label.includes('rear') || label.includes('environment')) return 'environment';
      return 'user';
    };
    
    var currentMode = getMode(devs[currentIdx]);
    var preferredMode = currentMode === 'environment' ? 'user' : 'environment';
    
    // Find next cam with preferred mode
    var nextCam = devs.find(function(d, i) { 
      return i !== currentIdx && getMode(d) === preferredMode; 
    });
    
    // Fallback to simple cycle
    if (!nextCam) {
      var nextIdx = (currentIdx + 1) % devs.length;
      nextCam = devs[nextIdx];
    }
    
    sel.value = nextCam.id;
    sel.dispatchEvent(new Event('change'));
    
    setTimeout(startScanner, 500);
    notif('Switched to ' + (getMode(nextCam) === 'environment' ? 'back' : 'front') + ' camera');
  }).catch(function() { 
    notif('Could not switch camera'); 
    startScanner();
  });
}

// Handles the manual ID entry field. Reads the value, passes it to processStudentId,
// then clears the input ready for the next entry.
function processManual() {
  var v = document.getElementById('manual-id').value.trim();
  if (!v) return;
  processStudentId(v);
  document.getElementById('manual-id').value = '';
}

// The core borrow/return logic. Given a student ID, it checks if that student
// currently has a laptop. If yes, it processes a return. If no, it issues the next
// available laptop. Either way, it records the transaction and shows the result modal.
function processStudentId(sid) {
  if (!state.session) { showErr('You must be logged in.', 'Not Logged In'); return; }
  var bors = getBorrows(), laps = getLaps(), hist = getHist();
  var now = new Date().toISOString();
  if (bors[sid]) {
    // ── RETURN: student already has a laptop, so this scan is a return ──
    var b = bors[sid], lap = laps[b.unit];
    if (lap) { lap.status = 'available'; lap.borrower = null; lap.borrowedTime = null; lap.issuedBy = null; lap.code = null; }
    // Find and close the open history record for this borrow.
    var rec = hist.find(function(h) { return h.studentId === sid && h.action === 'OUT' && !h.timeReturned; });
    if (rec) { rec.timeReturned = now; rec.returnedBy = state.session.name + ' (' + state.session.status + ')'; rec.action = 'IN'; }
    // Populate the return confirmation modal with the transaction details.
    document.getElementById('mr-sid').textContent = sid;
    document.getElementById('mr-unit').textContent = 'Laptop Unit #' + b.unit;
    document.getElementById('mr-tborrow').textContent = fmtDate(b.borrowedTime);
    document.getElementById('mr-treturn').textContent = fmtDate(now);
    document.getElementById('mr-dur').textContent = calcDur(b.borrowedTime, now);
    document.getElementById('mr-admin').textContent = state.session.name + ' (' + state.session.role + ')';
    delete bors[sid];
    DB.set(K.laps, laps); DB.set(K.borrows, bors); DB.set(K.hist, hist);
    openModal('return-modal');
  } else {
    // ── BORROW: no active borrow for this student, assign the next available unit ──
    var avail = null;
    for (var k in laps) { if (laps[k].status === 'available') { avail = laps[k]; break; } }
    if (!avail) { showErr('All laptop units are currently borrowed.', 'No Available Laptops'); return; }
    var code = genCode();
    avail.status = 'borrowed'; avail.borrower = sid; avail.borrowedTime = now; avail.issuedBy = state.session.name; avail.code = code;
    bors[sid] = { unit: avail.unit, borrowedTime: now, issuedBy: state.session.name, code };
    // Add a new record to the history log for this borrow.
    hist.unshift({ code, studentId: sid, unit: avail.unit, action: 'OUT', time: now, borrowedTime: now, issuedBy: state.session.name + ' (' + state.session.status + ')', returnedBy: null, timeReturned: null });
    // Populate the borrow confirmation modal.
    document.getElementById('mb-sid').textContent = sid;
    document.getElementById('mb-unit').textContent = 'Laptop Unit #' + avail.unit;
    document.getElementById('mb-time').textContent = fmtDate(now);
    document.getElementById('mb-admin').textContent = state.session.name + ' (' + state.session.role + ')';
    DB.set(K.laps, laps); DB.set(K.borrows, bors); DB.set(K.hist, hist);
    openModal('borrow-modal');
  }
  renderDashboard();
}

/* ═══ TABS ═══ */
// Switches between tab panels within a tabbed section. Deactivates the current tab
// and activates the selected one, then shows the corresponding tab panel.
function switchTab(panelId, btn) {
  var parent = btn.closest('.tabs');
  parent.querySelectorAll('.tab-btn').forEach(function(b) { b.classList.remove('active'); });
  btn.classList.add('active');
  document.querySelectorAll('.tab-panel').forEach(function(p) { p.classList.remove('active'); });
  var panel = document.getElementById(panelId);
  if (panel) panel.classList.add('active');
}

/* ═══ MODAL HELPERS ═══ */
// Opens a modal by adding the "open" class to it.
function openModal(id)  { document.getElementById(id).classList.add('open'); }

// Closes a modal by removing the "open" class.
function closeModal(id) { document.getElementById(id).classList.remove('open'); }

// Shows the error modal with a custom message and title.
function showErr(msg, title) {
  document.getElementById('err-msg').textContent   = msg;
  document.getElementById('err-title').textContent = title || 'Error';
  openModal('error-modal');
}

// Shows a temporary toast notification at the bottom of the screen.
// It auto-hides after 2.8 seconds.
function notif(msg) {
  var el = document.getElementById('notif');
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(function() { el.classList.remove('show'); }, 2800);
}

// Toggles a password input between visible text and hidden (•••) mode.
function togglePw(id) {
  var inp = document.getElementById(id);
  inp.type = inp.type === 'password' ? 'text' : 'password';
}

// Shows a success modal with a custom title and message, then auto-closes after 2.5 seconds.
function showSuccessModal(title, msg) {
  document.getElementById('success-title').textContent = title;
  document.getElementById('success-msg').textContent = msg;
  openModal('success-modal');
  setTimeout(function() { closeModal('success-modal'); }, 2500);
}

/* ═══ EDIT / RESET ADMIN ═══ */
// Pre-fills and opens the "Reset Password" modal for a specific admin account,
// triggered from the admin management table.
function openForgotPwAdmin(id) {
  var admins = getAdmins();
  var a = admins.find(function(x) { return x.id === id; });
  if (!a) return;
  document.getElementById('fp-id').value = a.id;
  document.getElementById('fp-pw').value = '';
  document.getElementById('fp-cpw').value = '';
  document.getElementById('fp-err').style.display = 'none';
  openModal('forgot-pw-modal');
}

// Pre-fills and opens the "Edit Admin" modal with the selected admin's current info.
function openEditAdmin(id) {
  var admins = getAdmins();
  var a = admins.find(function(x) { return x.id === id; });
  if (!a) return;
  document.getElementById('ea-id').value     = a.id;
  document.getElementById('ea-name').value   = a.name;
  document.getElementById('ea-uid').value    = a.uid;
  document.getElementById('ea-status').value = a.status;
  document.getElementById('ea-ys').value     = a.ys || '';
  document.getElementById('ea-err').style.display = 'none';
  openModal('edit-admin-modal');
}

// Validates and saves changes made through the "Edit Admin" modal.
// Checks for duplicate usernames before saving.
function submitEditAdmin() {
  var id     = document.getElementById('ea-id').value;
  var name   = document.getElementById('ea-name').value.trim().toUpperCase();
  var uid    = document.getElementById('ea-uid').value.trim();
  var status = document.getElementById('ea-status').value.trim();
  var ys     = document.getElementById('ea-ys').value.trim();
  var err    = document.getElementById('ea-err');
  if (!name || !uid) { err.textContent = 'Name and Username are required.'; err.style.display = ''; return; }
  var admins = getAdmins();
  // Make sure the new username isn't already taken by a different admin.
  var dup = admins.find(function(a) { return a.uid === uid && a.id !== id; });
  if (dup) { err.textContent = 'Username already used by another admin.'; err.style.display = ''; return; }
  var idx = admins.findIndex(function(a) { return a.id === id; });
  if (idx > -1) { admins[idx].name = name; admins[idx].uid = uid; admins[idx].status = status; admins[idx].ys = ys; }
  DB.set(K.admins, admins);
  closeModal('edit-admin-modal');
  renderRegistered();
  notif('Admin updated: ' + id);
}

/* ═══ TERMS MODAL ═══ */
// Shows the Terms & Conditions modal and resets the checkbox so the user
// must actively agree before they can proceed.
function showTermsModal() {
  document.getElementById('terms-checkbox').checked = false;
  document.getElementById('terms-agree-btn').disabled = true;
  openModal('terms-modal');
}

// Called when the user checks the checkbox and clicks "I Agree". Saves acceptance
// to sessionStorage (lasts until the tab is closed) and dismisses the modal.
function acceptTerms() {
  if (!document.getElementById('terms-checkbox').checked) return;
  sessionStorage.setItem('terms_session_accepted', 'true');
  closeModal('terms-modal');
  notif('Terms accepted. Welcome to CSD LendSync!');
  renderDashboard();
}

// Checks whether the current page is the admin interface.
function isAdminMode()  { return document.title.includes('Admin')  || window.location.pathname.includes('admin.html'); }

// Checks whether the current page is the public-facing interface.
function isPublicMode() { return document.title.includes('Public') || window.location.pathname.includes('public.html'); }

// Runs when the page finishes loading. Initializes data, restores the login session,
// and decides which view to show — the terms modal (first visit) or the dashboard.
document.addEventListener('DOMContentLoaded', function() {
  try {
    initData();
    state.session = DB.get(K.session);
    updateSidebar();
    if (isPublicMode()) {
      showPublicDashboard();
    } else {
      // Only show the terms modal once per browser session, not on every page refresh.
      if (!sessionStorage.getItem('terms_session_accepted')) {
        showTermsModal();
      } else {
        renderDashboard();
      }
    }
  } catch(e) {
    // If something crashes on load, recover gracefully and re-initialize.
    console.error('DOM loaded error:', e);
    notif('App recovered from crash. Data reset.', 'error');
    initData();
    if (isPublicMode()) showPublicDashboard();
    else renderDashboard();
  }
  // Enable the "I Agree" button only when the terms checkbox is checked.
  var termsCheck = document.getElementById('terms-checkbox');
  if (termsCheck) termsCheck.addEventListener('change', function() {
    document.getElementById('terms-agree-btn').disabled = !this.checked;
  });
});

/* ═══ MOBILE SIDEBAR TOGGLE ═══ */
// Opens the sidebar and the dark overlay behind it on mobile.
function toggleSidebar() {
  var sb = document.querySelector('.sidebar');
  var ov = document.getElementById('sb-overlay');
  sb.classList.toggle('open');
  ov.classList.toggle('open');
}

// Closes the sidebar and hides the overlay (called when tapping outside the sidebar).
function closeSidebar() {
  var sb = document.querySelector('.sidebar');
  var ov = document.getElementById('sb-overlay');
  sb.classList.remove('open');
  ov.classList.remove('open');
}
