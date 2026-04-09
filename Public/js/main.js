/* ═══ STORAGE ═══ */
var DB={
  get:function(k,fb){try{var r=localStorage.getItem(k);return r!==null?JSON.parse(r):(fb!==undefined?fb:null);}catch(e){return fb!==undefined?fb:null;}},
  set:function(k,v){try{localStorage.setItem(k,JSON.stringify(v));}catch(e){notif('Storage error');}}
};
var K={laps:'ls_laps',borrows:'ls_borrows',hist:'ls_hist',admins:'ls_admins',total:'ls_total',sa:'ls_sa',session:'ls_session'};

function getLaps(){return DB.get(K.laps,{});}
function getBorrows(){return DB.get(K.borrows,{});}
function getHist(){return DB.get(K.hist,[]);}
function getTotal(){return DB.get(K.total,10);}
function getAdmins(){return DB.get(K.admins,null)||defaultAdmins();}
function getSA(){return DB.get(K.sa,{user:'Superadmin',pw:'admin123'});}

function defaultAdmins(){
  return[
    {id:'SuperAdmin-01',name:'SUPERADMIN',uid:'Superadmin',pw:'admin123',status:'SA',role:'Super Admin',ys:'',created:'2025-01-01 08:00'},
  ];
}

/* ═══ INIT ═══ */
function initData(){
  try {
    if(!DB.get(K.total)){DB.set(K.total,10);}
    if(!DB.get(K.hist)){DB.set(K.hist,[]);}
    if(!DB.get(K.borrows)){DB.set(K.borrows,{});}
    if(!DB.get(K.admins)){DB.set(K.admins,defaultAdmins());}
    if(!DB.get(K.laps)){
      var laps={};
      for(var i=1;i<=getTotal();i++)
        laps[i]={unit:i,status:'available',borrower:null,borrowedTime:null,issuedBy:null,code:null};
      DB.set(K.laps,laps);
    }
  } catch(e) {
    console.error('Init data error:', e);
    localStorage.clear();
    notif('Data corrupted, reset to defaults');
    // Retry init
    if(!DB.get(K.total)){DB.set(K.total,10);}
    if(!DB.get(K.hist)){DB.set(K.hist,[]);}
    if(!DB.get(K.borrows)){DB.set(K.borrows,{});}
    if(!DB.get(K.admins)){DB.set(K.admins,defaultAdmins());}
    var laps={};
    for(var i=1;i<=10;i++) laps[i]={unit:i,status:'available',borrower:null,borrowedTime:null,issuedBy:null,code:null};
    DB.set(K.laps,laps);
  }
}

function resetToDefaults(){
  if(!confirm('This will reset all data to defaults. Continue?')) return;
  try {
    localStorage.clear();
  } catch(e) {
    console.error('Clear storage error:', e);
  }
  initData();
  state.session=null;
  updateSidebar();
  renderDashboard();
  notif('Data reset to defaults');
}

function checkData(){
  console.log('Admins:', getAdmins());
  console.log('Session:', DB.get(K.session));
  console.log('Total:', getTotal());
}

/* ═══ HELPERS ═══ */
function genCode(){var c='ABCDEFGHJKLMNPQRSTUVWXYZ23456789',r='LB-';for(var i=0;i<6;i++)r+=c[Math.floor(Math.random()*c.length)];return r;}
function isOverdue(bt){return bt&&(new Date()-new Date(bt))>86400000;}
function calcDur(s,e){if(!s||!e)return'—';var ms=new Date(e)-new Date(s);if(ms<0)return'—';var h=Math.floor(ms/3600000),m=Math.floor((ms%3600000)/60000),sec=Math.floor((ms%60000)/1000);return h>0?h+'h '+m+'m':m>0?m+'m '+sec+'s':sec+'s';}
function fmtDate(iso){if(!iso)return'—';return new Date(iso).toLocaleString('en-PH',{month:'short',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:true});}
function toUpper(s){return(s||'').toUpperCase().trim();}

/* ═══ STATE ═══ */
var state={session:null,recFilter:'ALL',scanLocked:false,loginLocked:false};
var scannerQR=null,loginQR=null;
var scannerStream=null,torchOn=false;

/* ═══ CAMERA LOADING ═══ */
async function loadCameras(){
  try{
    var devs=await Html5Qrcode.getCameras();
    ['login-cam-select','scan-cam-select'].forEach(function(id){
      var sel=document.getElementById(id);
      if(!sel)return;
      sel.innerHTML=devs.length
        ?devs.map(function(d,i){return'<option value="'+d.id+'">'+(d.label||'Camera '+(i+1))+'</option>';}).join('')
        :'<option value="">No cameras found</option>';
    });
  }catch(e){
    ['login-cam-select','scan-cam-select'].forEach(function(id){
      var sel=document.getElementById(id);
      if(sel)sel.innerHTML='<option value="">Camera permission denied</option>';
    });
  }
}

/* ═══ LOGIN QR CAMERA ═══ */
function startLoginQR(){
  var cam=document.getElementById('login-cam-select').value;
  if(!cam){notif('Select a camera first');return;}
  if(loginQR)stopLoginQR();
loginQR = new Html5Qrcode('login-qr-reader');
loginQR.start(cam, { fps: 5, qrbox: { width: 250, height: 250 } }, function(txt) {
  if (!state.loginLocked) {
    state.loginLocked = true;
    processLoginScan(txt.trim());
    setTimeout(function() {
      state.loginLocked = false;
    }, 3000);
  }
}, function() {}).then(function() {
  document.getElementById('login-cam-start').style.display = 'none';
  document.getElementById('login-cam-stop').style.display = 'flex';
}).catch(function(e) {
  notif('Camera error: ' + e);
  loginQR = null;
});
}
function stopLoginQR(){
  if(loginQR){loginQR.stop().then(function(){loginQR.clear();loginQR=null;}).catch(function(){loginQR=null;});}
  document.getElementById('login-cam-start').style.display='flex';
  document.getElementById('login-cam-stop').style.display='none';
}
function processLoginScan(scannedId){
  var admins=getAdmins();
  var admin=admins.find(function(a){return a.id===toUpper(scannedId)||a.uid===scannedId;});
  if(!admin){document.getElementById('l-qr-err').style.display='';return;}
  document.getElementById('l-qr-err').style.display='none';
  stopLoginQR();
  loginAs({name:admin.name,id:admin.id,role:admin.role,status:admin.status});
}

/* ═══ PASSWORD LOGIN ═══ */
function doLogin(){
  var u=(document.getElementById('l-user').value||'').trim();
  var p=(document.getElementById('l-pw').value||'').trim();
  var err=document.getElementById('l-err');
  var admins=getAdmins();
  var admin=admins.find(function(a){
    return(a.uid===u||a.id===toUpper(u)||a.name===toUpper(u))&&a.pw===p;
  });
  if(admin){err.style.display='none';loginAs({name:admin.name,id:admin.id,role:admin.role,status:admin.status});return;}
  err.style.display='';
}

function loginAs(session){
  state.session=session;
  DB.set(K.session,session);
  updateSidebar();
  showPage('scanner');
  notif('Logged in as '+session.name);
}
function doLogout(){
  if(!confirm('Are you sure you want to log out?')) return;
  stopScanner();stopLoginQR();
  state.session=null;
  DB.set(K.session,null);
  updateSidebar();
  showPage('dashboard');
  notif('Logged out.');
}

/* ═══ SIDEBAR ═══ */
function updateSidebar(){
  var s=state.session;
  document.getElementById('sb-uname').textContent=s?s.name:'Public';
  document.getElementById('sb-urole').textContent=s?s.role:'';
  document.getElementById('sb-uid').textContent=s?s.id:'';
  document.getElementById('admin-nav').style.display='';
  document.getElementById('nav-login').style.display=s?'none':'';
  document.getElementById('nav-logout').style.display=s?'':'none';
  var adminItems=['nav-scanner','nav-records','nav-overview','nav-history','nav-laptops'];
  adminItems.forEach(function(id){document.getElementById(id).style.display=s?'':'none';});
  document.getElementById('nav-registered').style.display=(s&&s.role==='Super Admin')?'':'none';
}

/* ═══ PAGE NAV ═══ */
function getPageTitle(name){
  var titles={
    dashboard:'CSD LendSync',status:'Status',
    login:'Admin Login',scanner:'QR Scanner',
    records:'Records',overview:'Overview',
    history:'History Logs',laptops:'Laptops',
    registered:'Register Admin'
  };
  return titles[name]||'CSD LendSync';
}
function showPage(name){
  var brand=document.querySelector('.topbar-brand');
  if(brand) brand.textContent=getPageTitle(name);
  document.querySelectorAll('.page').forEach(function(p){p.classList.remove('active');});
  document.querySelectorAll('[data-page]').forEach(function(b){b.classList.remove('active');});
  var pg=document.getElementById('page-'+name);if(pg)pg.classList.add('active');
  document.querySelectorAll('[data-page="'+name+'"]').forEach(function(b){b.classList.add('active');});
  if(name!=='scanner')stopScanner();
  if(name==='dashboard')renderDashboard();
  if(name==='status')renderStatus();
  if(name==='overview')renderOverview();
  if(name==='history')renderHistory();
  if(name==='laptops')renderLaptops();
  if(name==='records'){renderRecords();showRecordsSAActions();}
  if(name==='registered'){
    document.getElementById('reg-search').value='';
    renderRegistered();
  }
  if(name==='login')loadCameras();
  if(name==='scanner'){
    var el=document.getElementById('scanner-admin-name');
    if(el&&state.session)el.textContent=state.session.name;
    loadCameras();
  }

}

/* ═══ DASHBOARD ═══ */
function renderDashboard(){
  var laps=getLaps(),total=getTotal(),vals=Object.values(laps);
  var avail=vals.filter(function(l){return l.status==='available';}).length;
  var bor=vals.filter(function(l){return l.status==='borrowed';}).length;
  document.getElementById('d-total').textContent=total;
  document.getElementById('d-avail').textContent=avail;
  document.getElementById('d-borrow').textContent=bor;
  var grid=document.getElementById('dash-grid');grid.innerHTML='';
  for(var i=1;i<=total;i++){
    var l=laps[i]||{unit:i,status:'available'};
    var od=l.status==='borrowed'&&isOverdue(l.borrowedTime);
    var st=od?'overdue':l.status;
    grid.innerHTML+='<div class="laptop-tile"><div class="lt-icon '+st+'"><svg fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/></svg></div><span>Unit-'+i+'</span><span class="lt-status '+st+'">'+(od?'Overdue':(st.charAt(0).toUpperCase()+st.slice(1)))+'</span></div>';
  }
  var hist=getHist().slice(0,20),tb=document.getElementById('pub-hist-tbody');
  if(tb){
    tb.innerHTML=hist.length===0
      ?'<tr class="empty-row"><td colspan="4">No activity yet.</td></tr>'
      :hist.map(function(h){return'<tr><td>Unit #'+h.unit+'</td><td>'+h.studentId+'</td><td><span class="badge '+(h.action==='OUT'?'borrowed':'available')+'">'+(h.action==='OUT'?'Borrowed':'Returned')+'</span></td><td>'+fmtDate(h.time)+'</td></tr>';}).join('');
  }
}

/* ═══ STATUS ═══ */
function renderStatus(){
  var laps=getLaps(),active=Object.values(laps).filter(function(l){return l.status==='borrowed';});
  var tb=document.getElementById('status-tbody');
  if(active.length===0){tb.innerHTML='<tr class="empty-row"><td colspan="5"><svg width="36" height="36" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.5"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/></svg><p>All laptops are currently available</p></td></tr>';return;}
  tb.innerHTML=active.map(function(l){
    var od=isOverdue(l.borrowedTime);
    return'<tr><td>Unit #'+l.unit+'</td><td>'+(l.borrower||'—')+'</td><td>'+fmtDate(l.borrowedTime)+'</td><td style="font-family:var(--font-mono);font-size:.7rem;">'+calcDur(l.borrowedTime,new Date().toISOString())+'</td><td>'+(od?'<span class="badge overdue">Overdue</span>':'<span class="badge available">Active</span>')+'</td></tr>';
  }).join('');
}

/* ═══ OVERVIEW ═══ */
function renderOverview(){
  var laps=getLaps(),hist=getHist(),today=new Date().toDateString();
  var ret=hist.filter(function(h){return h.action==='IN'&&new Date(h.time).toDateString()===today;}).length;
  var avail=Object.values(laps).filter(function(l){return l.status==='available';}).length;
  var uniqueStudents=new Set(hist.map(function(h){return h.studentId;})).size;
  document.getElementById('ov-avail').textContent=avail;
  document.getElementById('ov-borrow').textContent=Object.values(laps).filter(function(l){return l.status==='borrowed';}).length;
  document.getElementById('ov-returned').textContent=ret;
  document.getElementById('ov-admins').textContent=getAdmins().length;
}

/* ═══ HISTORY ═══ */
function renderHistory(){
  var hist=getHist(),tb=document.getElementById('hist-tbody');
  if(hist.length===0){tb.innerHTML='<tr class="empty-row"><td colspan="6"><svg width="36" height="36" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.5"><path d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/></svg><p>No transactions yet</p></td></tr>';return;}
  tb.innerHTML=hist.map(function(h){
    return'<tr><td>Unit #'+h.unit+'</td><td>'+h.studentId+'</td><td>'+fmtDate(h.borrowedTime||h.time)+'</td><td style="font-size:.7rem;">'+(h.issuedBy||'—')+'</td><td>'+fmtDate(h.timeReturned)+'</td><td style="font-size:.7rem;">'+(h.returnedBy||'—')+'</td></tr>';
  }).join('');
}

/* ═══ RECORDS ═══ */
function renderRecords(){
  var q=(document.getElementById('rec-search').value||'').toLowerCase();
  var hist=getHist().filter(function(h){
    var mf=state.recFilter==='ALL'||h.action===state.recFilter;
    var ms=!q||h.studentId.toLowerCase().includes(q)||(h.code||'').toLowerCase().includes(q)||String(h.unit).includes(q);
    return mf&&ms;
  });
  var tb=document.getElementById('rec-tbody');
  if(hist.length===0){tb.innerHTML='<tr class="empty-row"><td colspan="8"><svg width="36" height="36" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.5"><path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2"/><path d="M9 12h6M9 16h4"/></svg><p>No records found</p></td></tr>';return;}
  tb.innerHTML=hist.map(function(h){
    return'<tr><td style="font-family:var(--font-mono);font-size:.68rem;">'+(h.code||'—')+'</td><td>'+h.studentId+'</td><td>Unit #'+h.unit+'</td><td><span class="badge '+(h.action==='OUT'?'borrowed':'available')+'">'+(h.action==='OUT'?'Borrowed':'Returned')+'</span></td><td style="font-size:.7rem;">'+(h.issuedBy||'—')+'</td><td style="font-size:.7rem;">'+(h.returnedBy||'—')+'</td><td style="font-size:.7rem;">'+fmtDate(h.borrowedTime||h.time)+'</td><td style="font-size:.7rem;">'+(h.action==='IN'?fmtDate(h.timeReturned):'—')+'</td></tr>';
  }).join('');
}
function setRecFilter(f,el){
  state.recFilter=f;
  document.querySelectorAll('.fpill').forEach(function(b){b.classList.remove('active');});
  el.classList.add('active');renderRecords();
}

/* ═══ RECORDS - CLEAR ═══ */

function showRecordsSAActions(){
  var el=document.getElementById('rec-sa-actions');
  if(el)el.style.display=(state.session&&state.session.role==='Super Admin')?'flex':'none';
}



function clearAllRecords(){
  if(!state.session||state.session.role!=='Super Admin'){showErr('Only Super Admin can clear records.','Access Denied');return;}
  if(!confirm('This will permanently delete ALL borrow history records. This cannot be undone.\n\nAre you sure?'))return;
  DB.set(K.hist,[]);
  renderRecords();
  notif('All records cleared.');
}

/* ═══ FORGOT PASSWORD (Login Page) ═══ */
function submitForgotPw(){
  var id=(document.getElementById('fp-id').value||'').trim().toUpperCase();
  var pw=document.getElementById('fp-pw').value;
  var cpw=document.getElementById('fp-cpw').value;
  var err=document.getElementById('fp-err');
  if(!id||!pw){err.textContent='Please fill in all fields.';err.style.display='';return;}
  if(pw!==cpw){err.textContent='Passwords do not match.';err.style.display='';return;}
  var admins=getAdmins();
  var idx=admins.findIndex(function(a){return a.id===id;});
  if(idx<0){err.textContent='Super Admin ID not found.';err.style.display='';return;}
  admins[idx].pw=pw;
  DB.set(K.admins,admins);
  closeModal('forgot-pw-modal');
  ['fp-id','fp-pw','fp-cpw'].forEach(function(i){document.getElementById(i).value='';});
  notif('Password reset successfully.');
}


/* ═══ LAPTOPS ═══ */

function renderLaptops(){
  var isSA=state.session&&state.session.role==='Super Admin';
  var laps=getLaps(),total=getTotal();
  document.getElementById('fleet-count').textContent=total;
  var avail=Object.values(laps).filter(function(l){return l.status==='available';}).length;
  var bor=Object.values(laps).filter(function(l){return l.status==='borrowed';}).length;
  document.getElementById('fleet-info').textContent=avail+' available · '+bor+' borrowed · Range: 1–50';
  document.getElementById('fleet-dots').innerHTML=Object.values(laps).map(function(l){
    var od=l.status==='borrowed'&&isOverdue(l.borrowedTime);
    var cls=od?'overdue':l.status;
    return'<div class="fleet-dot '+cls+'" title="Unit '+l.unit+'">'+String(l.unit).padStart(2,'0')+'</div>';
  }).join('');
  document.getElementById('sa-fleet-ctrl').style.display=isSA?'':'none';
  document.getElementById('laptops-tbody').innerHTML=Object.values(laps).map(function(l){
    var od=l.status==='borrowed'&&isOverdue(l.borrowedTime);
    var st=od?'overdue':l.status;
    return'<tr><td>Unit #'+String(l.unit).padStart(2,'0')+'</td><td><span class="badge '+st+'">'+(od?'Overdue':(st.charAt(0).toUpperCase()+st.slice(1)))+'</span></td><td>'+(l.borrower||'—')+'</td><td style="font-size:.7rem;">'+fmtDate(l.borrowedTime)+'</td><td>'+(isSA&&l.status==='borrowed'?'<button class="btn btn-danger btn-sm" onclick="forceReturn('+l.unit+')">Force Return</button>':'—')+'</td></tr>';
  }).join('');
}

function adjustFleet(delta){
  var laps=getLaps(),total=getTotal();
  var bor=Object.values(laps).filter(function(l){return l.status==='borrowed';}).length;
  var nw=total+delta;
  if(nw<bor){showErr('Cannot remove borrowed units.','Cannot Remove');return;}
  if(nw<1||nw>50)return;
  if(delta>0){laps[nw]={unit:nw,status:'available',borrower:null,borrowedTime:null,issuedBy:null,code:null};}
  else{delete laps[total];}
  DB.set(K.total,nw);DB.set(K.laps,laps);renderLaptops();
}

function forceReturn(unitNum){
  var laps=getLaps(),bors=getBorrows(),hist=getHist();
  var lap=laps[unitNum];if(!lap||lap.status!=='borrowed')return;
  var sid=lap.borrower,now=new Date().toISOString();
  lap.status='available';lap.borrower=null;lap.borrowedTime=null;lap.issuedBy=null;lap.code=null;
  delete bors[sid];
  var rec=hist.find(function(h){return h.studentId===sid&&h.action==='OUT'&&!h.timeReturned;});
  if(rec){rec.timeReturned=now;rec.returnedBy=(state.session?state.session.name:'?')+' (Force)';rec.action='IN';}
  DB.set(K.laps,laps);DB.set(K.borrows,bors);DB.set(K.hist,hist);
  notif('Force returned Unit #'+unitNum);renderLaptops();renderDashboard();
}



/* ═══ REGISTERED ═══ */


function renderRegistered(){
  var q=(document.getElementById('reg-search').value||'').toLowerCase();
  var admins=getAdmins().filter(function(a){return a.name.toLowerCase().includes(q)||a.id.toLowerCase().includes(q)||(a.uid||'').toLowerCase().includes(q);});
  var tb=document.getElementById('reg-tbody');
  if(admins.length===0){tb.innerHTML='<tr class="empty-row"><td colspan="7"><svg width="36" height="36" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg><p>No admins found</p></td></tr>';return;}
  var isSA=state.session&&state.session.role==='Super Admin';
  tb.innerHTML=admins.map(function(a){
    var statusClass=a.status==='SA'?'sa':(a.status==='PROF'?'prof':'pa');
    var statusLabel=a.status==='SA'?'S.A':(a.status==='PROF'?'Professor':'P.A');
    var actions='';
    if(isSA){
    actions+='<button class="btn btn-outline btn-sm btn-icon" title="Reset Password" onclick="openForgotPwAdmin(\''+a.id+'\')"><svg width="13" height="13" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0110 0v4"/></svg></button> ';
      actions+='<button class="btn btn-outline btn-sm btn-icon" title="Edit Info" onclick="openEditAdmin(\''+a.id+'\')"><svg width="13" height="13" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></button> ';
      if(a.id!=='SuperAdmin-01') actions+='<button class="btn btn-danger btn-sm btn-icon" onclick="removeAdmin(\''+a.id+'\')"><svg width="13" height="13" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg></button>';
    }
    return'<tr><td><input type="checkbox" class="reg-check" value="'+a.id+'"></td><td style="font-family:var(--font-mono);font-size:.73rem">'+a.id+'</td><td>'+a.name+'<br><span style="font-size:.63rem;color:var(--text-muted);font-family:var(--font-mono);">'+a.uid+'</span></td><td><span class="badge '+statusClass+'">'+statusLabel+'</span> <span style="font-size:.7rem;color:var(--text-muted)">'+a.role+'</span></td><td>'+(a.ys||'—')+'</td><td>'+actions+'</td><td style="font-size:.7rem">'+(a.created||'—')+'</td></tr>';
  }).join('');
}



function removeAdmin(id){
  if(id==='SuperAdmin-01'){showErr('Cannot remove the Super Admin.');return;}
  if(!confirm('Are you sure you want to delete this admin account?')) return;
  DB.set(K.admins,getAdmins().filter(function(a){return a.id!==id;}));
  renderRegistered();notif('Admin removed.');
  showSuccessModal('Admin Removed', 'The admin account has been successfully deleted.');
}

function bulkRemove(){
  var checks=document.querySelectorAll('.reg-check:checked');
  if(checks.length === 0) { notif('No admins selected.'); return; }
  if(!confirm('Are you sure you want to delete these selected admin accounts?')) return;
  var admins=getAdmins();
  var removedCount = 0;
  checks.forEach(function(c){
    if(c.value!=='SuperAdmin-01') {
      admins = admins.filter(function(a){return a.id!==c.value;});
      removedCount++;
    }
  });
  DB.set(K.admins,admins);
  document.getElementById('reg-check-all').checked=false;
  renderRegistered();notif('Selected admins removed.');
  showSuccessModal('Admins Removed', removedCount + ' admin account(s) deleted successfully.');
}

function toggleAllChecks(m){document.querySelectorAll('.reg-check').forEach(function(c){c.checked=m.checked;});}

function openRegModal(){
  ['rg-name','rg-uid','rg-ys'].forEach(function(id){document.getElementById(id).value='';});
  document.getElementById('rg-pw').value='';
  document.getElementById('rg-cpw').value='';
  document.getElementById('rg-status').value='SA';
  document.getElementById('rg-role').value='Admin';
  document.getElementById('rg-err').style.display='none';
  openModal('reg-modal');
}

function submitRegister(){
  var name=document.getElementById('rg-name').value.trim().toUpperCase();
  var uid=document.getElementById('rg-uid').value.trim();
  var pw=document.getElementById('rg-pw').value;
  var cpw=document.getElementById('rg-cpw').value;
  var status=document.getElementById('rg-status').value;
  var role=document.getElementById('rg-role').value;
  var ys=document.getElementById('rg-ys').value.trim();
  var err=document.getElementById('rg-err');
  if(!name||!uid||!pw){err.textContent='Please fill in all required fields.';err.style.display='';return;}
  if(pw!==cpw){err.textContent='Passwords do not match.';err.style.display='';return;}
  err.style.display='none';
  var admins=getAdmins();
  if(admins.find(function(a){return a.uid===uid;})){err.textContent='Username/ID already exists.';err.style.display='';return;}
  var statusUp = status.toUpperCase();
  var prefix = (statusUp === 'SA') ? 'SA' : 
               (statusUp === 'PA') ? 'PA' : 
               (statusUp === 'PROF') ? 'PROF' : statusUp;
  var isSuperAdmin = role === 'Super Admin';
  var filterPrefix = isSuperAdmin ? 'SuperAdmin-' : prefix + '-';
  var cnt = admins.filter(function(a) { return a.id.startsWith(filterPrefix); }).length;
  var newId = isSuperAdmin ? 'SuperAdmin-' + String(cnt + 1).padStart(2, '0') : prefix + '-' + String(cnt + 1).padStart(3, '0');
  var now=new Date();
  var created=now.toLocaleDateString()+' '+now.toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
  admins.push({id:newId,name:name,uid:uid,pw:pw,status:status,role:role,ys:ys,created:created});
  DB.set(K.admins,admins);
  closeModal('reg-modal');
  renderRegistered();
  notif('Admin registered: '+newId);
}


/* ═══ QR SCANNER ═══ */
function getScanCameras(){
  return Html5Qrcode.getCameras();
}

/* ── Get back-facing camera id if available ── */
function getBackCamId(devs){
  var back=devs.find(function(d){return /back|rear|environment/i.test(d.label);});
  return back?back.id:devs[0].id;
}

function startScanner(){
  var cam=document.getElementById('scan-cam-select').value;
  if(!cam){notif('Select a camera first');return;}
  if(scannerQR)stopScanner();
  torchOn=false;
  updateTorchBtn();
  scannerQR=new Html5Qrcode('qr-reader');
  scannerQR.start(
    cam,
    {fps:10,qrbox:{width:220,height:220}},
    function(txt){
      if(!state.scanLocked){
        state.scanLocked=true;
        /* ── #2 Auto-stop after successful scan ── */
        stopScanner();
        processStudentId(txt.trim());
        setTimeout(function(){state.scanLocked=false;},2000);
      }
    },
    function(){}
  ).then(function(){
    document.getElementById('scan-start-btn').style.display='none';
    document.getElementById('scan-stop-btn').style.display='flex';
    document.getElementById('scan-torch-btn').style.display='flex';
    document.getElementById('scan-flip-btn').style.display='flex';
    /* Store stream for torch access */
    var vid=document.querySelector('#qr-reader video');
    if(vid&&vid.srcObject) scannerStream=vid.srcObject;
    setTimeout(function(){
      var v=document.querySelector('#qr-reader video');
      if(v&&v.srcObject) scannerStream=v.srcObject;
    },800);
  }).catch(function(e){notif('Camera error: '+e);scannerQR=null;});
}

function stopScanner(){
  torchOn=false;
  updateTorchBtn();
  if(scannerQR){scannerQR.stop().then(function(){scannerQR.clear();scannerQR=null;scannerStream=null;}).catch(function(){scannerQR=null;scannerStream=null;});}
  document.getElementById('scan-start-btn').style.display='flex';
  document.getElementById('scan-stop-btn').style.display='none';
  document.getElementById('scan-torch-btn').style.display='none';
  document.getElementById('scan-flip-btn').style.display='none';
}

/* ── #4 Torch toggle ── */
function toggleTorch(){
  if(!scannerStream){notif('Camera not active');return;}
  var track=scannerStream.getVideoTracks()[0];
  if(!track){notif('Torch not supported');return;}
  torchOn=!torchOn;
  track.applyConstraints({advanced:[{torch:torchOn}]}).then(function(){
    updateTorchBtn();
  }).catch(function(){
    torchOn=false;
    notif('Torch not supported on this device');
    updateTorchBtn();
  });
}
function updateTorchBtn(){
  var btn=document.getElementById('scan-torch-btn');
  if(!btn)return;
  btn.style.background=torchOn?'var(--yellow)':'';
  btn.style.color=torchOn?'#000':'';
  btn.title=torchOn?'Turn off flashlight':'Turn on flashlight';
}

/* ── #6 Flip camera ── */
function flipCamera(){
  Html5Qrcode.getCameras().then(function(devs){
    if(devs.length<2){notif('Only one camera available');return;}
    var sel=document.getElementById('scan-cam-select');
    var cur=sel.value;
    var idx=devs.findIndex(function(d){return d.id===cur;});
    var next=devs[(idx+1)%devs.length];
    sel.value=next.id;
    stopScanner();
    setTimeout(startScanner,300);
  }).catch(function(){notif('Could not switch camera');});
}
function processManual(){
  var v=document.getElementById('manual-id').value.trim();
  if(!v)return;
  processStudentId(v);
  document.getElementById('manual-id').value='';
}

function processStudentId(sid){
  if(!state.session){showErr('You must be logged in.','Not Logged In');return;}
  var bors=getBorrows(),laps=getLaps(),hist=getHist();
  var now=new Date().toISOString();
  if(bors[sid]){
    // RETURN
    var b=bors[sid],lap=laps[b.unit];
    if(lap){lap.status='available';lap.borrower=null;lap.borrowedTime=null;lap.issuedBy=null;lap.code=null;}
    var rec=hist.find(function(h){return h.studentId===sid&&h.action==='OUT'&&!h.timeReturned;});
    if(rec){rec.timeReturned=now;rec.returnedBy=state.session.name+' ('+state.session.status+')';rec.action='IN';}
    document.getElementById('mr-sid').textContent=sid;
    document.getElementById('mr-unit').textContent='Laptop Unit #'+b.unit;
    document.getElementById('mr-tborrow').textContent=fmtDate(b.borrowedTime);
    document.getElementById('mr-treturn').textContent=fmtDate(now);
    document.getElementById('mr-dur').textContent=calcDur(b.borrowedTime,now);
    document.getElementById('mr-admin').textContent=state.session.name+' ('+state.session.role+')';
    delete bors[sid];
    DB.set(K.laps,laps);DB.set(K.borrows,bors);DB.set(K.hist,hist);
    openModal('return-modal');
  } else {
    // BORROW
    var avail=null;for(var k in laps){if(laps[k].status==='available'){avail=laps[k];break;}}
    if(!avail){showErr('All laptop units are currently borrowed.','No Available Laptops');return;}
    var code=genCode();
    avail.status='borrowed';avail.borrower=sid;avail.borrowedTime=now;avail.issuedBy=state.session.name;avail.code=code;
    bors[sid]={unit:avail.unit,borrowedTime:now,issuedBy:state.session.name,code:code};
    hist.unshift({code:code,studentId:sid,unit:avail.unit,action:'OUT',time:now,borrowedTime:now,issuedBy:state.session.name+' ('+state.session.status+')',returnedBy:null,timeReturned:null});
    document.getElementById('mb-sid').textContent=sid;
    document.getElementById('mb-unit').textContent='Laptop Unit #'+avail.unit;
    document.getElementById('mb-time').textContent=fmtDate(now);
    document.getElementById('mb-admin').textContent=state.session.name+' ('+state.session.role+')';
    DB.set(K.laps,laps);DB.set(K.borrows,bors);DB.set(K.hist,hist);
    openModal('borrow-modal');
  }
  renderDashboard();
}

/* ═══ TABS ═══ */

function switchTab(panelId,btn){
  var parent=btn.closest('.tabs');
  parent.querySelectorAll('.tab-btn').forEach(function(b){b.classList.remove('active');});
  btn.classList.add('active');
  var panels=parent.nextElementSibling?parent.parentElement.querySelectorAll('.tab-panel'):[];
  document.querySelectorAll('.tab-panel').forEach(function(p){p.classList.remove('active');});
  var panel=document.getElementById(panelId);if(panel)panel.classList.add('active');
}

/* ═══ MODAL HELPERS ═══ */
function openModal(id){document.getElementById(id).classList.add('open');}
function closeModal(id){document.getElementById(id).classList.remove('open');}
function showErr(msg,title){
  document.getElementById('err-msg').textContent=msg;
  document.getElementById('err-title').textContent=title||'Error';
  openModal('error-modal');
}
function notif(msg){
  var el=document.getElementById('notif');el.textContent=msg;el.classList.add('show');
  setTimeout(function(){el.classList.remove('show');},2800);
}
function togglePw(id){
  var inp=document.getElementById(id);
  inp.type=inp.type==='password'?'text':'password';
}

function showSuccessModal(title, msg) {
  document.getElementById('success-title').textContent = title;
  document.getElementById('success-msg').textContent = msg;
  openModal('success-modal');
  setTimeout(function() { closeModal('success-modal'); }, 2500);
}

/* ═══ EDIT / RESET ADMIN ═══ */
function openForgotPwAdmin(id){
  var admins=getAdmins();
  var a=admins.find(function(x){return x.id===id;});
  if(!a)return;
  document.getElementById('fp-id').value=a.id;
  document.getElementById('fp-pw').value='';
  document.getElementById('fp-cpw').value='';
  document.getElementById('fp-err').style.display='none';
  openModal('forgot-pw-modal');
}

function openEditAdmin(id){
  var admins=getAdmins();
  var a=admins.find(function(x){return x.id===id;});
  if(!a)return;
  document.getElementById('ea-id').value=a.id;
  document.getElementById('ea-name').value=a.name;
  document.getElementById('ea-uid').value=a.uid;
  document.getElementById('ea-status').value=a.status;
  document.getElementById('ea-ys').value=a.ys||'';
  document.getElementById('ea-err').style.display='none';
  openModal('edit-admin-modal');
}

function submitEditAdmin(){
  var id=document.getElementById('ea-id').value;
  var name=document.getElementById('ea-name').value.trim().toUpperCase();
  var uid=document.getElementById('ea-uid').value.trim();
  var status=document.getElementById('ea-status').value.trim();
  var ys=document.getElementById('ea-ys').value.trim();
  var err=document.getElementById('ea-err');
  if(!name||!uid){err.textContent='Name and Username are required.';err.style.display='';return;}
  var admins=getAdmins();
  var dup=admins.find(function(a){return a.uid===uid&&a.id!==id;});
  if(dup){err.textContent='Username already used by another admin.';err.style.display='';return;}
  var idx=admins.findIndex(function(a){return a.id===id;});
  if(idx>-1){admins[idx].name=name;admins[idx].uid=uid;admins[idx].status=status;admins[idx].ys=ys;}
  DB.set(K.admins,admins);
  closeModal('edit-admin-modal');
  renderRegistered();
  notif('Admin updated: '+id);
}

/* ═══ TERMS MODAL ═══ */
function showTermsModal() {
  document.getElementById('terms-checkbox').checked = false;
  document.getElementById('terms-agree-btn').disabled = true;
  openModal('terms-modal');
}

function acceptTerms() {
  if (!document.getElementById('terms-checkbox').checked) return;
sessionStorage.setItem('terms_session_accepted', 'true');
  closeModal('terms-modal');
  notif('Terms accepted. Welcome to CSD LendSync!');
  renderDashboard(); // Ensure dashboard shows after terms
}

function isAdminMode() {
  return document.title.includes('Admin') || window.location.pathname.includes('admin.html');
}

function isPublicMode() {
  return document.title.includes('Public') || window.location.pathname.includes('public.html');
}

document.addEventListener('DOMContentLoaded', function() {
  try {
    initData();
    state.session = DB.get(K.session);
    updateSidebar();
    if (isPublicMode()) {
      showPublicDashboard();
    } else {
      if (!sessionStorage.getItem('terms_session_accepted')) {
        showTermsModal();
      } else {
        renderDashboard();
      }
    }
  } catch(e) {
    console.error('DOM loaded error:', e);
    notif('App recovered from crash. Data reset.', 'error');
    initData();
    if (isPublicMode()) showPublicDashboard();
    else renderDashboard();
  }
  var termsCheck = document.getElementById('terms-checkbox');
  if (termsCheck) termsCheck.addEventListener('change', function() {
    document.getElementById('terms-agree-btn').disabled = !this.checked;
  });
});

/* ═══ MOBILE SIDEBAR TOGGLE ═══ */
function toggleSidebar(){
  var sb=document.querySelector('.sidebar');
  var ov=document.getElementById('sb-overlay');
  sb.classList.toggle('open');
  ov.classList.toggle('open');
}
function closeSidebar(){
  var sb=document.querySelector('.sidebar');
  var ov=document.getElementById('sb-overlay');
  sb.classList.remove('open');
  ov.classList.remove('open');
}