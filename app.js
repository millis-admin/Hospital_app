/*
  Family Health Vault
  Keeps a family's prescriptions, reports, bills, hospital visits and
  insurance in the signed-in person's own Google Drive.
  No server, no database, no tracking.

  How it fits together:
  - Google sign-in gives a short-lived access token with the "drive.file"
    permission, which only lets this app see files it created itself.
  - health-data.json in the app's Drive folder holds people, records and
    policies. Photos and PDFs are saved as normal files in one folder
    per person, plus an "Insurance" folder.
  - Demo mode uses the same screens with sample data kept in memory.
*/
(() => {
  'use strict';

  // ---------- Settings and constants ----------

  const CFG = Object.assign({
    GOOGLE_CLIENT_ID: '',
    APP_NAME: 'Family Health Vault',
    DRIVE_FOLDER_NAME: 'Family Health Vault',
  }, window.APP_CONFIG || {});

  const SCOPE = 'https://www.googleapis.com/auth/drive.file';
  const DRIVE = 'https://www.googleapis.com/drive/v3/files';
  const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
  const TAG = 'fhv'; // marks this app's files in Drive so it can find them again
  const MAX_FILE_MB = 25;

  const RECORD_TYPES = [
    { id: 'visit', label: 'Hospital visit', icon: '🏥' },
    { id: 'prescription', label: 'Prescription', icon: '💊' },
    { id: 'report', label: 'Lab report', icon: '🧪' },
    { id: 'scan', label: 'Scan or X-ray', icon: '🦴' },
    { id: 'bill', label: 'Bill or receipt', icon: '🧾' },
    { id: 'discharge', label: 'Discharge summary', icon: '📋' },
    { id: 'vaccine', label: 'Vaccination', icon: '💉' },
    { id: 'other', label: 'Other', icon: '📄' },
  ];
  const TYPE = Object.fromEntries(RECORD_TYPES.map(t => [t.id, t]));
  const MEMBER_COLORS = ['#1C7ED6', '#D9480F', '#2F9E44', '#C2255C', '#E8A317', '#7048E8', '#0C8599', '#5C940D', '#E64980', '#495057'];
  const RELATIONS = ['Me', 'Spouse', 'Son', 'Daughter', 'Mother', 'Father', 'Grandmother', 'Grandfather', 'Brother', 'Sister', 'Other'];
  const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
  const POLICY_TYPES = ['Family floater', 'Individual', 'Senior citizen', 'From employer', 'Government scheme', 'Top-up', 'Other'];

  // Specialities. They power the filter chips and let search understand
  // everyday words: "dental", "teeth", "ortho", "orthopedic", "diabetic", "sugar"...
  const SPECIALTIES = [
    { id: 'general', label: 'General', words: ['general medicine', 'physician', 'fever', 'cold', 'cough', 'gp', 'checkup', 'check-up'] },
    { id: 'dental', label: 'Dental', words: ['dentist', 'teeth', 'tooth', 'gums', 'root canal', 'braces'] },
    { id: 'ortho', label: 'Ortho', words: ['orthopaedic', 'orthopedic', 'bones', 'joints', 'knee', 'back pain', 'spine', 'fracture'] },
    { id: 'diabetes', label: 'Diabetes', words: ['diabetic', 'sugar', 'blood sugar', 'hba1c', 'insulin'] },
    { id: 'heart', label: 'Heart and BP', words: ['cardiac', 'cardiology', 'cardiologist', 'blood pressure', 'ecg', 'hypertension'] },
    { id: 'eye', label: 'Eye', words: ['eyes', 'ophthalmology', 'ophthalmologist', 'vision', 'spectacles', 'glasses'] },
    { id: 'ent', label: 'ENT', words: ['ear', 'nose', 'throat', 'sinus', 'tonsils'] },
    { id: 'skin', label: 'Skin and hair', words: ['dermatology', 'dermatologist', 'rash', 'allergy'] },
    { id: 'children', label: 'Children', words: ['paediatric', 'pediatric', 'paediatrician', 'pediatrician', 'child', 'kids', 'baby'] },
    { id: 'women', label: 'Women’s health', words: ['gynaecology', 'gynecology', 'gynaec', 'gynec', 'pregnancy', 'obstetrics', 'periods'] },
    { id: 'thyroid', label: 'Thyroid', words: ['endocrinology', 'endocrinologist', 'hormones'] },
    { id: 'stomach', label: 'Stomach and liver', words: ['gastro', 'gastroenterology', 'liver', 'acidity', 'digestion'] },
    { id: 'kidney', label: 'Kidney and urine', words: ['nephrology', 'urology', 'urine', 'kidney stone'] },
    { id: 'lungs', label: 'Lungs and breathing', words: ['pulmonology', 'asthma', 'chest', 'breathing', 'lung'] },
    { id: 'neuro', label: 'Brain and nerves', words: ['neurology', 'neurologist', 'neuro', 'migraine', 'headache'] },
    { id: 'mental', label: 'Mental health', words: ['psychiatry', 'psychiatrist', 'psychology', 'counselling', 'counseling', 'anxiety', 'depression'] },
    { id: 'cancer', label: 'Cancer care', words: ['oncology', 'oncologist', 'chemo'] },
    { id: 'physio', label: 'Physiotherapy', words: ['physio', 'exercises', 'rehab'] },
  ];
  const SPEC = Object.fromEntries(SPECIALTIES.map(s => [s.id, s]));
  // True if a typed word is the start of any word in the speciality's name or its everyday words.
  const specMatchesWord = (s, t) => [s.label, ...s.words].some(w => w.toLowerCase().split(/[\s-]+/).some(part => part.startsWith(t)));

  // ---------- Small helpers ----------

  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);
  const clean = v => String(v ?? '').trim();
  const num = v => (v === '' || v == null) ? '' : Number(v);
  const uniq = arr => [...new Set(arr.map(clean).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const toISO = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const todayISO = () => toISO(new Date());
  const isoOffset = days => { const d = new Date(); d.setDate(d.getDate() + days); return toISO(d); };
  const parseISO = s => { if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null; const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const fmtDate = s => { const d = parseISO(s); return d ? d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : ''; };
  const money = n => (n === '' || n == null || isNaN(Number(n))) ? '' :
    new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(Number(n));
  const daysUntil = s => { const d = parseISO(s); if (!d) return null; const t = new Date(); t.setHours(0, 0, 0, 0); return Math.round((d - t) / 86400000); };
  const tel = s => String(s || '').replace(/[^\d+]/g, '');
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  function ageText(dob) {
    const d = parseISO(dob); if (!d) return '';
    const now = new Date();
    let months = (now.getFullYear() - d.getFullYear()) * 12 + now.getMonth() - d.getMonth();
    if (now.getDate() < d.getDate()) months--;
    if (months < 0) return '';
    if (months < 24) return plural(months, 'month');
    return `${Math.floor(months / 12)} years`;
  }

  const safeName = s => clean(s).replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').slice(0, 120);
  function extOf(file) {
    const m = /\.[a-z0-9]{1,5}$/i.exec(file.name || '');
    if (m) return m[0].toLowerCase();
    return ({ 'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/png': '.png', 'image/heic': '.heic', 'image/webp': '.webp' })[file.type] || '';
  }
  const isImage = f => /^image\//.test(f.mimeType || f.type || '');
  const isPdf = f => (f.mimeType || f.type) === 'application/pdf';
  const fileIcon = f => isImage(f) ? '🖼️' : isPdf(f) ? '📄' : '📎';
  const shortName = n => { n = String(n || 'File'); return n.length > 34 ? n.slice(0, 22) + '…' + n.slice(-9) : n; };

  // ---------- App state ----------

  const emptyData = () => ({ version: 1, members: [], records: [], policies: [], meta: {} });
  function normalize(d) {
    d = (d && typeof d === 'object') ? d : {};
    return {
      version: 1,
      members: Array.isArray(d.members) ? d.members : [],
      records: Array.isArray(d.records) ? d.records : [],
      policies: Array.isArray(d.policies) ? d.policies : [],
      meta: (d.meta && typeof d.meta === 'object') ? d.meta : {},
    };
  }

  const state = {
    mode: null,          // null (signed out), 'drive' or 'demo'
    data: emptyData(),
    member: 'all',       // which folder tab is open
    view: 'records',     // 'records' | 'insurance' | 'health'
    q: '',
    type: 'all',
    cat: 'all',          // speciality filter chip
    status: 'idle',      // 'saved' | 'saving' | 'error' | 'reconnect' | 'demo'
    needsSave: false,
  };
  let store = null;

  const memberById = id => state.data.members.find(m => m.id === id);
  const memberColor = m => (m && /^#[0-9a-f]{6}$/i.test(m.color || '')) ? m.color : '#56607A';
  function nextColor() {
    const used = new Set(state.data.members.map(m => m.color));
    return MEMBER_COLORS.find(c => !used.has(c)) || MEMBER_COLORS[state.data.members.length % MEMBER_COLORS.length];
  }

  // ---------- Google sign-in ----------

  class AuthError extends Error { constructor() { super('Google sign-in expired'); this.name = 'AuthError'; } }
  class DriveError extends Error { constructor(status, msg) { super(msg); this.name = 'DriveError'; this.status = status; } }

  const Google = {
    token: null, expiresAt: 0, client: null, pending: null,
    libReady() { return !!(window.google && google.accounts && google.accounts.oauth2); },
    async waitForLib(timeout = 10000) {
      const start = Date.now();
      while (!this.libReady()) {
        if (Date.now() - start > timeout) throw new Error('Google sign-in didn’t load. Check your internet connection and reload the page.');
        await new Promise(r => setTimeout(r, 100));
      }
    },
    init() {
      if (this.client) return;
      this.client = google.accounts.oauth2.initTokenClient({
        client_id: CFG.GOOGLE_CLIENT_ID,
        scope: SCOPE,
        callback: resp => this.done(resp),
        error_callback: err => this.fail(err),
      });
    },
    done(resp) {
      const p = this.pending; this.pending = null; if (!p) return;
      if (resp.error) return p.reject(new Error(resp.error_description || 'Google sign-in didn’t finish.'));
      if (!google.accounts.oauth2.hasGrantedAllScopes(resp, SCOPE)) {
        return p.reject(new Error('The app needs permission to save files in your Google Drive. Sign in again and tick the Google Drive box.'));
      }
      this.token = resp.access_token;
      this.expiresAt = Date.now() + (Number(resp.expires_in || 3600) - 60) * 1000;
      p.resolve();
    },
    fail(err) {
      const p = this.pending; this.pending = null; if (!p) return;
      const type = err && err.type;
      p.reject(new Error(
        type === 'popup_closed' ? 'The Google sign-in window was closed before it finished.' :
        type === 'popup_failed_to_open' ? 'Your browser blocked the Google sign-in window. Allow pop-ups for this site and try again.' :
        'Google sign-in didn’t finish. Try again.'));
    },
    async signIn() {
      await this.waitForLib();
      this.init();
      return new Promise((resolve, reject) => {
        this.pending = { resolve, reject };
        this.client.requestAccessToken({ prompt: '' });
      });
    },
    valid() { return !!this.token && Date.now() < this.expiresAt; },
    signOut() { this.token = null; this.expiresAt = 0; },
  };

  async function gfetch(url, opts = {}) {
    if (!Google.valid()) throw new AuthError();
    const res = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: `Bearer ${Google.token}` } });
    if (res.status === 401) { Google.token = null; throw new AuthError(); }
    if (!res.ok) {
      let msg = '';
      try { const j = await res.json(); msg = (j.error && j.error.message) || ''; } catch (e) { /* not JSON */ }
      throw new DriveError(res.status, msg || `Google Drive returned error ${res.status}.`);
    }
    return res;
  }

  // ---------- Storage: Google Drive ----------

  const DriveStore = {
    rootId: null, dataId: null,

    async findTagged(value) {
      const q = `appProperties has { key='${TAG}' and value='${value}' } and trashed=false`;
      const res = await gfetch(`${DRIVE}?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=10&spaces=drive`);
      const json = await res.json();
      return (json.files && json.files[0]) || null;
    },

    async createFolder(name, parentId, tagValue) {
      const body = { name: safeName(name) || 'Folder', mimeType: 'application/vnd.google-apps.folder' };
      if (parentId) body.parents = [parentId];
      if (tagValue) {
        body.appProperties = { [TAG]: tagValue };
        body.description = `Created by ${CFG.APP_NAME}. Your family’s health records are kept here.`;
      }
      const res = await gfetch(`${DRIVE}?fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      return (await res.json()).id;
    },

    async multipart(meta, blob) {
      const form = new FormData();
      form.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
      form.append('file', blob);
      const res = await gfetch(`${UPLOAD}?uploadType=multipart&fields=id,name,mimeType`, { method: 'POST', body: form });
      return res.json();
    },

    async load() {
      const root = await this.findTagged('root');
      this.rootId = root ? root.id : await this.createFolder(CFG.DRIVE_FOLDER_NAME, null, 'root');
      const file = await this.findTagged('data');
      if (file) {
        this.dataId = file.id;
        const res = await gfetch(`${DRIVE}/${file.id}?alt=media`);
        return normalize(await res.json());
      }
      const data = emptyData();
      const created = await this.multipart({
        name: 'health-data.json',
        parents: [this.rootId],
        mimeType: 'application/json',
        appProperties: { [TAG]: 'data' },
        description: `Used by ${CFG.APP_NAME}. Please don’t edit or delete this file.`,
      }, new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
      this.dataId = created.id;
      return data;
    },

    async save(json) {
      await gfetch(`${UPLOAD}/${this.dataId}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: json });
    },

    upload(file, name, parentId) { return this.multipart({ name, parents: [parentId] }, file); },

    async blob(id) { const res = await gfetch(`${DRIVE}/${id}?alt=media`); return res.blob(); },

    async trash(id) {
      try {
        await gfetch(`${DRIVE}/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) });
      } catch (e) {
        if (!(e instanceof DriveError && e.status === 404)) throw e; // already gone is fine
      }
    },

    async rename(id, name) {
      await gfetch(`${DRIVE}/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: safeName(name) }) });
    },

    driveLink: id => `https://drive.google.com/file/d/${encodeURIComponent(id)}/view`,
    folderLink() { return this.rootId ? `https://drive.google.com/drive/folders/${encodeURIComponent(this.rootId)}` : null; },
  };

  // ---------- Storage: demo (memory only) ----------

  const DemoStore = {
    files: new Map(),
    async save() {},
    async upload(file, name) {
      const id = 'demo-' + uid();
      this.files.set(id, file);
      return { id, name, mimeType: file.type || 'application/octet-stream' };
    },
    async blob(id) {
      const f = this.files.get(id);
      if (!f) throw new Error('This sample record has no real file. Add a record with a photo to try the viewer.');
      return f;
    },
    async trash(id) { this.files.delete(id); },
    async rename() {},
    driveLink: () => null,
    folderLink: () => null,
  };

  function sampleData() {
    const y = new Date().getFullYear();
    const members = [
      { id: 'm1', name: 'Karthik', relation: 'Me', dob: `${y - 36}-07-21`, gender: '', bloodGroup: 'B+', allergies: '', conditions: '', medicines: '', emergencyName: 'Priya (wife)', emergencyPhone: '+91 98765 43211', color: MEMBER_COLORS[0] },
      { id: 'm2', name: 'Amma', relation: 'Mother', dob: `${y - 64}-03-02`, gender: 'Female', bloodGroup: 'O+', allergies: 'Sulfa drugs', conditions: 'Type 2 diabetes\nHigh blood pressure', medicines: 'Metformin 500 mg, twice a day after food\nGlimepiride 1 mg, before breakfast\nTelmisartan 40 mg, once in the morning', emergencyName: 'Karthik (son)', emergencyPhone: '+91 98765 43210', color: MEMBER_COLORS[1] },
      { id: 'm3', name: 'Appa', relation: 'Father', dob: `${y - 69}-11-18`, gender: 'Male', bloodGroup: 'A+', allergies: 'None known', conditions: 'Knee osteoarthritis', medicines: 'Calcium with vitamin D, once a day', emergencyName: 'Karthik (son)', emergencyPhone: '+91 98765 43210', color: MEMBER_COLORS[2] },
      { id: 'm4', name: 'Diya', relation: 'Daughter', dob: `${y - 7}-01-05`, gender: 'Female', bloodGroup: 'B+', allergies: 'Peanuts', conditions: '', medicines: '', emergencyName: 'Karthik (father)', emergencyPhone: '+91 98765 43210', color: MEMBER_COLORS[3] },
    ];
    const rec = (id, memberId, type, title, days, hospital, doctor, amount, notes, categories, prescription = []) =>
      ({ id, memberId, type, title, date: isoOffset(days), hospital, doctor, amount, notes, categories, prescription, files: [], createdAt: new Date().toISOString() });
    // med('Name', '1-0-1' for morning-afternoon-night or 'sos', 'before' | 'after' | '', 'how long')
    const med = (name, when, food, duration) => {
      const [m, a, n] = when === 'sos' ? [0, 0, 0] : when.split('-').map(Number);
      return { name, morning: !!m, afternoon: !!a, night: !!n, sos: when === 'sos', food, duration };
    };
    const records = [
      rec('r1', 'm2', 'report', 'HbA1c and lipid profile', -19, 'Medlab Diagnostics', '', 1850, 'HbA1c 7.2. Doctor wants a repeat test in 3 months.', ['diabetes']),
      rec('r2', 'm2', 'prescription', 'Diabetes follow-up', -17, 'Sri Ram Hospital', 'Dr. Lakshmi R', 600, 'Walk 30 minutes a day. Next visit after the repeat HbA1c test.', ['diabetes', 'heart'], [
        med('Metformin 500 mg', '1-0-1', 'after', '3 months'),
        med('Glimepiride 1 mg', '1-0-0', 'before', '3 months'),
        med('Telmisartan 40 mg', '1-0-0', '', 'ongoing'),
      ]),
      rec('r8', 'm2', 'visit', 'Diabetic eye check-up', -60, 'Vision Eye Hospital', 'Dr. Sundar M', 900, 'No signs of diabetic retinopathy. Check again in one year.', ['eye', 'diabetes'], [
        med('Lubricating eye drops', 'sos', '', ''),
      ]),
      rec('r3', 'm4', 'vaccine', 'Typhoid booster', -41, 'City Children’s Clinic', 'Dr. Arun K', 1450, '', ['children']),
      rec('r4', 'm3', 'visit', 'Knee pain consultation', -106, 'Sri Ram Hospital', 'Dr. Venkat S', 800, 'Avoid climbing stairs for two weeks. Start physiotherapy if pain continues.', ['ortho'], [
        med('Aceclofenac 100 mg + Paracetamol 325 mg', '1-0-1', 'after', '5 days'),
        med('Pantoprazole 40 mg', '1-0-0', 'before', '5 days'),
        med('Calcium with vitamin D3', '0-0-1', 'after', '3 months'),
        med('Diclofenac gel, apply on the knee', '1-0-1', '', '2 weeks'),
      ]),
      rec('r5', 'm3', 'scan', 'Knee X-ray, both knees', -106, 'Sri Ram Hospital', 'Dr. Venkat S', 650, '', ['ortho']),
      rec('r6', 'm1', 'bill', 'Dental cleaning', -150, 'Smile Dental Care', 'Dr. Meena P', 1200, '', ['dental'], [
        med('Chlorhexidine mouthwash', '1-0-1', 'after', '7 days'),
      ]),
      rec('r7', 'm1', 'report', 'Annual health check-up', -340, 'Medlab Diagnostics', '', 3500, '', ['general']),
    ];
    const policies = [
      { id: 'p1', insurer: 'Sample Health Insurance', planName: 'Family Care Plus', policyType: 'Family floater', policyNumber: 'FHP/2026/104582', sumInsured: 1000000, premium: 24500, startDate: isoOffset(-346), renewalDate: isoOffset(19), memberIds: ['m1', 'm4'], tpa: '', helpline: '1800 000 0000', notes: 'Cashless at network hospitals. Inform the insurer within 24 hours of an emergency admission.', files: [] },
      { id: 'p2', insurer: 'Sample Health Insurance', planName: 'Senior Shield', policyType: 'Senior citizen', policyNumber: 'SNR/2026/55310', sumInsured: 500000, premium: 41200, startDate: isoOffset(-209), renewalDate: isoOffset(156), memberIds: ['m2', 'm3'], tpa: '', helpline: '1800 000 0000', notes: 'Waiting period for knee replacement ends at the next renewal.', files: [] },
      { id: 'p3', insurer: 'Employer group cover', planName: 'Group mediclaim', policyType: 'From employer', policyNumber: 'GMC-88213-0042', sumInsured: 300000, premium: '', startDate: isoOffset(-120), renewalDate: isoOffset(245), memberIds: ['m1', 'm4'], tpa: 'Sample TPA Services', helpline: '1800 111 2222', notes: '', files: [] },
    ];
    return { version: 1, members, records, policies, meta: {} };
  }

  // ---------- Saving ----------

  let saveTimer = null, saveChain = Promise.resolve(), saveSeq = 0;

  function saveNow() {
    clearTimeout(saveTimer);
    if (state.mode !== 'drive') { setStatus('demo'); return Promise.resolve(); }
    const snapshot = JSON.stringify(state.data, null, 1);
    const seq = ++saveSeq;
    setStatus('saving');
    saveChain = saveChain
      .then(() => store.save(snapshot))
      .then(() => { if (seq === saveSeq) { state.needsSave = false; setStatus('saved'); } })
      .catch(e => handleError(e, 'save'));
    return saveChain;
  }

  async function ensureAuth() {
    if (state.mode !== 'drive' || Google.valid()) return;
    await Google.signIn();
    if (state.needsSave || state.status === 'reconnect') saveNow();
  }

  async function reconnect() {
    try { await Google.signIn(); saveNow(); }
    catch (e) { toast(e.message); }
  }

  function errorText(e) {
    if (e instanceof AuthError) return 'Your Google sign-in has expired. Try again and Google will ask you to reconnect.';
    if (e instanceof DriveError && e.status === 403) return `Google Drive refused this. Your Drive may be full, or access was removed. ${e.message || ''}`.trim();
    if (e instanceof TypeError) return 'Couldn’t reach Google Drive. Check your internet connection and try again.';
    return (e && e.message) || 'Something went wrong. Try again.';
  }

  function handleError(e, ctx) {
    console.error(e);
    if (e instanceof AuthError) setStatus('reconnect');
    if (ctx === 'save') {
      state.needsSave = true;
      if (!(e instanceof AuthError)) setStatus('error');
    }
    if (ctx !== 'quiet') toast(errorText(e));
  }

  function setStatus(s) {
    state.status = s;
    const el = $('#status');
    if (el) el.innerHTML = statusHTML();
  }

  function statusHTML() {
    switch (state.status) {
      case 'demo': return '<span>Demo: nothing is saved</span>';
      case 'saving': return '<span>Saving…</span>';
      case 'saved': return '<span class="ok">Saved to Drive</span>';
      case 'error': return '<button class="btn sm danger" data-action="retry-save">Not saved. Try again</button>';
      case 'reconnect': return '<button class="btn sm primary" data-action="reconnect">Reconnect to Google</button>';
      default: return '';
    }
  }

  // ---------- Files ----------

  async function folderIdFor(target) {
    if (state.mode !== 'drive') return null;
    if (target.kind === 'insurance') {
      if (!state.data.meta.insuranceFolderId) state.data.meta.insuranceFolderId = await DriveStore.createFolder('Insurance', DriveStore.rootId);
      return state.data.meta.insuranceFolderId;
    }
    const m = target.member;
    if (!m.folderId) m.folderId = await DriveStore.createFolder(m.name, DriveStore.rootId);
    return m.folderId;
  }

  async function uploadTo(target, file, name) {
    try {
      return await store.upload(file, name, await folderIdFor(target));
    } catch (e) {
      // The person may have deleted the folder in Drive. Make a new one and try once more.
      if (e instanceof DriveError && e.status === 404 && state.mode === 'drive') {
        if (target.kind === 'insurance') delete state.data.meta.insuranceFolderId; else delete target.member.folderId;
        return store.upload(file, name, await folderIdFor(target));
      }
      throw e;
    }
  }

  // Uploads new files one by one. Each finished file moves from "pending" to
  // "kept", so if the connection drops, trying again only uploads the rest.
  async function uploadPending(ctl, target, base, msgEl) {
    const total = ctl.pending.length;
    let n = 0;
    while (ctl.pending.length) {
      n++;
      msgEl.textContent = `Uploading ${n} of ${total}…`;
      msgEl.style.color = 'var(--ink-soft)';
      const file = ctl.pending[0];
      const name = safeName(`${base} (${ctl.kept.length + 1})`) + extOf(file);
      const up = await uploadTo(target, file, name);
      ctl.kept.push({ id: up.id, name, mimeType: up.mimeType || file.type || 'application/octet-stream' });
      ctl.pending.shift();
    }
    msgEl.textContent = '';
    msgEl.style.color = '';
  }

  function trashAll(files) {
    for (const f of files) store.trash(f.id).catch(e => console.error(e));
  }

  function filesFieldHTML(label) {
    return `<fieldset class="files">
      <legend>${label}</legend>
      <ul class="file-list" data-files></ul>
      <label class="file-pick">
        <input type="file" multiple accept="image/*,application/pdf" data-picker>
        <span class="btn secondary">Add photos or PDFs</span>
      </label>
      <p class="hint">On a phone, you can take a photo of the paper straight away.</p>
    </fieldset>`;
  }

  function bindFiles(root, initial) {
    const ctl = { kept: [...(initial || [])], removed: [], pending: [] };
    const list = root.querySelector('[data-files]');
    const picker = root.querySelector('[data-picker]');
    const msg = root.querySelector('.form-msg');
    const draw = () => {
      list.innerHTML =
        ctl.kept.map((f, i) => `<li><span>${fileIcon(f)} ${esc(shortName(f.name))}</span>
          <button type="button" class="btn ghost sm" data-rm-kept="${i}">Remove</button></li>`).join('') +
        ctl.pending.map((f, i) => `<li><span>${fileIcon(f)} ${esc(shortName(f.name))}<span class="tag">Not uploaded yet</span></span>
          <button type="button" class="btn ghost sm" data-rm-new="${i}">Remove</button></li>`).join('');
    };
    list.addEventListener('click', e => {
      const k = e.target.closest('[data-rm-kept]');
      const n = e.target.closest('[data-rm-new]');
      if (k) ctl.removed.push(...ctl.kept.splice(Number(k.dataset.rmKept), 1));
      if (n) ctl.pending.splice(Number(n.dataset.rmNew), 1);
      draw();
    });
    picker.addEventListener('change', () => {
      const skipped = [];
      for (const f of picker.files) {
        if (f.size > MAX_FILE_MB * 1024 * 1024) skipped.push(f.name);
        else ctl.pending.push(f);
      }
      picker.value = '';
      msg.textContent = skipped.length ? `Skipped files over ${MAX_FILE_MB} MB: ${skipped.join(', ')}` : '';
      draw();
    });
    draw();
    return ctl;
  }

  function filesButtonsHTML(kind, owner) {
    const files = owner.files || [];
    if (!files.length) return '';
    return `<ul class="file-buttons">${files.map(f => `<li>
      <button type="button" class="btn ghost sm" data-action="view-file" data-kind="${kind}" data-owner="${esc(owner.id)}" data-file="${esc(f.id)}">
        ${fileIcon(f)} ${esc(shortName(f.name))}</button></li>`).join('')}</ul>`;
  }

  let viewerURL = null;
  async function viewFile(kind, ownerId, fileId) {
    const owner = kind === 'policy' ? state.data.policies.find(p => p.id === ownerId) : state.data.records.find(r => r.id === ownerId);
    const f = owner && (owner.files || []).find(x => x.id === fileId);
    if (!f) return;
    const v = $('#viewer');
    v.innerHTML = `<div class="viewer-head"><p>${esc(f.name)}</p>
        <button type="button" class="x" data-action="close" aria-label="Close">×</button></div>
      <div class="viewer-body"><p class="muted">Opening…</p></div>
      <div class="viewer-foot"></div>`;
    v.showModal();
    const body = $('.viewer-body', v), foot = $('.viewer-foot', v);
    const driveLink = store.driveLink(f.id);
    const driveBtn = driveLink ? `<a class="btn secondary" href="${esc(driveLink)}" target="_blank" rel="noopener">Open in Google Drive</a>` : '';
    try {
      await ensureAuth();
      const blob = await store.blob(f.id);
      if (viewerURL) URL.revokeObjectURL(viewerURL);
      viewerURL = URL.createObjectURL(blob);
      if (isImage(f) || /^image\//.test(blob.type)) {
        body.innerHTML = `<img src="${viewerURL}" alt="${esc(f.name)}">`;
      } else if (isPdf(f) || blob.type === 'application/pdf') {
        body.innerHTML = `<iframe src="${viewerURL}" title="${esc(f.name)}"></iframe>`;
      } else {
        body.innerHTML = '<p class="muted">This file can’t be shown here. Download it to open it.</p>';
      }
      foot.innerHTML = `<a class="btn ghost" href="${viewerURL}" download="${esc(f.name)}">Download</a>${driveBtn}
        ${isPdf(f) && driveLink ? '<span class="hint">If the PDF doesn’t show on your phone, use Open in Google Drive.</span>' : ''}`;
    } catch (e) {
      handleError(e, 'quiet');
      body.innerHTML = `<p class="form-msg">${esc(errorText(e))}</p>`;
      foot.innerHTML = driveBtn;
    }
  }

  // ---------- Rendering ----------

  function render() {
    const app = $('#app');
    if (!state.mode) { app.innerHTML = welcomeHTML(); return; }
    if (state.member !== 'all' && !memberById(state.member)) state.member = 'all';
    const demo = state.mode === 'demo';
    const folderLink = store.folderLink();
    const tab = (id, name, color) => `<button class="tab" role="tab" aria-selected="${state.member === id}"
      data-action="set-member" data-id="${esc(id)}" style="--tab:${color}">${esc(name)}</button>`;
    const viewBtn = (v, label) => `<button type="button" aria-pressed="${state.view === v}" data-action="set-view" data-view="${v}">${label}</button>`;

    app.innerHTML = `
      <div class="wrap">
        <header class="topbar">
          <p class="brand">${esc(CFG.APP_NAME)}</p>
          <div class="top-actions">
            <span id="status" class="status">${statusHTML()}</span>
            ${folderLink ? `<a class="btn ghost sm" href="${esc(folderLink)}" target="_blank" rel="noopener">Open in Drive</a>` : ''}
            <button class="btn ghost sm" data-action="signout">${demo ? 'Leave demo' : 'Sign out'}</button>
          </div>
        </header>
        ${demo ? '<p class="demo-bar">This is sample data. Anything you add disappears when you close the page.</p>' : ''}
        <nav class="tabs" role="tablist" aria-label="Family members">
          ${tab('all', 'Everyone', 'var(--ink)')}
          ${state.data.members.map(m => tab(m.id, m.name, memberColor(m))).join('')}
          <button class="tab add" data-action="add-member">+ Add person</button>
        </nav>
        <section class="folder">
          <div class="views" role="group" aria-label="Show">
            ${viewBtn('records', 'Records')}${viewBtn('insurance', 'Insurance')}${viewBtn('health', 'Health info')}
          </div>
          <div id="main">${mainHTML()}</div>
        </section>
        ${footerHTML()}
      </div>
      <button class="btn primary fab" data-action="${fabAction()}">${fabLabel()}</button>`;

    const active = $('.tab[aria-selected="true"]');
    if (active && active.scrollIntoView) active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function fabAction() {
    if (!state.data.members.length) return 'add-member';
    return { records: 'add-record', insurance: 'add-policy', health: 'add-member' }[state.view];
  }
  function fabLabel() {
    return { 'add-member': '+ Add person', 'add-record': '+ Add record', 'add-policy': '+ Add policy' }[fabAction()];
  }

  function welcomeHTML() {
    const deco = [['Me', MEMBER_COLORS[0]], ['Amma', MEMBER_COLORS[1]], ['Appa', MEMBER_COLORS[2]], ['Diya', MEMBER_COLORS[3]]];
    const hint = setupHint();
    return `<main class="welcome">
      <div class="welcome-file">
        <div class="tabs" aria-hidden="true">${deco.map(([n, c], i) => `<span class="tab${i === 1 ? ' on' : ''}" style="--tab:${c}">${n}</span>`).join('')}</div>
        <div class="welcome-card">
          <h1>${esc(CFG.APP_NAME)}</h1>
          <p class="lede">Prescriptions, reports, hospital bills, visit dates and insurance for your whole family, kept in one place.</p>
          <p>Everything is saved in a folder in your own Google Drive. This app has no server and keeps no copy of your records.</p>
          <div class="stack">
            <button class="btn primary big" data-action="signin">Sign in with Google</button>
            <button class="btn ghost big" data-action="demo">Try it with sample data</button>
          </div>
          <p class="welcome-msg muted" id="welcome-msg" role="alert">${esc(hint)}</p>
        </div>
        ${footerHTML()}
      </div>
    </main>`;
  }

  const footerHTML = () => `<footer class="site-foot">
    <p>${esc(CFG.APP_NAME)} stores your records. It doesn’t give medical advice.</p>
    <p><a href="privacy.html">Privacy policy</a> <a href="terms.html">Terms of use</a></p>
  </footer>`;

  function setupHint() {
    if (!CFG.GOOGLE_CLIENT_ID || /PASTE_YOUR/i.test(CFG.GOOGLE_CLIENT_ID)) {
      return 'Google sign-in isn’t set up yet. Add your client ID to config.js (the README explains how). Until then, you can try the sample data.';
    }
    if (location.protocol === 'file:') {
      return 'Google sign-in only works when this page is opened from a web address, such as your GitHub Pages site or http://localhost:8000.';
    }
    return '';
  }

  function mainHTML() {
    if (state.view === 'insurance') return insuranceHTML();
    if (state.view === 'health') return healthHTML();
    return recordsHTML();
  }

  const emptyHTML = (msg, label, action) =>
    `<div class="empty"><p>${msg}</p><button class="btn primary" data-action="${action}">${label}</button></div>`;
  const fact = (k, v, wide) => v ? `<div${wide ? ' class="wide"' : ''}><dt>${k}</dt><dd>${esc(v)}</dd></div>` : '';
  const whoHTML = m => `<span class="who" style="--c:${memberColor(m)}">${esc(m.name)}</span>`;

  // Records

  function recordsHTML() {
    if (!state.data.members.length) {
      return emptyHTML('Start by adding the people whose health records you keep: yourself, your children, your parents.', 'Add yourself', 'add-member');
    }
    const types = [['all', 'All types'], ...RECORD_TYPES.map(t => [t.id, `${t.icon} ${t.label}`])];
    return `<div class="toolbar">
        <label class="search"><span class="sr">Search records</span>
          <input type="search" id="q" placeholder="Search: dental, ortho, sugar…" value="${esc(state.q)}" autocomplete="off"></label>
        <label class="type-filter"><span class="sr">Type of record</span>
          <select id="type">${types.map(([v, l]) => `<option value="${v}" ${state.type === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      </div>
      <div id="cats">${catsHTML()}</div>
      <div id="list">${recordsListHTML()}</div>`;
  }

  // Speciality chips: only the ones this person (or everyone) actually has records for.
  function catsHTML() {
    const counts = {};
    state.data.records
      .filter(r => state.member === 'all' || r.memberId === state.member)
      .forEach(r => (r.categories || []).forEach(id => { if (SPEC[id]) counts[id] = (counts[id] || 0) + 1; }));
    const ids = SPECIALTIES.map(s => s.id).filter(id => counts[id] || id === state.cat);
    if (!ids.length) return '';
    const chip = (id, label, n) => `<button type="button" aria-pressed="${state.cat === id}" data-action="set-cat" data-cat="${id}">
      ${esc(label)}${n ? `<span class="count">${n}</span>` : ''}</button>`;
    return `<div class="cat-row" role="group" aria-label="Filter by speciality">
      ${chip('all', 'All', 0)}${ids.map(id => chip(id, SPEC[id].label, counts[id] || 0)).join('')}</div>`;
  }

  // Every typed word must match something: title, hospital, doctor, notes,
  // person, type, a medicine name, or one of the record's specialities.
  function recordMatches(r, q) {
    const words = q.split(/\s+/).filter(Boolean);
    if (!words.length) return true;
    const m = memberById(r.memberId);
    const text = [r.title, r.hospital, r.doctor, r.notes, m && m.name, TYPE[r.type] && TYPE[r.type].label,
      ...(r.prescription || []).map(x => x.name)].filter(Boolean).join('\n').toLowerCase();
    const specs = (r.categories || []).map(id => SPEC[id]).filter(Boolean);
    return words.every(w => text.includes(w) || specs.some(s => specMatchesWord(s, w)));
  }

  function filteredRecords() {
    const q = state.q.trim().toLowerCase();
    return state.data.records.filter(r => {
      if (state.member !== 'all' && r.memberId !== state.member) return false;
      if (state.type !== 'all' && r.type !== state.type) return false;
      if (state.cat !== 'all' && !(r.categories || []).includes(state.cat)) return false;
      return recordMatches(r, q);
    }).sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));
  }

  function recordsListHTML() {
    const recs = filteredRecords();
    const year = String(new Date().getFullYear());
    const who = state.member === 'all' ? null : memberById(state.member);
    const spent = state.data.records
      .filter(r => (!who || r.memberId === who.id) && (r.date || '').startsWith(year))
      .reduce((s, r) => s + (Number(r.amount) || 0), 0);
    let html = spent > 0
      ? `<p class="summary">Spent on health in ${year}${who ? ` for ${esc(who.name)}` : ''}: <strong>${money(spent)}</strong></p>`
      : '';

    if (!recs.length) {
      if (state.q || state.type !== 'all' || state.cat !== 'all') return html + '<p class="empty">No records match. Try a different word, type or speciality.</p>';
      return html + emptyHTML(who
        ? `No records for ${esc(who.name)} yet.`
        : 'No records yet. Add a prescription, report, bill or hospital visit and it will appear here by date.', 'Add record', 'add-record');
    }

    let curYear = '', curMonth = '', open = false;
    for (const r of recs) {
      const d = parseISO(r.date) || new Date(0);
      const y = String(d.getFullYear());
      const mKey = `${y}-${d.getMonth()}`;
      if (y !== curYear) {
        if (open) { html += '</ol>'; open = false; }
        html += `<h3 class="year">${y}</h3>`;
        curYear = y; curMonth = '';
      }
      if (mKey !== curMonth) {
        if (open) html += '</ol>';
        html += `<h4 class="month">${d.toLocaleDateString('en-IN', { month: 'long' })}</h4><ol class="rows">`;
        open = true; curMonth = mKey;
      }
      html += rowHTML(r, d);
    }
    if (open) html += '</ol>';
    return html;
  }

  function rowHTML(r, d) {
    const m = memberById(r.memberId);
    const t = TYPE[r.type] || TYPE.other;
    const files = (r.files || []).length;
    const meds = (r.prescription || []).length;
    return `<li><button class="row" data-action="open-record" data-id="${esc(r.id)}">
      <span class="day" aria-hidden="true">${d.getDate()}</span>
      <span class="row-main">
        <span class="row-title"><span aria-hidden="true">${t.icon}</span> ${esc(r.title || t.label)}</span>
        <span class="row-meta">
          ${m ? whoHTML(m) : ''}
          ${r.title ? `<span>${esc(t.label)}</span>` : ''}
          ${r.hospital ? `<span>${esc(r.hospital)}</span>` : ''}
          ${specTagsHTML(r.categories)}
          <span class="sr">${esc(fmtDate(r.date))}</span>
        </span>
      </span>
      <span class="row-side">
        ${r.amount ? `<span class="amt">${money(r.amount)}</span>` : ''}
        ${meds ? `<span>💊 ${plural(meds, 'medicine')}</span>` : ''}
        ${files ? `<span>📎 ${plural(files, 'file')}</span>` : ''}
      </span>
    </button></li>`;
  }

  function refreshList() {
    const cats = $('#cats');
    if (cats) cats.innerHTML = catsHTML();
    const list = $('#list');
    if (list) list.innerHTML = recordsListHTML();
  }

  const specTagsHTML = ids => (ids || []).filter(id => SPEC[id]).map(id => `<span class="cat-tag">${esc(SPEC[id].label)}</span>`).join('');

  // ---------- Prescriptions ----------

  const rxCode = x => (x.morning || x.afternoon || x.night) ? `${+!!x.morning}-${+!!x.afternoon}-${+!!x.night}` : '';

  function rxWhenText(x) {
    const parts = [x.morning && 'morning', x.afternoon && 'afternoon', x.night && 'night'].filter(Boolean);
    let when = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : (parts[0] || '');
    if (x.sos) when = when ? `${when}, or when needed` : 'only when needed';
    const food = x.food === 'before' ? 'before food' : x.food === 'after' ? 'after food' : '';
    const dur = x.duration ? (/^\d/.test(x.duration) ? `for ${x.duration}` : x.duration) : '';
    const s = [when, food, dur].filter(Boolean).join(', ');
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function rxListHTML(meds) {
    if (!meds || !meds.length) return '';
    return `<ul class="meds">${meds.map(x => `<li>
      <span class="med-n"><span aria-hidden="true">💊</span> ${esc(x.name)}${rxCode(x) ? ` <span class="med-code" title="Morning, afternoon, night">${rxCode(x)}</span>` : ''}</span>
      ${rxWhenText(x) ? `<span class="med-how">${esc(rxWhenText(x))}</span>` : ''}
    </li>`).join('')}</ul>`;
  }

  function medRowHTML(x = {}) {
    const box = (k, label) => `<label class="check"><input type="checkbox" data-k="${k}" ${x[k] ? 'checked' : ''}> ${label}</label>`;
    const opt = (v, label) => `<option value="${v}" ${x.food === v ? 'selected' : ''}>${label}</option>`;
    return `<li class="med" data-med>
      <div class="med-top">
        <label>Medicine
          <input data-k="name" value="${esc(x.name)}" list="med-names" placeholder="Name and strength, for example Paracetamol 650 mg" autocomplete="off"></label>
        <button type="button" class="btn ghost sm" data-rm-med>Remove</button>
      </div>
      <div class="checks" role="group" aria-label="When to take it">
        ${box('morning', 'Morning')}${box('afternoon', 'Afternoon')}${box('night', 'Night')}${box('sos', 'Only when needed')}
      </div>
      <div class="med-row">
        <label>Food
          <select data-k="food">${opt('', 'Not mentioned')}${opt('before', 'Before food')}${opt('after', 'After food')}</select></label>
        <label>For how long
          <input data-k="duration" value="${esc(x.duration)}" placeholder="For example: 5 days, 3 months, ongoing" autocomplete="off"></label>
      </div>
    </li>`;
  }

  function rxFieldHTML(meds) {
    const names = uniq(state.data.records.flatMap(r => (r.prescription || []).map(x => x.name)));
    return `<fieldset>
      <legend>Prescription</legend>
      <p class="hint" style="margin:0 0 10px">The medicines the doctor wrote. You can also attach a photo of the prescription paper below.</p>
      <ol class="med-list" data-meds>${(meds || []).map(medRowHTML).join('')}</ol>
      <button type="button" class="btn secondary" data-add-med>+ Add medicine</button>
      <datalist id="med-names">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
    </fieldset>`;
  }

  // Wires up the Add/Remove medicine buttons. Returns a function that reads the medicines.
  function bindMeds(root) {
    const list = root.querySelector('[data-meds]');
    root.querySelector('[data-add-med]').addEventListener('click', () => {
      list.insertAdjacentHTML('beforeend', medRowHTML({}));
      list.lastElementChild.querySelector('[data-k="name"]').focus();
    });
    list.addEventListener('click', e => {
      const b = e.target.closest('[data-rm-med]');
      if (b) b.closest('[data-med]').remove();
    });
    return () => [...list.querySelectorAll('[data-med]')].map(li => {
      const f = k => li.querySelector(`[data-k="${k}"]`);
      return {
        name: clean(f('name').value), morning: f('morning').checked, afternoon: f('afternoon').checked,
        night: f('night').checked, sos: f('sos').checked, food: f('food').value, duration: clean(f('duration').value),
      };
    }).filter(x => x.name);
  }

  function specFieldHTML(selected) {
    const sel = new Set(selected || []);
    return `<fieldset>
      <legend>What is it about?</legend>
      <div class="checks">${SPECIALTIES.map(s => `<label class="check"><input type="checkbox" name="categories" value="${s.id}" ${sel.has(s.id) ? 'checked' : ''}> ${esc(s.label)}</label>`).join('')}</div>
      <p class="hint">Pick one or more. You can then find it by tapping Dental, Ortho and so on, or by searching.</p>
    </fieldset>`;
  }

  // Insurance

  function renewalBadge(dateStr) {
    const n = daysUntil(dateStr);
    if (n === null) return '';
    if (n < 0) return `<span class="badge danger">Expired ${plural(-n, 'day')} ago</span>`;
    if (n === 0) return '<span class="badge warn">Renews today</span>';
    if (n <= 45) return `<span class="badge warn">Renews in ${plural(n, 'day')}</span>`;
    return `<span class="badge">Renews ${esc(fmtDate(dateStr))}</span>`;
  }

  function insuranceHTML() {
    const who = state.member === 'all' ? null : memberById(state.member);
    const pols = state.data.policies
      .filter(p => !who || (p.memberIds || []).includes(who.id))
      .sort((a, b) => (a.renewalDate || '9999').localeCompare(b.renewalDate || '9999'));
    if (!pols.length) {
      return emptyHTML(who
        ? `No insurance policy covers ${esc(who.name)} yet.`
        : 'Add your health insurance policies to keep policy numbers, claim helplines and renewal dates handy.', 'Add policy', 'add-policy');
    }
    return `<div class="cards">${pols.map(policyHTML).join('')}</div>`;
  }

  function policyHTML(p) {
    const covered = (p.memberIds || []).map(memberById).filter(Boolean);
    const sub = [p.planName, p.policyType].filter(Boolean).join(', ');
    return `<article class="policy">
      <div class="policy-top">
        <div><h3>${esc(p.insurer)}</h3>${sub ? `<p>${esc(sub)}</p>` : ''}</div>
        ${renewalBadge(p.renewalDate)}
      </div>
      <dl class="facts">
        ${fact('Policy number', p.policyNumber, true)}
        ${fact('Sum insured', money(p.sumInsured))}
        ${fact('Yearly premium', money(p.premium))}
        ${fact('Renewal date', fmtDate(p.renewalDate))}
        ${fact('TPA', p.tpa)}
      </dl>
      ${covered.length ? `<div class="chips" aria-label="People covered">${covered.map(m => `<span class="chip" style="--c:${memberColor(m)}">${esc(m.name)}</span>`).join('')}</div>` : ''}
      ${p.notes ? `<p class="note">${esc(p.notes)}</p>` : ''}
      ${filesButtonsHTML('policy', p)}
      <div class="card-actions">
        ${p.helpline ? `<a class="btn secondary" href="tel:${esc(tel(p.helpline))}">Call ${esc(p.helpline)}</a>` : ''}
        <button class="btn ghost" data-action="edit-policy" data-id="${esc(p.id)}">Edit</button>
      </div>
    </article>`;
  }

  // Health info

  function healthHTML() {
    const people = state.member === 'all' ? state.data.members : [memberById(state.member)].filter(Boolean);
    if (!people.length) {
      return emptyHTML('Add the people in your family to keep their blood group, allergies, medicines and emergency contacts in one place.', 'Add a person', 'add-member');
    }
    return `<div class="cards">${people.map(personHTML).join('')}</div>`;
  }

  function personHTML(m) {
    const recs = state.data.records.filter(r => r.memberId === m.id);
    const count = recs.length;
    const seen = SPECIALTIES.filter(s => recs.some(r => (r.categories || []).includes(s.id)));
    const latestRx = recs.filter(r => (r.prescription || []).length)
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''))[0];
    const sub = [m.relation, ageText(m.dob)].filter(Boolean).join(', ');
    const contact = (m.emergencyName || m.emergencyPhone)
      ? `<div><dt>Emergency contact</dt><dd>${esc(m.emergencyName || '')}${m.emergencyPhone ? ` <a href="tel:${esc(tel(m.emergencyPhone))}">${esc(m.emergencyPhone)}</a>` : ''}</dd></div>`
      : '';
    return `<article class="person" style="--c:${memberColor(m)}">
      <div class="person-top">
        <div><h3>${esc(m.name)}</h3>${sub ? `<p>${esc(sub)}</p>` : ''}</div>
        ${m.bloodGroup ? `<span class="blood" title="Blood group">${esc(m.bloodGroup)}</span>` : ''}
      </div>
      <dl class="facts one">
        ${fact('Allergies', m.allergies)}
        ${fact('Health conditions', m.conditions)}
        ${fact('Regular medicines', m.medicines)}
        ${contact}
      </dl>
      ${seen.length ? `<div><p class="mini-head">Seen for</p><div class="chips">${seen.map(s =>
        `<button class="btn secondary sm" data-action="show-cat" data-id="${esc(m.id)}" data-cat="${s.id}">${esc(s.label)}</button>`).join('')}</div></div>` : ''}
      ${latestRx ? `<div class="latest-rx">
        <p class="mini-head">Latest prescription</p>
        <p class="rx-from">${esc([latestRx.doctor, latestRx.hospital].filter(Boolean).join(', '))}${latestRx.date ? `<br><span class="muted">${esc(fmtDate(latestRx.date))}</span>` : ''}</p>
        ${rxListHTML(latestRx.prescription)}
        <button class="btn ghost sm" data-action="open-record" data-id="${esc(latestRx.id)}">Open this visit</button>
      </div>` : ''}
      <p class="muted">${plural(count, 'record')}</p>
      <div class="card-actions">
        <button class="btn secondary" data-action="emergency" data-id="${esc(m.id)}">Show emergency card</button>
        <button class="btn ghost" data-action="edit-member" data-id="${esc(m.id)}">Edit</button>
      </div>
    </article>`;
  }

  // ---------- Dialogs ----------

  function openDialog(html) {
    const d = $('#dlg');
    d.innerHTML = html;
    if (!d.open) d.showModal();
    return d;
  }
  function closeDialog(d = $('#dlg')) { if (d && d.open) d.close(); }

  const head = title => `<header class="dlg-head"><h2>${title}</h2>
    <button type="button" class="x" data-action="close" aria-label="Close">×</button></header>`;

  // Record: details

  function recordDetail(id) {
    const r = state.data.records.find(x => x.id === id);
    if (!r) return;
    const m = memberById(r.memberId);
    const t = TYPE[r.type] || TYPE.other;
    openDialog(`<div class="sheet">
      ${head(`<span aria-hidden="true">${t.icon}</span> ${esc(r.title || t.label)}`)}
      <div class="dlg-body">
        <dl class="facts">
          ${m ? `<div><dt>For</dt><dd>${whoHTML(m)}</dd></div>` : ''}
          ${fact('Type', t.label)}
          ${fact('Date', fmtDate(r.date))}
          ${fact('Hospital, clinic or lab', r.hospital)}
          ${fact('Doctor', r.doctor)}
          ${fact('Amount paid', money(r.amount))}
        </dl>
        ${(r.categories || []).length ? `<div class="cat-tags">${specTagsHTML(r.categories)}</div>` : ''}
        ${r.notes ? `<p class="note">${esc(r.notes)}</p>` : ''}
        ${(r.prescription || []).length ? `<h3 class="sub">Prescription${r.doctor ? ` from ${esc(r.doctor)}` : ''}</h3>${rxListHTML(r.prescription)}` : ''}
        ${(r.files || []).length ? `<h3 class="sub">Files</h3>${filesButtonsHTML('record', r)}` : '<p class="hint">No photos or PDFs attached.</p>'}
      </div>
      <footer class="dlg-foot">
        <button type="button" class="btn danger" data-action="delete-record" data-id="${esc(r.id)}">Delete</button>
        <span class="spacer"></span>
        <button type="button" class="btn ghost" data-action="edit-record" data-id="${esc(r.id)}">Edit</button>
        <button type="button" class="btn primary" data-action="close">Done</button>
      </footer>
    </div>`);
  }

  // Record: add or edit

  function recordForm(existing) {
    const isNew = !existing;
    const r = existing || {
      memberId: state.member !== 'all' ? state.member : state.data.members[0].id,
      type: 'visit', title: '', date: todayISO(), hospital: '', doctor: '', amount: '', notes: '', files: [],
      categories: state.cat !== 'all' ? [state.cat] : [], prescription: [],
    };
    const hospitals = uniq(state.data.records.map(x => x.hospital));
    const doctors = uniq(state.data.records.map(x => x.doctor));
    const d = openDialog(`<form class="sheet" novalidate>
      ${head(isNew ? 'Add record' : 'Edit record')}
      <div class="dlg-body">
        <div class="grid">
          <label>Who is this for?
            <select name="memberId">${state.data.members.map(m => `<option value="${esc(m.id)}" ${m.id === r.memberId ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>
          <label>Type
            <select name="type">${RECORD_TYPES.map(t => `<option value="${t.id}" ${t.id === r.type ? 'selected' : ''}>${t.icon} ${t.label}</option>`).join('')}</select></label>
          <label class="span2">Title
            <input name="title" value="${esc(r.title)}" placeholder="For example: Fever check-up, Blood sugar test" autocomplete="off"></label>
          <label>Date
            <input type="date" name="date" value="${esc(r.date)}"></label>
          <label>Amount paid (₹)
            <input type="number" name="amount" min="0" step="any" inputmode="decimal" value="${esc(r.amount ?? '')}" placeholder="Optional"></label>
          <label>Hospital, clinic or lab
            <input name="hospital" value="${esc(r.hospital)}" list="hospital-list" autocomplete="off"></label>
          <label>Doctor
            <input name="doctor" value="${esc(r.doctor)}" list="doctor-list" autocomplete="off"></label>
          <label class="span2">Notes
            <textarea name="notes" rows="3" placeholder="Anything you want to remember">${esc(r.notes)}</textarea></label>
        </div>
        <datalist id="hospital-list">${hospitals.map(h => `<option value="${esc(h)}">`).join('')}</datalist>
        <datalist id="doctor-list">${doctors.map(h => `<option value="${esc(h)}">`).join('')}</datalist>
        ${specFieldHTML(r.categories)}
        ${rxFieldHTML(r.prescription)}
        ${filesFieldHTML('Photos and PDFs')}
        <p class="form-msg" role="alert"></p>
      </div>
      <footer class="dlg-foot">
        <button type="button" class="btn ghost" data-action="close">Cancel</button>
        <button type="submit" class="btn primary">${isNew ? 'Add record' : 'Save changes'}</button>
      </footer>
    </form>`);

    const form = $('form', d);
    const ctl = bindFiles(form, r.files);
    const readMeds = bindMeds(form);
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const fd = new FormData(form);
      const msg = $('.form-msg', form), btn = $('[type=submit]', form);
      const member = memberById(fd.get('memberId'));
      const date = clean(fd.get('date'));
      if (!member) { msg.textContent = 'Choose who this record is for.'; return; }
      if (!parseISO(date)) { msg.textContent = 'Add the date on the record.'; return; }
      btn.disabled = true; msg.textContent = '';
      try {
        await ensureAuth();
        const type = TYPE[fd.get('type')] ? fd.get('type') : 'other';
        const title = clean(fd.get('title'));
        await uploadPending(ctl, { kind: 'member', member }, `${date} ${TYPE[type].label}${title ? ` - ${title}` : ''}`, msg);
        const rec = isNew ? { id: uid(), createdAt: new Date().toISOString() } : existing;
        Object.assign(rec, {
          memberId: member.id, type, title, date,
          hospital: clean(fd.get('hospital')), doctor: clean(fd.get('doctor')),
          amount: num(fd.get('amount')), notes: clean(fd.get('notes')),
          categories: fd.getAll('categories').filter(id => SPEC[id]), prescription: readMeds(),
          files: ctl.kept, updatedAt: new Date().toISOString(),
        });
        if (isNew) state.data.records.push(rec);
        trashAll(ctl.removed);
        closeDialog(); render(); saveNow();
        toast(isNew ? 'Record added' : 'Changes saved');
      } catch (err) {
        handleError(err, 'quiet');
        msg.style.color = '';
        msg.textContent = errorText(err);
        btn.disabled = false;
      }
    });
  }

  async function deleteRecord(id) {
    const r = state.data.records.find(x => x.id === id);
    if (!r) return;
    const label = r.title || (TYPE[r.type] || TYPE.other).label;
    const files = r.files || [];
    if (!confirm(`Delete “${label}”?${files.length && state.mode === 'drive' ? ' Its files will move to the trash in your Google Drive.' : ''}`)) return;
    try {
      if (files.length) { await ensureAuth(); for (const f of files) await store.trash(f.id); }
    } catch (e) { handleError(e); return; }
    state.data.records = state.data.records.filter(x => x.id !== id);
    closeDialog(); render(); saveNow();
    toast('Record deleted');
  }

  // Person: add or edit

  function memberForm(existing) {
    const isNew = !existing;
    const m = existing || {
      name: '', relation: state.data.members.length ? '' : 'Me', dob: '', gender: '', bloodGroup: '',
      allergies: '', conditions: '', medicines: '', emergencyName: '', emergencyPhone: '',
    };
    const title = isNew ? (state.data.members.length ? 'Add a person' : 'Add yourself first') : `Edit ${esc(m.name)}`;
    const opt = (list, val, blank) => `<option value="">${blank}</option>` +
      list.map(x => `<option ${x === val ? 'selected' : ''}>${esc(x)}</option>`).join('');
    const d = openDialog(`<form class="sheet" novalidate>
      ${head(title)}
      <div class="dlg-body">
        <div class="grid">
          <label>Name
            <input name="name" value="${esc(m.name)}" placeholder="For example: Amma, Ravi" autocomplete="off"></label>
          <label>Relation to you
            <input name="relation" value="${esc(m.relation)}" list="relations" autocomplete="off"></label>
          <label>Date of birth
            <input type="date" name="dob" value="${esc(m.dob)}" max="${todayISO()}"></label>
          <label>Blood group
            <select name="bloodGroup">${opt(BLOOD_GROUPS, m.bloodGroup, 'Not known')}</select></label>
          <label>Gender
            <select name="gender">${opt(['Female', 'Male', 'Other'], m.gender, 'Prefer not to say')}</select></label>
          <label class="span2">Allergies
            <textarea name="allergies" rows="2" placeholder="Medicines or foods that cause a reaction">${esc(m.allergies)}</textarea></label>
          <label class="span2">Health conditions
            <textarea name="conditions" rows="2" placeholder="For example: diabetes, asthma, high blood pressure">${esc(m.conditions)}</textarea></label>
          <label class="span2">Regular medicines
            <textarea name="medicines" rows="3" placeholder="Name, strength and when to take it">${esc(m.medicines)}</textarea></label>
          <label>Emergency contact
            <input name="emergencyName" value="${esc(m.emergencyName)}" autocomplete="off"></label>
          <label>Their phone number
            <input type="tel" name="emergencyPhone" value="${esc(m.emergencyPhone)}" inputmode="tel"></label>
        </div>
        <datalist id="relations">${RELATIONS.map(x => `<option value="${x}">`).join('')}</datalist>
        <p class="form-msg" role="alert"></p>
      </div>
      <footer class="dlg-foot">
        ${isNew ? '' : `<button type="button" class="btn danger" data-action="delete-member" data-id="${esc(m.id)}">Delete</button><span class="spacer"></span>`}
        <button type="button" class="btn ghost" data-action="close">Cancel</button>
        <button type="submit" class="btn primary">${isNew ? 'Add person' : 'Save changes'}</button>
      </footer>
    </form>`);

    const form = $('form', d);
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const fd = new FormData(form);
      const msg = $('.form-msg', form);
      const name = clean(fd.get('name'));
      if (!name) { msg.textContent = 'Add a name.'; return; }
      const prevName = existing && existing.name;
      const person = isNew ? { id: uid(), color: nextColor(), createdAt: new Date().toISOString() } : existing;
      Object.assign(person, {
        name, relation: clean(fd.get('relation')), dob: clean(fd.get('dob')), gender: clean(fd.get('gender')),
        bloodGroup: clean(fd.get('bloodGroup')), allergies: clean(fd.get('allergies')),
        conditions: clean(fd.get('conditions')), medicines: clean(fd.get('medicines')),
        emergencyName: clean(fd.get('emergencyName')), emergencyPhone: clean(fd.get('emergencyPhone')),
      });
      if (isNew) { state.data.members.push(person); state.member = person.id; }
      if (!isNew && person.folderId && prevName !== name && state.mode === 'drive') {
        ensureAuth().then(() => store.rename(person.folderId, name)).catch(err => console.error(err));
      }
      closeDialog(); render(); saveNow();
      toast(isNew ? `${name} added` : 'Changes saved');
    });
  }

  async function deleteMember(id) {
    const m = memberById(id);
    if (!m) return;
    const n = state.data.records.filter(r => r.memberId === id).length;
    const drive = state.mode === 'drive' && m.folderId;
    if (!confirm(`Delete ${m.name}${n ? ` and ${plural(n, 'record')}` : ''}?${drive ? ' Their files will move to the trash in your Google Drive.' : ''}`)) return;
    try {
      if (drive) { await ensureAuth(); await store.trash(m.folderId); }
    } catch (e) { handleError(e); return; }
    state.data.records = state.data.records.filter(r => r.memberId !== id);
    state.data.members = state.data.members.filter(x => x.id !== id);
    state.data.policies.forEach(p => { p.memberIds = (p.memberIds || []).filter(x => x !== id); });
    if (state.member === id) state.member = 'all';
    closeDialog(); render(); saveNow();
    toast(`${m.name} deleted`);
  }

  // Insurance policy: add or edit

  function policyForm(existing) {
    const isNew = !existing;
    const p = existing || {
      insurer: '', planName: '', policyType: 'Family floater', policyNumber: '', sumInsured: '', premium: '',
      startDate: '', renewalDate: '', memberIds: state.member !== 'all' ? [state.member] : [], tpa: '', helpline: '', notes: '', files: [],
    };
    const d = openDialog(`<form class="sheet" novalidate>
      ${head(isNew ? 'Add insurance policy' : 'Edit policy')}
      <div class="dlg-body">
        <div class="grid">
          <label class="span2">Insurance company
            <input name="insurer" value="${esc(p.insurer)}" autocomplete="off"></label>
          <label>Plan name
            <input name="planName" value="${esc(p.planName)}" autocomplete="off"></label>
          <label>Type of policy
            <select name="policyType">${POLICY_TYPES.map(x => `<option ${x === p.policyType ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
          <label>Policy number
            <input name="policyNumber" value="${esc(p.policyNumber)}" autocomplete="off"></label>
          <label>Sum insured (₹)
            <input type="number" name="sumInsured" min="0" step="any" inputmode="numeric" value="${esc(p.sumInsured ?? '')}"></label>
          <label>Yearly premium (₹)
            <input type="number" name="premium" min="0" step="any" inputmode="numeric" value="${esc(p.premium ?? '')}"></label>
          <label>Start date
            <input type="date" name="startDate" value="${esc(p.startDate)}"></label>
          <label>Renewal date
            <input type="date" name="renewalDate" value="${esc(p.renewalDate)}"></label>
          <label>TPA (claim processing company)
            <input name="tpa" value="${esc(p.tpa)}" autocomplete="off"></label>
          <label>Claim helpline
            <input type="tel" name="helpline" value="${esc(p.helpline)}" inputmode="tel"></label>
        </div>
        <fieldset>
          <legend>Who is covered?</legend>
          <div class="checks">${state.data.members.map(m => `<label class="check">
            <input type="checkbox" name="memberIds" value="${esc(m.id)}" ${(p.memberIds || []).includes(m.id) ? 'checked' : ''}>
            ${whoHTML(m)}</label>`).join('') || '<p class="hint">Add people first to mark who is covered.</p>'}</div>
        </fieldset>
        <label class="span2" style="margin-top:18px">Notes
          <textarea name="notes" rows="3" placeholder="Waiting periods, cashless hospitals, agent’s phone number">${esc(p.notes)}</textarea></label>
        ${filesFieldHTML('Policy document and e-cards')}
        <p class="form-msg" role="alert"></p>
      </div>
      <footer class="dlg-foot">
        ${isNew ? '' : `<button type="button" class="btn danger" data-action="delete-policy" data-id="${esc(p.id)}">Delete</button><span class="spacer"></span>`}
        <button type="button" class="btn ghost" data-action="close">Cancel</button>
        <button type="submit" class="btn primary">${isNew ? 'Add policy' : 'Save changes'}</button>
      </footer>
    </form>`);

    const form = $('form', d);
    const ctl = bindFiles(form, p.files);
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const fd = new FormData(form);
      const msg = $('.form-msg', form), btn = $('[type=submit]', form);
      const insurer = clean(fd.get('insurer'));
      if (!insurer) { msg.textContent = 'Add the insurance company’s name.'; return; }
      btn.disabled = true; msg.textContent = '';
      try {
        await ensureAuth();
        const policyNumber = clean(fd.get('policyNumber'));
        await uploadPending(ctl, { kind: 'insurance' }, `${insurer}${policyNumber ? ` ${policyNumber}` : ''}`, msg);
        const pol = isNew ? { id: uid(), createdAt: new Date().toISOString() } : existing;
        Object.assign(pol, {
          insurer, planName: clean(fd.get('planName')), policyType: clean(fd.get('policyType')), policyNumber,
          sumInsured: num(fd.get('sumInsured')), premium: num(fd.get('premium')),
          startDate: clean(fd.get('startDate')), renewalDate: clean(fd.get('renewalDate')),
          memberIds: fd.getAll('memberIds'), tpa: clean(fd.get('tpa')), helpline: clean(fd.get('helpline')),
          notes: clean(fd.get('notes')), files: ctl.kept, updatedAt: new Date().toISOString(),
        });
        if (isNew) state.data.policies.push(pol);
        trashAll(ctl.removed);
        closeDialog(); render(); saveNow();
        toast(isNew ? 'Policy added' : 'Changes saved');
      } catch (err) {
        handleError(err, 'quiet');
        msg.style.color = '';
        msg.textContent = errorText(err);
        btn.disabled = false;
      }
    });
  }

  async function deletePolicy(id) {
    const p = state.data.policies.find(x => x.id === id);
    if (!p) return;
    const files = p.files || [];
    if (!confirm(`Delete the ${p.insurer} policy?${files.length && state.mode === 'drive' ? ' Its files will move to the trash in your Google Drive.' : ''}`)) return;
    try {
      if (files.length) { await ensureAuth(); for (const f of files) await store.trash(f.id); }
    } catch (e) { handleError(e); return; }
    state.data.policies = state.data.policies.filter(x => x.id !== id);
    closeDialog(); render(); saveNow();
    toast('Policy deleted');
  }

  // Emergency card

  function emergencyCard(m) {
    if (!m) return;
    const pols = state.data.policies.filter(p => (p.memberIds || []).includes(m.id));
    const sub = [ageText(m.dob), m.dob ? `born ${fmtDate(m.dob)}` : '', m.gender].filter(Boolean).join(', ');
    const row = (k, v) => `<div><dt>${k}</dt><dd>${esc(v || 'None recorded')}</dd></div>`;
    openDialog(`<div class="sheet">
      ${head('Emergency card')}
      <div class="dlg-body">
        <p class="em-name">${esc(m.name)}</p>
        ${sub ? `<p class="em-sub">${esc(sub)}</p>` : ''}
        <div class="em-blood"><span>Blood group</span><strong>${esc(m.bloodGroup || 'Not known')}</strong></div>
        <dl class="em-facts">
          ${row('Allergies', m.allergies)}
          ${row('Health conditions', m.conditions)}
          ${row('Regular medicines', m.medicines)}
          ${(m.emergencyName || m.emergencyPhone) ? `<div><dt>Emergency contact</dt><dd>${esc(m.emergencyName || '')}${m.emergencyPhone ? `<br><a href="tel:${esc(tel(m.emergencyPhone))}">${esc(m.emergencyPhone)}</a>` : ''}</dd></div>` : ''}
          ${pols.map(p => `<div><dt>Health insurance</dt><dd>${esc(p.insurer)}${p.policyNumber ? `<br>Policy ${esc(p.policyNumber)}` : ''}${p.helpline ? `<br><a href="tel:${esc(tel(p.helpline))}">${esc(p.helpline)}</a>` : ''}</dd></div>`).join('')}
        </dl>
      </div>
    </div>`);
  }

  // ---------- Sign in, demo, sign out ----------

  async function signIn(btn) {
    const msg = $('#welcome-msg');
    const hint = setupHint();
    if (hint) { msg.textContent = hint; msg.classList.add('err'); return; }
    const label = btn.textContent;
    btn.disabled = true; btn.textContent = 'Connecting to Google…';
    msg.textContent = ''; msg.classList.remove('err');
    try {
      await Google.signIn();
      btn.textContent = 'Opening your records…';
      store = DriveStore;
      state.data = await DriveStore.load();
      state.mode = 'drive';
      state.status = 'saved';
      resetView(); render(); window.scrollTo(0, 0);
    } catch (e) {
      console.error(e);
      msg.textContent = errorText(e); msg.classList.add('err');
      btn.disabled = false; btn.textContent = label;
    }
  }

  function startDemo() {
    store = DemoStore;
    state.data = sampleData();
    state.mode = 'demo';
    state.status = 'demo';
    resetView(); render(); window.scrollTo(0, 0);
  }

  function resetView() { state.member = 'all'; state.view = 'records'; state.q = ''; state.type = 'all'; state.cat = 'all'; }

  function signOut() {
    const unsaved = state.mode === 'drive' && ['saving', 'error', 'reconnect'].includes(state.status);
    if (unsaved && !confirm('Some changes haven’t been saved to Drive yet. Sign out anyway?')) return;
    Google.signOut();
    DriveStore.rootId = null; DriveStore.dataId = null;
    DemoStore.files.clear();
    store = null;
    state.mode = null; state.data = emptyData(); state.status = 'idle'; state.needsSave = false;
    closeDialog(); render();
  }

  // ---------- Toast ----------

  let toastTimer;
  function toast(text) {
    const t = $('#toast');
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 3500);
  }

  // ---------- Events ----------

  document.addEventListener('click', e => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const id = el.dataset.id;
    switch (el.dataset.action) {
      case 'signin': return signIn(el);
      case 'demo': return startDemo();
      case 'signout': return signOut();
      case 'set-member': state.member = id; return render();
      case 'set-view': state.view = el.dataset.view; return render();
      case 'set-cat': state.cat = el.dataset.cat; return refreshList();
      case 'show-cat':
        Object.assign(state, { member: id, view: 'records', cat: el.dataset.cat, q: '', type: 'all' });
        render(); return window.scrollTo(0, 0);
      case 'add-member': return memberForm(null);
      case 'edit-member': return memberForm(memberById(id));
      case 'delete-member': return deleteMember(id);
      case 'add-record': return state.data.members.length ? recordForm(null) : memberForm(null);
      case 'open-record': return recordDetail(id);
      case 'edit-record': return recordForm(state.data.records.find(r => r.id === id));
      case 'delete-record': return deleteRecord(id);
      case 'add-policy': return policyForm(null);
      case 'edit-policy': return policyForm(state.data.policies.find(p => p.id === id));
      case 'delete-policy': return deletePolicy(id);
      case 'emergency': return emergencyCard(memberById(id));
      case 'view-file': return viewFile(el.dataset.kind, el.dataset.owner, el.dataset.file);
      case 'reconnect': return reconnect();
      case 'retry-save': return ensureAuth().then(saveNow).catch(err => handleError(err));
      case 'close': return closeDialog(el.closest('dialog'));
    }
  });

  document.addEventListener('input', e => {
    if (e.target.id === 'q') { state.q = e.target.value; refreshList(); }
  });
  document.addEventListener('change', e => {
    if (e.target.id === 'type') { state.type = e.target.value; refreshList(); }
  });

  $('#viewer').addEventListener('close', () => {
    if (viewerURL) { URL.revokeObjectURL(viewerURL); viewerURL = null; }
    $('#viewer').innerHTML = '';
  });

  window.addEventListener('beforeunload', e => {
    if (state.mode === 'drive' && ['saving', 'error', 'reconnect'].includes(state.status)) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  document.title = CFG.APP_NAME;
  render();
})();
