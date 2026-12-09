// Login and API

var firebaseConfig = {
  apiKey: 'AIzaSyDGjIzRauIc_yFS5bI5KT7dcKJmrNApW-o',
  authDomain: 'spendly-d801e.firebaseapp.com',
  projectId: 'spendly-d801e',
  appId: '1:580022931060:web:c445146821456f85e50b21'
};

var RUN_URL = 'https://spendly-580022931060.asia-northeast3.run.app';
var API = /\.run\.app$/.test(location.hostname) || location.port === '8080' ? '' : RUN_URL;

var Cloud = {
  ready: false,
  user: null,

  start: function (onUser) {
    if (typeof firebase === 'undefined') return false;
    firebase.initializeApp(firebaseConfig);
    this.auth = firebase.auth();
    this.ready = true;
    var self = this;
    this.auth.onAuthStateChanged(function (user) {
      self.user = user;
      onUser(user);
    });
    return true;
  },

  signUp: function (email, pw) { return this.auth.createUserWithEmailAndPassword(email, pw); },
  logIn: function (email, pw) { return this.auth.signInWithEmailAndPassword(email, pw); },
  logOut: function () { return this.ready ? this.auth.signOut() : Promise.resolve(); },

  call: function (method, path, payload, raw) {
    if (!this.user) return Promise.reject(new Error('Please log in.'));
    return this.user.getIdToken().then(function (token) {
      var opts = { method: method, headers: { Authorization: 'Bearer ' + token } };
      if (payload) {
        opts.headers['Content-Type'] = 'application/json';
        opts.body = JSON.stringify(payload);
      }
      return fetch(API + path, opts);
    }).then(function (res) {
      if (res.ok) return raw ? res.blob() : res.json();
      return res.json().catch(function () { return {}; }).then(function (j) {
        throw new Error(j.error || 'Server error (' + res.status + ').');
      });
    });
  },

  load: function () { return this.call('GET', '/api/data'); },
  save: function (data, since) { return this.call('PUT', '/api/data', { data: data, since: since || 0 }); },
  parse: function (text) { return this.call('POST', '/api/parse', { text: text }); },
  csv: function (month) { return this.call('GET', '/api/export?month=' + month, null, true); },

  removeAccount: function () {
    var user = this.user;
    return this.call('DELETE', '/api/data').then(function () { return user.delete(); });
  },

  shortcutUrl: function () { return (API || location.origin) + '/api/shortcut'; },

  errorText: function (err) {
    var code = (err && err.code) || '';
    if (code.indexOf('email-already-in-use') >= 0) return 'This email already has an account. Log in instead.';
    if (code.indexOf('invalid-email') >= 0) return 'Check the email address.';
    if (code.indexOf('weak-password') >= 0) return 'Use at least 8 characters.';
    if (code.indexOf('invalid-credential') >= 0 || code.indexOf('wrong-password') >= 0 || code.indexOf('user-not-found') >= 0) return 'Email or password is wrong.';
    if (code.indexOf('too-many-requests') >= 0) return 'Too many tries. Wait a minute and try again.';
    if (code.indexOf('network') >= 0) return 'No internet connection.';
    if (code.indexOf('operation-not-allowed') >= 0) return 'Email login is not turned on in Firebase yet.';
    return (err && err.message) || 'Something went wrong. Try again.';
  }
};

// Template renderer (no library)

(function () {
  var TEXT_INPUTS = { text: 1, email: 1, password: 1, search: 1, tel: 1, number: 1, date: 1, url: 1 };
  var SVG = 'http://www.w3.org/2000/svg';
  var PROPS = { value: 1, checked: 1, selected: 1, disabled: 1 };

  // Read {{name}} from data
  function lookup(scope, path) {
    var parts = path.trim().split('.');
    var v = scope;
    for (var i = 0; i < parts.length; i++) {
      if (v == null) return undefined;
      v = v[parts[i]];
    }
    return v;
  }

  function fill(str, scope) {
    var whole = str.match(/^\{\{([^}]+)\}\}$/);
    if (whole) {
      var key = whole[1].trim();
      if (key === 'true') return true;
      if (key === 'false') return false;
      return lookup(scope, key);
    }
    return str.replace(/\{\{([^}]+)\}\}/g, function (m, key) {
      var v = lookup(scope, key);
      return v == null ? '' : v;
    });
  }

  function child(scope, name, value) {
    var s = Object.create(scope);
    s[name] = value;
    return s;
  }

  function props(el, scope) {
    var out = {};
    var tag = el.tagName.toLowerCase();
    for (var i = 0; i < el.attributes.length; i++) {
      var name = el.attributes[i].name;
      var val = fill(el.attributes[i].value, scope);
      if (name === 'onchange' && (tag === 'textarea' || (tag === 'input' && TEXT_INPUTS[fill(el.getAttribute('type') || 'text', scope)]))) name = 'oninput';
      if (name.indexOf('on') === 0 && typeof val !== 'function') continue;
      if (PROPS[name] && typeof val === 'string' && name !== 'value') val = val === 'true';
      out[name] = val;
    }
    return out;
  }

  // Template → list of { tag, props, kids } or text
  function build(nodes, scope) {
    var out = [];
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n.nodeType === 3) {
        var t = n.nodeValue.indexOf('{{') >= 0 ? fill(n.nodeValue, scope) : n.nodeValue;
        out.push(t == null ? '' : String(t));
        continue;
      }
      if (n.nodeType !== 1) continue;
      var tag = n.tagName.toLowerCase();
      if (tag === 'sc-if') {
        if (fill(n.getAttribute('value'), scope)) out.push.apply(out, build(n.childNodes, scope));
        continue;
      }
      if (tag === 'sc-for') {
        var list = fill(n.getAttribute('list'), scope) || [];
        var as = n.getAttribute('as');
        for (var j = 0; j < list.length; j++) out.push.apply(out, build(n.childNodes, child(scope, as, list[j])));
        continue;
      }
      var p = props(n, scope);
      if (tag === 'select' && p.options) {
        var opts = p.options;
        delete p.options;
        out.push({ tag: 'select', props: p, kids: opts.map(function (o) { return { tag: 'option', props: { value: o.code, selected: !!o.on }, kids: [o.label] }; }) });
        continue;
      }
      out.push({ tag: tag, props: p, kids: build(n.childNodes, scope) });
    }
    return out;
  }

  // Events: one listener per type, handler swapped on update
  function listen(e) { var f = this._on[e.type]; if (f) f.call(this, e); }

  function setProp(el, name, val, old) {
    if (name.indexOf('on') === 0) {
      var type = name.slice(2);
      el._on = el._on || {};
      if (!el._on[type] && val) el.addEventListener(type, listen);
      el._on[type] = val;
    } else if (name === 'style') {
      if (el.style.cssText !== val) el.style.cssText = val || '';
    } else if (PROPS[name] && name in el) {
      var want = name === 'value' ? (val == null ? '' : String(val)) : !!val;
      if (el[name] !== want) el[name] = want;
    } else if (val == null || val === false) {
      el.removeAttribute(name);
    } else if (val !== old) {
      el.setAttribute(name, val === true ? '' : val);
    }
  }

  function create(v, svg) {
    if (typeof v === 'string') return document.createTextNode(v);
    svg = svg || v.tag === 'svg';
    var el = svg ? document.createElementNS(SVG, v.tag) : document.createElement(v.tag);
    for (var k in v.props) setProp(el, k, v.props[k]);
    v.kids.forEach(function (c) { el.appendChild(create(c, svg)); });
    el._v = v;
    return el;
  }

  function patch(parent, el, v, svg) {
    var isText = typeof v === 'string';
    if (!el) return parent.appendChild(create(v, svg));
    if (isText) {
      if (el.nodeType !== 3) return parent.replaceChild(create(v), el);
      if (el.nodeValue !== v) el.nodeValue = v;
      return el;
    }
    if (el.nodeType !== 1 || !el._v || el._v.tag !== v.tag) return parent.replaceChild(create(v, svg), el);
    svg = svg || v.tag === 'svg';
    var old = el._v.props;
    for (var k in old) if (!(k in v.props)) setProp(el, k, null, old[k]);
    for (k in v.props) setProp(el, k, v.props[k], old[k]);
    patchKids(el, v.kids, svg);
    el._v = v;
    return el;
  }

  function patchKids(el, kids, svg) {
    for (var i = 0; i < kids.length; i++) patch(el, el.childNodes[i], kids[i], svg);
    while (el.childNodes.length > kids.length) el.removeChild(el.lastChild);
  }

  // Base screen
  function Screen(props) {
    this.props = props || {};
    this.state = {};
  }

  Screen.prototype.setState = function (patch) {
    if (typeof patch === 'function') patch = patch(this.state);
    this.state = Object.assign({}, this.state, patch);
    if (this.onSave) this.onSave();
    var self = this;
    if (!this._queued) {
      this._queued = true;
      Promise.resolve().then(function () { self._queued = false; self.draw(); });
    }
  };

  Screen.prototype.draw = function () {
    if (!Screen.ui) Screen.ui = document.getElementById('ui').content.childNodes;
    patchKids(this.root, build(Screen.ui, this.renderVals()));
    if (this.mounted) { if (this.componentDidUpdate) this.componentDidUpdate(); }
    else { this.mounted = true; if (this.componentDidMount) this.componentDidMount(); }
  };

  Screen.mount = function (Cls, root) {
    var s = new Cls({});
    s.root = root;
    s.draw();
    return s;
  };

  window.Screen = Screen;
})();

// Local storage

var STORE_KEY = 'spendly-v1';
var SHORTCUT_LINK = 'https://www.icloud.com/shortcuts/f3bd1e789aa74ee0a8b2d5e833e209f4';
var SAVED_KEYS = ['expenses', 'budget', 'name', 'email', 'loggedIn', 'lang', 'cur', 'alerts', 'installed', 'scDone',
  'favs', 'recurring', 'limits', 'av', 'country', 'birth', 'gender', 'job', 'shortcutKey'];

function loadData() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY)); } catch (e) { return null; }
}

function readLink() {
  var q = new URLSearchParams(location.search);
  if (!q.has('add') && !q.has('text')) return null;
  var p = { amount: +String(q.get('add') || '').replace(/[^0-9.]/g, '') || 0, cat: q.get('cat') || '', note: (q.get('note') || '').slice(0, 40), text: q.get('text') || '' };
  history.replaceState(null, '', location.pathname);
  return p;
}

function saveData(data) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(data)); } catch (e) {}
}



// App
class Spendly extends Screen {
  constructor(props) {
    super(props);
    var start = (props && props.start) || 'home';
    var tab = { backtap: 'home', add2: 'home', add3: 'home', history: 'history', insights: 'insights', settings: 'settings', shortcut: 'settings' }[start] || 'home';
    var sheet = { add: 'add', add2: 'add', add3: 'add', backtap: 'add', paste: 'paste', shortcut: 'shortcut' }[start] || null;
    var pre = { add: 1, add2: 1, add3: 1 }[start];
    this.state = {
      tab: tab, sheet: sheet, scId: 'card', month: this.today().slice(0, 7), expenses: [], budget: 600000, name: '',
      lang: 'en', cur: 'KRW', alerts: true, installed: false, scDone: {},
      step: start === 'add2' ? 2 : start === 'add3' ? 3 : 1, via: start === 'backtap' ? 'Back Tap' : 'Added in Spendly',
      form: pre ? { amount: '12500', cat: 'food', date: this.today(), note: start === 'add3' ? 'Lunch with team' : '' } : { amount: '', cat: 'food', date: this.today(), note: '' },
      editingId: null, errors: {}, filter: 'all', src: 'all', search: '', searchOpen: false, calOpen: true, day: null, toast: null, lastAdded: null, lastDeleted: null,
      favs: [{ note: 'Lunch', amount: 7500, cat: 'food' }, { note: 'Bus', amount: 1550, cat: 'transport' }, { note: 'Coffee', amount: 4500, cat: 'food' }, { note: 'T-money', amount: 10000, cat: 'transport' }],
      recurring: [{ id: 1, name: 'Phone plan', amount: 33000, day: 1, cat: 'bills', on: true }, { id: 2, name: 'Gym membership', amount: 55000, day: 1, cat: 'health', on: true }, { id: 3, name: 'Electricity', amount: 28000, day: 15, cat: 'bills', on: true }],
      rForm: { name: '', amount: '', day: '' }, rErr: '', pasteText: '', parsed: null, pasteErr: '',
      quick: false, qAmt: '', dragIdx: null, press: null, closing: false, cu: 1, bump: 0, shake: 0, peek: null, pkPhase: null, pkFrom: 0, pulse: null, ob: /^onboard/.test(start), obStep: { onboard2: 2, onboard3: 3, onboard4: 4 }[start] || 1, obMode: 'signup', email: '', loggedIn: true,
      obName: '', obEmail: '', obPw: '', showPw: false, obErr: {}, pName: '', pEmail: '', pErr: {}, av: { k: 'c', c: 0 }, country: 'KR', birth: '', gender: '', job: 'none', pAv: null, pCountry: '', pBirth: '', pGender: '', pJob: '', flip: false,
      limits: { food: 250000, transport: 80000, shopping: 100000 }, qCat: 'food', qErr: '', qDone: null
    };

    // load saved data
    var saved = loadData();
    if (saved) Object.assign(this.state, saved);
    else Object.assign(this.state, { recurring: [], email: '', pw: '', loggedIn: false });
    this._pending = readLink();
    this.state.lang = 'en';
    if (!this.state.loggedIn) Object.assign(this.state, { ob: true, obStep: this.state.email ? 2 : 1, obMode: this.state.email ? 'login' : 'signup', obEmail: this.state.email });
  }
  onSave() {
    var st = this.state, keep = {};
    SAVED_KEYS.forEach(function (k) { keep[k] = st[k]; });
    clearTimeout(this._save);
    var self = this;
    this._save = setTimeout(function () {
      saveData(keep);
      if (!Cloud.user || !self._synced || !st.loggedIn) return;
      var cloudData = Object.assign({}, keep);
      delete cloudData.loggedIn;
      delete cloudData.shortcutKey;
      var json = JSON.stringify(cloudData);
      if (json === self._lastCloud) return;
      self._lastCloud = json;
      Cloud.save(cloudData, self._since).then(function (r) {
        self._since = r.syncedAt;
        if (r.data.expenses.length !== self.state.expenses.length) self.setState({ expenses: r.data.expenses });
      }, function (err) {
        self._lastCloud = null;
        self.showToast('Not saved: ' + Cloud.errorText(err));
      });
    }, 500);
  }
  // Sync
  syncNow() {
    var self = this;
    if (!Cloud.user) return;
    Cloud.load().then(function (r) { self.applyRemote(r.data, r.syncedAt); }, function (err) {
      self.showToast('Offline: ' + Cloud.errorText(err));
    });
  }
  copyText(text, msg) {
    if (!text) return this.showToast('Log in first');
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(null, function () {});
    this.showToast(msg);
  }
  // CSV export
  exportCsv() {
    var self = this, ym = this.state.month, name = 'spendly-report-' + ym + '.csv';
    if (Cloud.user) {
      Cloud.csv(ym).then(function (blob) { self.shareFile(blob, name); }, function (err) { self.showToast(Cloud.errorText(err)); });
      return;
    }
    var rows = this.state.expenses.filter(function (e) { return e.date.slice(0, 7) === ym; })
      .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var esc = function (v) { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var lines = ['Date,Category,Note,Amount (KRW),Source'].concat(rows.map(function (e) {
      var c = self.cats().filter(function (x) { return x.id === e.cat; })[0];
      return [e.date, c ? c.label : e.cat, e.note, e.amount, e.via || ''].map(esc).join(',');
    }));
    this.shareFile(new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv' }), name);
  }
  shareFile(blob, name) {
    var file = typeof File !== 'undefined' ? new File([blob], name, { type: 'text/csv' }) : null;
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: name }).catch(function () {});
    } else {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    }
    this.showToast(name + ' ✓');
  }
  applyRemote(data, syncedAt) {
    var st = this.state, before = st.expenses.length;
    this._synced = true;
    this._since = syncedAt || 0;
    if (!data || !data.expenses) {
      if (st.loggedIn) this.onSave();
      if (data && data.shortcutKey) this.setState({ shortcutKey: data.shortcutKey });
    } else {
      var patch = Object.assign({}, data);
      if (!(st.ob && st.obStep >= 3)) Object.assign(patch, { loggedIn: true, ob: false });
      var mine = Object.assign({}, data);
      delete mine.shortcutKey;
      this._lastCloud = JSON.stringify(mine);
      this.setState(patch);
      var added = data.expenses.length - before;
      if (before && added > 0) this.showToast(added === 1 ? '1 expense added from Shortcut' : added + ' expenses added from Shortcut');
    }
    this.runPending();
  }
  // Shortcut link
  runPending() {
    var p = this._pending;
    if (!p || !this.state.loggedIn || this.state.ob) return;
    this._pending = null;
    if (p.text) {
      var r = this.parseMessage(p.text);
      this.setState({ tab: 'home', sheet: 'paste', pasteText: p.text, parsed: r.error ? null : r, pasteErr: r.error || '' });
    } else if (p.amount > 0) {
      var want = String(p.cat || '').trim().toLowerCase();
      var cat = this.cats().filter(function (c) { return c.id === want || String(c.label).toLowerCase() === want; })[0] || this.cats()[0];
      this.addExpense({ amount: p.amount, cat: cat.id, date: this.today(), note: p.note || cat.label, src: 'manual', via: 'Added by Shortcut' }, (p.note || cat.label) + ' · ' + this.won(p.amount) + ' ✓');
    } else {
      this.setState({ tab: 'home', sheet: 'add', step: 1, via: 'Added by Shortcut', editingId: null, errors: {}, form: this.blankForm(p.cat || this.state.form.cat) });
    }
  }
  // Recurring bills
  runRecurring() {
    var self = this, today = this.today(), ym = today.slice(0, 7), list = this.state.expenses.slice(), id = this.nextId(), added = 0;
    this.state.recurring.forEach(function (r) {
      if (!r.on || r.day > +today.slice(8, 10)) return;
      var done = list.some(function (e) { return e.rec && e.note === r.name && e.date.slice(0, 7) === ym; });
      if (done) return;
      var day = Math.min(r.day, self.daysIn(ym));
      list.push({ id: id++, amount: r.amount, cat: r.cat, date: ym + '-' + String(day).padStart(2, '0'), note: r.name, rec: true, src: 'auto', via: 'Recurring · added automatically' });
      added++;
    });
    if (added) this.setState({ expenses: list });
  }
  iso(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  today() { return this.iso(new Date()); }
  yesterday() { var d = new Date(); d.setDate(d.getDate() - 1); return this.iso(d); }
  firstMonth() { return this.shift(this.today().slice(0, 7), -11); }
  dict() {
    return {
      en: { leftLbl: 'left', daysLbl: 'days left', home: 'Home', changeCat: 'Change category', memo: 'Memo', excludeTot: 'Exclude from total spending', includeTot: 'Include in total spending', excludedTag: 'Not counted', done: 'Done', langSub: 'Choose the language for Spendly.', curSub: 'Totals and charts are shown in this currency.', duplicate: 'Log again today', account: 'Account', createAccount: 'Create your account', createSub: 'Your expenses are saved to your account, so you won’t lose them.', emailLbl: 'Email', passwordLbl: 'Password', haveAccount: 'I already have an account', logIn: 'Log in', logInTitle: 'Welcome back', logInSub: 'Log in to see your expenses.', noAccount: 'New here? Create an account', editProfile: 'Edit', profile: 'Profile', save: 'Save', logOut: 'Log out', logOutQ: 'Log out of Spendly?', logOutSub: 'Your expenses stay saved in your account. Log in again anytime.', deleteAcc: 'Delete account', deleteQ: 'Delete your account?', deleteSub: 'This permanently deletes your account, expenses, budget and settings. This can’t be undone.', deleteYes: 'Delete permanently', errName: 'Enter your name.', errEmail: 'Enter a valid email address.', errPw: 'Use at least 8 characters.', createBtn: 'Create account', ob1Title: 'Know where your money goes', ob1Sub: 'Log spending in seconds and stay on budget every month.', f1: 'Log an expense in 3 taps', f2: 'Card texts are logged for you', f3: 'See if you’re on track, every day', getStarted: 'Get started', skip: 'Skip', ob2Title: 'Make it yours', nameLbl: 'Your name', ob3Title: 'Set a monthly budget', ob3Sub: 'You can change it anytime in Settings.', startUsing: 'Start using Spendly', perDayHint: 'About {x} a day', dailyAllow: 'Today’s allowance', todayOf: '{x} spent of {y} today', todayLeft: '{x} left today', todayOver: '{x} over today', limits: 'Category limits', limitsSub: 'Get a heads-up before a category runs out.', noLimit: 'No limit', ofLimit: 'of {x}', leftLim: '{x} left', overLim: '{x} over', welcomeAgain: 'Show welcome screens again', cont: 'Continue', onTrack: 'On track', runningHot: 'Running hot', overBudget: 'Over budget', ofB: 'of {x}', askAmount: 'How much did you spend?', askCategory: 'What was it for?', askDetails: 'Anything else?', next: 'Next', tapToContinue: 'Tap a category to continue', amountLbl: 'Amount', categoryLbl: 'Category', stepOf: 'Step {n} of 3', quickAdd: 'Quick add', backTapSub: 'Back Tap · logs for today', history: 'History', analysis: 'Analysis', settings: 'Settings', quickLog: 'Quick log', tapToday: 'Tap to add for today', whereWent: 'Where it went', recent: 'Recent', seeAll: 'See all',
        spending: 'Spending', budget: 'Budget', spendingInsights: 'Spending insights', estLeft: 'Estimated money left this month', last6: 'Last 6 months', recurring: 'Recurring', favorites: 'Quick log favorites',
        monthlyBudget: 'Monthly budget', budgetAlerts: 'Budget alerts', del: 'Delete', pasteInstead: 'Paste a card message instead', nothing: 'Nothing here. Try another day or tab.',
        notePh: 'Note (optional)', undo: 'Undo', a2hs: 'Add to Home Screen', a2hsSub: 'Opens full-screen like an app', searchPh: 'Search shops and notes', general: 'General', languageLbl: 'Language', currencyLbl: 'Currency',
        all: 'All', card: 'Card', manual: 'Manual', today: 'Today', yesterday: 'Yesterday', cancel: 'Cancel', close: 'Close', add: 'Add', addExpense: 'Add expense', editExpense: 'Edit expense', saveChanges: 'Save changes',
        moreLead: 'You’re spending', moreTail: 'more than last month', lessTail: 'less than last month', sameTail: 'the same as last month',
        plusBudget: 'Monthly budget', minusSpent: 'Spent so far', minusUpcoming: 'Upcoming recurring bills', dash: 'Dashed line is your {b} budget.', rate: 'Amounts are saved in won. Other currencies use fixed rates.', days: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], mon: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] },
    };
  }
  T() { return this.dict().en; }
  fill(tpl, o) { return tpl.replace(/\{(\w)\}/g, function (_, k) { return o[k] != null ? o[k] : ''; }); }
  fx() {
    return {
      KRW: { pre: '₩', r: 1, d: 0, loc: 'en-US', name: 'Korean won' },
      IDR: { pre: 'Rp ', r: 11.5, d: 0, loc: 'id-ID', name: 'Indonesian rupiah' },
      CNY: { pre: '¥', r: 0.005, d: 2, loc: 'en-US', name: 'Chinese yuan' },
      USD: { pre: '$', r: 0.0007, d: 2, loc: 'en-US', name: 'US dollar' }
    };
  }
  plain(n, code) { var c = this.fx()[code || this.state.cur], v = n * c.r; return v.toLocaleString(c.loc, { minimumFractionDigits: c.d, maximumFractionDigits: c.d }); }
  won(n, code) { var c = this.fx()[code || this.state.cur]; return c.pre + this.plain(n, code); }
  wonK(n) {
    var c = this.fx()[this.state.cur], v = n * c.r;
    if (v >= 1000000) return c.pre + (v / 1000000).toFixed(1) + 'M';
    if (v >= 1000) return c.pre + Math.round(v / 1000) + 'k';
    return c.pre + v.toFixed(c.d ? 1 : 0);
  }
  calAmt(n) {
    var c = this.fx()[this.state.cur], v = n * c.r;
    if (this.state.cur === 'KRW') return n.toLocaleString('en-US');
    if (v >= 1000000) return (v / 1000000).toFixed(1) + 'M';
    if (v >= 10000) return Math.round(v / 1000) + 'k';
    return v.toLocaleString(c.loc, { maximumFractionDigits: c.d });
  }
  cats() {
    return [
      { id: 'food', n: ['Food', '식비', 'Makanan', '餐饮'], color: '#ff8a4c', soft: '#33200f', i1: 'M3.5 11h17a8.5 8.5 0 0 1-17 0Z', i2: 'M8 4.5c-.8 1 .8 2-.2 3.2M12 4c-.8 1 .8 2-.2 3.2M16 4.5c-.8 1 .8 2-.2 3.2', i2c: '#ffd6bf' },
      { id: 'transport', n: ['Transport', '교통', 'Transportasi', '交通'], color: '#4D9BFF', soft: '#162447', i1: 'M6.5 3.5h11A2.5 2.5 0 0 1 20 6v10a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16V6a2.5 2.5 0 0 1 2.5-2.5Z', i2: 'M4.5 11h15M8 21v-2.5M16 21v-2.5M7.8 15h.4M15.8 15h.4', i2c: '#FFFFFF' },
      { id: 'shopping', n: ['Shopping', '쇼핑', 'Belanja', '购物'], color: '#a78bfa', soft: '#231a3d', i1: 'M5 8.5h14l-1.1 11a1.5 1.5 0 0 1-1.5 1.4H7.6a1.5 1.5 0 0 1-1.5-1.4Z', i2: 'M9 9V6.5a3 3 0 0 1 6 0V9', i2c: '#e9ddff' },
      { id: 'bills', n: ['Bills', '주거·통신', 'Tagihan', '账单'], color: '#3cc9b9', soft: '#0f2b28', i1: 'M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1Z', i2: 'M10 21v-5.5h4V21', i2c: '#0f2b28' },
      { id: 'fun', n: ['Fun', '취미·여가', 'Hiburan', '娱乐'], color: '#f472b6', soft: '#2e1626', i1: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9Z', i2: 'M12 9v0', i2c: '#FFFFFF' },
      { id: 'health', n: ['Health', '건강', 'Kesehatan', '健康'], color: '#3dbe8b', soft: '#12291f', i1: 'M12 20.5s-7.5-4.6-7.5-10.4A4.3 4.3 0 0 1 12 7.4a4.3 4.3 0 0 1 7.5 2.7c0 5.8-7.5 10.4-7.5 10.4Z', i2: 'M9 12.5h6M12 9.5v6', i2c: '#FFFFFF' },
      { id: 'other', n: ['Other', '기타', 'Lainnya', '其他'], color: '#8e8e96', soft: '#20262e', i1: 'M4 7.5 12 3.5l8 4v9l-8 4-8-4Z', i2: 'M4.5 8 12 12l7.5-4M12 12v8.5', i2c: '#2c2c35' }
    ];
  }
  logo(note, cat) {
    var rules = [
      [/GS25/i, '#2f6fd8', '#FFFFFF', 'GS25', 11], [/^CU|CU /, '#6b3fb8', '#c9f25a', 'CU', 15], [/coffee|스타벅스|starbucks|이디야|메가커피/i, '#1e5a45', '#FFFFFF', 'CAFE', 10],
      [/kakao ?t|카카오T|taxi/i, '#f7c948', '#11161c', 'T', 18], [/t-?money|bus|subway|티머니/i, '#2f80c4', '#FFFFFF', 'BUS', 11], [/daiso|다이소/i, '#d6332f', '#FFFFFF', 'DS', 14],
      [/coupang|쿠팡/i, '#FFFFFF', '#c4302b', 'cp', 15], [/cgv|movie|영화/i, '#c4302b', '#FFFFFF', 'CGV', 11], [/phone plan|통신|SKT|LG/i, '#3cc9b9', '#11161c', 'SIM', 11],
      [/gym|헬스/i, '#3dbe8b', '#11161c', 'GYM', 11], [/electric|전기|한전/i, '#f7c948', '#11161c', 'kWh', 11], [/pharmacy|약국/i, '#3dbe8b', '#11161c', 'Rx', 14],
      [/karaoke|노래/i, '#f472b6', '#11161c', '♪', 18], [/pc ?bang|pc방/i, '#4D9BFF', '#11161c', 'PC', 14], [/laundry|세탁/i, '#8e8e96', '#11161c', 'LD', 14]
    ];
    for (var i = 0; i < rules.length; i++) if (rules[i][0].test(note)) return { lbg: rules[i][1], lfg: rules[i][2], lt: rules[i][3], lfs: rules[i][4] - 1, icon: false };
    var c = this.cats().filter(function (x) { return x.id === cat; })[0];
    return { lbg: c.color, lfg: '#FFFFFF', lt: '', lfs: 14, icon: true, i1: c.i1, i2: c.i2 };
  }
  shortcutDefs() {
    var post = '“Get Contents of URL”: paste the Shortcut URL from Settings, Method POST, Request Body JSON';
    return [
      { id: 'card', icon: '✉', color: '#4D9BFF', title: 'Auto-log card messages', short: 'Logs every card approval text', what: 'When your card company texts you a payment, Spendly reads the message and logs it. Nothing opens.', trigger: 'Automation · Message', endpoint: 'POST /api/shortcut',
        steps: ['Shortcuts → Automation → New Automation → Message.', 'Message contains “승인”, Sender: your card company. Choose Run Immediately.', 'Add ' + post + ' with key = your Shortcut key, text = Shortcut Input.', 'Add “Show Notification” with Contents of URL → message.'], note: '' },
      { id: 'backtap', icon: '⟲', color: '#3cc9b9', title: 'Back Tap quick add', short: 'Double-tap the back of your iPhone', what: 'Double-tap the back of the phone, type the amount, pick a category. Saved without opening anything.', trigger: 'Back Tap / Action Button', endpoint: 'POST /api/shortcut',
        steps: ['In Spendly → Settings, tap “Get iPhone Shortcut”. Your key is copied.', 'Tap “Add Shortcut” and paste the key when asked.', 'iPhone Settings → Accessibility → Touch → Back Tap → Double Tap → Spendly.'], note: '' },
      { id: 'wallet', icon: '◈', color: '#a78bfa', title: 'Apple Pay payments', short: 'Logs taps from Apple Wallet', soon: true },
      { id: 'siri', icon: '◉', color: '#4D9BFF', title: '“Hey Siri, Spendly”', short: 'Say the amount, it’s logged', soon: true },
      { id: 'receipt', icon: '▤', color: '#f7c948', title: 'Receipt photo', short: 'Share a receipt photo to log it', soon: true },
      { id: 'reminder', icon: '☾', color: '#3dbe8b', title: '9 pm check-in', short: 'Reminds you if nothing was logged', soon: true }
    ];
  }
  shift(ym, k) {
    var y = +ym.slice(0, 4), m = +ym.slice(5, 7) - 1 + k;
    y += Math.floor(m / 12); m = ((m % 12) + 12) % 12;
    return y + '-' + (m + 1 < 10 ? '0' : '') + (m + 1);
  }
  mAbbr(ym) { return this.T().mon[+ym.slice(5, 7) - 1]; }
  mFull(ym) { var L = this.state.lang, a = this.mAbbr(ym), y = ym.slice(0, 4); return L === 'ko' ? y + '년 ' + a : L === 'zh' ? y + '年' + a : a + ' ' + y; }
  daysIn(ym) { return new Date(+ym.slice(0, 4), +ym.slice(5, 7), 0).getDate(); }
  wd(iso) { return new Date(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)).getDay(); }
  dayLabel(iso) {
    var L = this.state.lang, dn = this.T().days[this.wd(iso)], d = +iso.slice(8, 10);
    return L === 'ko' ? d + '일 ' + dn : L === 'zh' ? d + '日 ' + dn : dn + ' ' + d;
  }
  dayShort(iso) {
    var L = this.state.lang, d = +iso.slice(8, 10), m = this.mAbbr(iso.slice(0, 7));
    return L === 'ko' || L === 'zh' ? m + ' ' + d + (L === 'ko' ? '일' : '日') : d + ' ' + m;
  }
  sum(list) { return list.reduce(function (a, e) { return a + (e.excluded ? 0 : e.amount); }, 0); }
  inMonth(ym) { return this.state.expenses.filter(function (e) { return e.date.slice(0, 7) === ym; }); }
  nextId() { return this.state.expenses.reduce(function (a, x) { return Math.max(a, x.id); }, 0) + 1; }
  blankForm(cat) { return { amount: '', cat: cat || 'food', date: this.today(), note: '' }; }
  showToast(msg, undo) {
    var self = this;
    clearTimeout(this._t);
    this.setState({ toast: { msg: msg, undo: !!undo, k: Date.now() } });
    this._t = setTimeout(function () { if (!self._tg) self.setState({ toast: null }); }, 4500);
  }
  countUp() {
    var self = this, t0 = null;
    cancelAnimationFrame(this._cu);
    var step = function (ts) {
      if (t0 === null) t0 = ts;
      var p = Math.min(1, (ts - t0) / 750), e = 1 - Math.pow(1 - p, 3);
      self.setState({ cu: e });
      if (p < 1) self._cu = requestAnimationFrame(step);
    };
    this.setState({ cu: 0 });
    this._cu = requestAnimationFrame(step);
  }
  slSet(x) {
    var d = this._slr;
    var f = Math.max(0, Math.min(1, (x - d.left) / d.w));
    var v = Math.round((100000 + f * 1900000) / 10000) * 10000;
    var p = (v - 100000) / 1900000;
    var fill = d.el.querySelector('.slFill'), th = d.el.querySelector('.slTh');
    if (fill) fill.style.transform = 'scaleX(' + p.toFixed(4) + ')';
    if (th) th.style.transform = 'translateX(' + (p * 100).toFixed(3) + '%)';
    if (v !== d.v) {
      d.v = v;
      var lbls = document.querySelectorAll('[data-bfmt]');
      for (var i = 0; i < lbls.length; i++) if (lbls[i].firstChild) lbls[i].firstChild.nodeValue = this.won(v);
    }
  }
  animClose(extra) {
    var self = this;
    if (this.state.closing) return;
    this.setState({ closing: true });
    clearTimeout(this._cl);
    var quick = this.state.sheet === 'lang' || this.state.sheet === 'cur';
    this._cl = setTimeout(function () { self.setState(Object.assign({ sheet: null, closing: false }, extra || {})); }, quick ? 150 : 270);
  }
  componentDidUpdate() {
    if (this._tab !== this.state.tab) {
      var page = document.querySelector('.vs');
      if (page && this._tab) page.scrollTop = 0;
      this._tab = this.state.tab;
    }
  }
  componentDidMount() {
    var self = this;
    if (this.state.loggedIn) this.runRecurring();
    var cloudOn = Cloud.start(function (user) {
      if (user) {
        self.syncNow();
      } else {
        self._synced = false;
        if (self.state.loggedIn) self.setState({ loggedIn: false, ob: true, obStep: 2, obMode: 'login', obEmail: self.state.email });
      }
    });
    if (!cloudOn) this.runPending();
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible') self.syncNow();
    });
    if (this.state.tab === 'home' && !this.state.ob) this.countUp();
  }
  componentWillUnmount() { clearTimeout(this._sl); cancelAnimationFrame(this._cu); clearTimeout(this._lp); clearTimeout(this._t); clearTimeout(this._q); if (this._nav) cancelAnimationFrame(this._nav.raf); }
  addExpense(rec, msg) {
    var e = Object.assign({ id: this.nextId(), src: 'manual', via: 'Added in Spendly' }, rec);
    this.setState({ expenses: this.state.expenses.concat([e]), lastAdded: e, lastDeleted: null, month: rec.date.slice(0, 7) });
    this.showToast(msg, true);
  }
  finishAdd(rec) {
    var self = this, via = this.state.via, c = this.cats().filter(function (x) { return x.id === rec.cat; })[0];
    this.animClose({ step: 1, errors: {}, form: this.blankForm(rec.cat) });
    if (via === 'Back Tap') {
      var e = Object.assign({ id: this.nextId(), src: 'manual', via: 'Back Tap' }, rec);
      clearTimeout(this._q);
      this.setState({ expenses: this.state.expenses.concat([e]), lastAdded: e, lastDeleted: null, month: rec.date.slice(0, 7), qDone: this.won(rec.amount) + ' · ' + c.n[{ en: 0, ko: 1, id: 2, zh: 3 }[this.state.lang] || 0] });
      this._q = setTimeout(function () { self.setState({ qDone: null }); }, 2600);
    } else this.addExpense(Object.assign({ src: 'manual', via: via }, rec), rec.note + ' · ' + this.won(rec.amount) + ' ✓');
  }
  validate(f) {
    var e = {}, raw = String(f.amount);
    if (raw === '' || +raw === 0) e.amount = 'Enter an amount above ₩0.';
    else if (!/^\d+$/.test(raw)) e.amount = 'Whole won only.';
    else if (+raw > 10000000) e.amount = 'Over ₩10,000,000 — check the amount.';
    if (!f.date) e.date = 'Pick a date.';
    else if (f.date > this.today()) e.date = 'The date can’t be in the future.';
    else if (f.date < '2020-01-01') e.date = 'Dates before 2020 aren’t supported.';
    if (f.note.length > 60) e.note = 'Keep the note to 60 characters or fewer.';
    return e;
  }
  guessCat(text) {
    var rules = [
      [/GS25|CU|세븐일레븐|이마트24|편의점|스타벅스|STARBUCKS|이디야|메가커피|투썸|커피|배달의민족|배민|쿠팡이츠|요기요|맥도날드|버거킹|식당|김밥|치킨|lunch|dinner|coffee|점심|저녁/i, 'food'],
      [/카카오T|티머니|T-?MONEY|코레일|KTX|SRT|택시|버스|지하철|bus|taxi/i, 'transport'],
      [/쿠팡|COUPANG|다이소|DAISO|무신사|올리브영|11번가|G마켓/i, 'shopping'],
      [/CGV|롯데시네마|메가박스|노래|PC방|넷플릭스|movie/i, 'fun'],
      [/약국|병원|의원|치과|pharmacy/i, 'health'],
      [/SKT|LG ?U\+|유플러스|한국전력|도시가스|관리비|통신/i, 'bills']
    ];
    for (var i = 0; i < rules.length; i++) if (rules[i][0].test(text)) return rules[i][1];
    return 'other';
  }
  parseMessage(text) {
    var t = String(text || '').trim();
    if (!t) return { error: 'The box is empty — paste a card message first.' };
    if (/취소/.test(t)) return { error: 'This looks like a cancelled payment (취소), so nothing was added.' };
    var lines = t.split(/\n+/).map(function (l) { return l.trim(); }).filter(Boolean), amount = null, m;
    for (var i = 0; i < lines.length && amount === null; i++) {
      if (/누적|잔액|한도/.test(lines[i])) continue;
      m = lines[i].match(/([\d,]+)\s*원/) || lines[i].match(/KRW\s*([\d,]+)/i) || lines[i].match(/₩\s*([\d,]+)/);
      if (m) amount = +m[1].replace(/,/g, '');
    }
    if (!amount) return { error: 'No amount found. The message should contain something like “12,500원”.' };
    var date = this.today(), dm = t.match(/(\d{1,2})\/(\d{1,2})/), tm = t.match(/(\d{1,2}):(\d{2})/);
    if (dm) {
      var mm = ('0' + dm[1]).slice(-2), dd = ('0' + dm[2]).slice(-2), y = this.today().slice(0, 4);
      date = y + '-' + mm + '-' + dd;
      if (date > this.today()) date = (+y - 1) + '-' + mm + '-' + dd;
    }
    var merchant = '', tl = -1;
    for (var j = 0; j < lines.length; j++) if (/\d{1,2}\/\d{1,2}|\d{1,2}:\d{2}/.test(lines[j])) tl = j;
    if (tl >= 0 && lines[tl + 1] && !/누적|잔액/.test(lines[tl + 1])) merchant = lines[tl + 1];
    var known = t.match(/GS25|CU|세븐일레븐|이마트24|스타벅스|이디야|메가커피|투썸플레이스|배달의민족|쿠팡이츠|카카오T|티머니|코레일|쿠팡|다이소|무신사|올리브영|CGV|롯데시네마|메가박스|맥도날드|버거킹/i);
    if (!merchant && known) merchant = known[0];
    merchant = (merchant || 'Card payment').replace(/\s+/g, ' ').slice(0, 40);
    var card = (t.match(/([가-힣A-Z]+카드)/) || [])[1];
    return { amount: amount, date: date, time: tm ? tm[1] + ':' + tm[2] : '', merchant: merchant, cat: this.guessCat(t), card: card || 'Card' };
  }
  renderVals() {
    var self = this, st = this.state, T = this.T(), L = st.lang, li = { en: 0, ko: 1, id: 2, zh: 3 }[L] || 0;
    // Profile options
    var AV_COL = ['linear-gradient(155deg, #1a47a8, #0e7d7a)', 'linear-gradient(155deg, #3182F6, #6a5cff)', 'linear-gradient(155deg, #f2675c, #f5a524)', 'linear-gradient(155deg, #2fb67c, #0e7d7a)', 'linear-gradient(155deg, #8e5cf6, #d454a8)'];
    var AV_EMO = ['😀', '😎', '🐱', '🦊', '🐼'];
    var avLook = function (a, nm) { a = a || { k: 'c', c: 0 }; return { bg: a.k === 'c' ? AV_COL[a.c] : a.k === 'e' ? '#2c2c34' : '#18181b', txt: a.k === 'e' ? a.e : a.k === 'p' ? '' : ((nm || '?').trim().charAt(0).toUpperCase() || '?') }; };
    var COUNTRIES = [
      ['KR', '🇰🇷', 'South Korea', '대한민국', 'Korea Selatan', '韩国'], ['ID', '🇮🇩', 'Indonesia', '인도네시아', 'Indonesia', '印度尼西亚'],
      ['CN', '🇨🇳', 'China', '중국', 'Tiongkok', '中国'], ['JP', '🇯🇵', 'Japan', '일본', 'Jepang', '日本'],
      ['US', '🇺🇸', 'United States', '미국', 'Amerika Serikat', '美国'], ['SG', '🇸🇬', 'Singapore', '싱가포르', 'Singapura', '新加坡'],
      ['MY', '🇲🇾', 'Malaysia', '말레이시아', 'Malaysia', '马来西亚'], ['VN', '🇻🇳', 'Vietnam', '베트남', 'Vietnam', '越南'],
      ['TH', '🇹🇭', 'Thailand', '태국', 'Thailand', '泰国'], ['PH', '🇵🇭', 'Philippines', '필리핀', 'Filipina', '菲律宾'],
      ['AU', '🇦🇺', 'Australia', '호주', 'Australia', '澳大利亚'], ['GB', '🇬🇧', 'United Kingdom', '영국', 'Inggris', '英国'],
      ['DE', '🇩🇪', 'Germany', '독일', 'Jerman', '德国'], ['XX', '🌐', 'Other', '기타', 'Lainnya', '其他']];
    var GENDERS = [['m', 'Male', '남성', 'Laki-laki', '男'], ['f', 'Female', '여성', 'Perempuan', '女'], ['o', 'Other', '기타', 'Lainnya', '其他'], ['n', 'Prefer not to say', '밝히지 않음', 'Tidak ingin menyebutkan', '不愿透露']];
    var JOBS = [['student', 'Student', '학생', 'Pelajar / Mahasiswa', '学生'], ['employee', 'Employee', '직장인', 'Karyawan', '上班族'], ['freelance', 'Freelancer', '프리랜서', 'Pekerja lepas', '自由职业'],
      ['owner', 'Business owner', '자영업자', 'Pemilik usaha', '个体经营'], ['dev', 'Developer', '개발자', 'Developer', '开发者'], ['public', 'Public servant', '공무원', 'PNS', '公务员'], ['other', 'Other', '기타', 'Lainnya', '其他'], ['none', 'Prefer not to say', '밝히지 않음', 'Tidak ingin menyebutkan', '不愿透露']];
    var PL = [
      { photo: 'Change photo', avatar: 'Avatar', birth: 'Birth date', country: 'Country', gender: 'Gender', job: 'Profession', age: '# y/o', birthPh: 'Select your birth date' },
      { photo: '사진 변경', avatar: '아바타', birth: '생년월일', country: '국가', gender: '성별', job: '직업', age: '만 #세', birthPh: '생년월일을 선택하세요' },
      { photo: 'Ganti foto', avatar: 'Avatar', birth: 'Tanggal lahir', country: 'Negara', gender: 'Jenis kelamin', job: 'Pekerjaan', age: '# th', birthPh: 'Pilih tanggal lahir' },
      { photo: '更换照片', avatar: '头像', birth: '出生日期', country: '国家', gender: '性别', job: '职业', age: '# 岁', birthPh: '选择出生日期' }][li];
    var cats = this.cats().map(function (c) { return Object.assign({}, c, { label: c.n[li], sub: li === 1 ? c.n[0] : c.n[1] }); }), cmap = {};
    cats.forEach(function (c) { cmap[c.id] = c; });
    var ini = function (c) { return c.n[0].charAt(0); };
    var ym = st.month, today = this.today();
    var list = this.inMonth(ym).slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id; });
    var total = this.sum(list), isCurrent = ym === today.slice(0, 7);
    var dim = this.daysIn(ym), elapsed = isCurrent ? +today.slice(8, 10) : dim;
    var prevYm = this.shift(ym, -1), prevList = this.inMonth(prevYm);
    var prevSame = this.sum(isCurrent ? prevList.filter(function (e) { return +e.date.slice(8, 10) <= elapsed; }) : prevList);
    var diff = total - prevSame;
    var budget = st.budget, over = total > budget, left = budget - total, daysLeft = dim - elapsed, used = budget ? total / budget : 0;
    var expected = budget * elapsed / dim, paceDiff = total - expected;
    var status = over ? 'over' : (isCurrent && paceDiff > 0 ? 'hot' : 'ok');
    var sCol = { over: '#f2675c', hot: '#f5b544', ok: '#3dbe8b' }[status];
    var byCatMap = {};
    list.forEach(function (e) { (byCatMap[e.cat] = byCatMap[e.cat] || { t: 0, n: 0 }); byCatMap[e.cat].t += e.amount; byCatMap[e.cat].n++; });
    var openCat = function (k) { return function () { self.setState({ tab: 'history', filter: k, src: 'all', day: null }); }; };
    var byCat = Object.keys(byCatMap).map(function (k) {
      var c = cmap[k];
      return { id: k, label: c.label, ko: c.sub, ini: ini(c), i1: c.i1, i2: c.i2, i2c: c.i2c, color: c.color, soft: c.soft, amountFmt: self.won(byCatMap[k].t), n: byCatMap[k].n, t: byCatMap[k].t, pct: total ? Math.round(byCatMap[k].t / total * 100) : 0, open: openCat(k) };
    }).sort(function (a, b) { return b.t - a.t; });
    var segs = byCat.slice(0, 3).map(function (c) { return { flex: Math.max(1, c.t), color: c.color, ko: c.label }; });
    var rest = byCat.slice(3).reduce(function (a, c) { return a + c.t; }, 0);
    if (rest) segs.push({ flex: rest, color: '#3c3c44', ko: { en: 'Others', ko: '기타', id: 'Lainnya', zh: '其他' }[L] });
    var catRows = byCat.map(function (c, i) {
      var lim = st.limits[c.id] || 0, r = lim ? c.t / lim : 0;
      var lc = r > 1 ? '#f2675c' : r > 0.8 ? '#f5b544' : '#3dbe8b';
      return { ko: c.label, label: c.ko, amountFmt: c.amountFmt, dot: i < 3 ? c.color : '#3c3c44', open: c.open, hasLim: !!lim, limPct: Math.min(100, Math.round(r * 100)), limColor: lc,
        limText: lim ? (r > 1 ? self.fill(T.overLim, { x: self.won(c.t - lim) }) : self.fill(T.leftLim, { x: self.won(lim - c.t) })) + ' · ' + self.fill(T.ofLimit, { x: self.won(lim) }) : '' };
    });

    var srcOk = function (e) { return st.src === 'all' || (e.src || 'manual') === st.src; };
    var q = st.search.trim().toLowerCase();
    var srcList = list.filter(srcOk);
    var filtered = srcList.filter(function (e) { return (st.filter === 'all' || e.cat === st.filter) && (!st.day || e.date === st.day) && (!q || e.note.toLowerCase().indexOf(q) >= 0); });
    var mk = function (e) {
      var c = cmap[e.cat], lg = self.logo(e.note, e.cat);
      return { note: e.note, catLabel: c.label, ini: ini(c), i1: c.i1, i2: c.i2, i2c: c.i2c, color: c.color, amountFmt: self.won(e.amount), amountPlain: self.won(e.amount), dateFmt: self.dayShort(e.date), via: e.via || c.label,
        hl: 'transparent', lpCls: st.peek === e.id && st.pkPhase !== 'out' ? 'lpOpen' : (st.press === e.id ? 'lpHold' : ''), lbg: lg.lbg, lfg: lg.lfg, lt: lg.lt, lfs: lg.lfs, isText: !lg.icon, isIcon: !!lg.icon, i1: lg.i1 || '', i2: lg.i2 || '', sub: (e.excluded ? T.excludedTag + ' · ' : '') + (st.tab === 'home' ? self.dayShort(e.date) + ' · ' + (e.via || c.label) : (e.via || c.label)),
        lpDown: function (ev) {
          clearTimeout(self._lp); self._lpFired = false;
          self._lpX = ev.clientX; self._lpY = ev.clientY;
          clearTimeout(self._lpH); self._lpH = setTimeout(function () { self.setState({ press: e.id }); }, 110);
          var row = ev.currentTarget, root = row.closest('[data-phone]');
          self._lp = setTimeout(function () {
            self._lpFired = true;
            var y = 190;
            if (root) { var rr = root.getBoundingClientRect(), k = rr.height / 844, br = row.getBoundingClientRect(); y = (br.top - rr.top) / k - 14; }
            self.setState({ peek: e.id, pkPhase: 'in', press: null });
          }, 450);
        },
        lpEnd: function () { clearTimeout(self._lp); clearTimeout(self._lpH); if (self.state.press != null) self.setState({ press: null }); },
        edit: function () { if (self._lpFired) { self._lpFired = false; return; } self.setState({ sheet: 'add', step: 3, via: e.via || 'Added in Spendly', editingId: e.id, errors: {}, form: { amount: String(e.amount), cat: e.cat, date: e.date, note: e.note } }); } };
    };
    var groups = [], gi = {};
    filtered.forEach(function (e) {
      if (!gi[e.date]) { gi[e.date] = { label: self.dayLabel(e.date), t: 0, items: [] }; groups.push(gi[e.date]); }
      gi[e.date].t += e.amount; gi[e.date].items.push(mk(e));
    });
    groups.forEach(function (g) { g.totalFmt = '−' + self.won(g.t); });
    var srcTabs = [['all', T.all], ['card', T.card], ['manual', T.manual], ['auto', T.recurring]].map(function (x) {
      var on = st.src === x[0];
      return { label: x[1], pressed: on ? 'true' : 'false', line: on ? '#ececef' : 'transparent', fg: on ? '#ececef' : '#6e6e76', fw: on ? 700 : 500, go: function () { self.setState({ src: x[0], day: null }); } };
    });

    var dayTotals = {};
    st.expenses.forEach(function (e) { if (srcOk(e)) dayTotals[e.date] = (dayTotals[e.date] || 0) + e.amount; });
    var isoOf = function (dt) { return dt.getFullYear() + '-' + ('0' + (dt.getMonth() + 1)).slice(-2) + '-' + ('0' + dt.getDate()).slice(-2); };
    var first = new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1, 1), lastD = new Date(+ym.slice(0, 4), +ym.slice(5, 7), 0);
    var startD = new Date(first.getFullYear(), first.getMonth(), 1 - first.getDay()), endD = new Date(lastD.getFullYear(), lastD.getMonth(), lastD.getDate() + 6 - lastD.getDay());
    var focus = st.day || (isCurrent ? today : ym + '-01');
    var cell = function (s) {
      var inM = s.slice(0, 7) === ym, fut = s > today, v = dayTotals[s] || 0, sel = st.day === s, isT = s === today;
      return { iso: s, day: String(+s.slice(8, 10)), amt: !fut && v ? '−' + self.calAmt(v) : '', off: fut,
        numColor: sel ? '#FFFFFF' : fut ? '#3f4852' : (inM ? '#ececef' : '#6e6e76'), sc: sel ? 1.06 : 1, amtColor: v >= 100000 ? '#ff8a4c' : '#8e8e96', fw: inM && !fut ? 500 : 400,
        bg: sel ? '#4a4a54' : isT ? '#2c2c34' : 'transparent', ring: 'transparent', pressed: sel ? 'true' : 'false',
        aria: self.dayLabel(s) + (v ? ', ' + self.won(v) : ''),
        pick: function () { self.setState({ month: s.slice(0, 7), day: self.state.day === s ? null : s }); } };
    };
    var weeks = [], wk = [];
    for (var dt = new Date(startD); dt <= endD; dt = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + 1)) {
      wk.push(cell(isoOf(dt)));
      if (wk.length === 7) { weeks.push({ cells: wk, has: wk.some(function (c) { return c.iso === focus; }) }); wk = []; }
    }
    if (!st.calOpen) weeks = weeks.filter(function (w) { return w.has; });

    var cum = function (lst, upto) { var per = {}, acc = 0, arr = []; lst.forEach(function (e) { var d = +e.date.slice(8, 10); per[d] = (per[d] || 0) + e.amount; }); for (var d = 1; d <= upto; d++) { acc += per[d] || 0; arr.push(acc); } return arr; };
    var prevDim = this.daysIn(prevYm), prevCum = cum(prevList, prevDim), curCum = cum(list, elapsed);
    var span = Math.max(dim, prevDim) - 1, cMax = Math.max(prevCum[prevCum.length - 1] || 1, curCum[curCum.length - 1] || 1) * 1.05;
    var px = function (i) { return Math.round(i / span * 300); }, py = function (v) { return Math.round(115 - v / cMax * 110); };
    var prevPts = prevCum.map(function (v, i) { return px(i) + ',' + py(v); }).join(' ');
    var curPts = curCum.map(function (v, i) { return px(i) + ',' + py(v); }).join(' ');
    var lastIdx = Math.max(0, curCum.length - 1);

    var upcoming = isCurrent ? st.recurring.filter(function (r) { return r.on && r.day > elapsed; }).reduce(function (a, r) { return a + r.amount; }, 0) : 0;
    var est = budget - total - upcoming;

    var trendMonths = [];
    for (var i = 5; i >= 0; i--) trendMonths.push(this.shift(ym, -i));
    var totals = trendMonths.map(function (m) { return self.sum(self.inMonth(m)); });
    var tMax = Math.max.apply(null, totals.concat([budget, 1])) * 1.1;
    var trendS = trendMonths.map(function (m, idx) {
      var t = totals[idx], cur = m === ym;
      return { label: self.mAbbr(m), short: t ? self.wonK(t) : '—', h: Math.max(2, Math.round(t / tMax * 100)), color: t > budget ? '#ff8a4c' : '#4D9BFF', op: cur ? 1 : 0.5, fw: cur ? 600 : 400, lc: cur ? '#ececef' : '#8e8e96' };
    });

    var dragIdx = st.dragIdx != null ? st.dragIdx : null;
    var tabDef = function (id, label, dpath, fillable) {
      var on = dragIdx != null ? ['home', 'history', 'insights', 'settings'][dragIdx] === id : st.tab === id;
      return { label: label, d: dpath, pressed: on ? 'true' : 'false', fg: on ? '#FFFFFF' : '#aab2bd', fw: on ? 600 : 500, sc: on ? 1.08 : 1, fill: on && fillable ? 'currentColor' : 'none', go: function () { if (self.state.tab !== id) { self.setState({ tab: id, sheet: null, flip: !self.state.flip }); if (id === 'home') self.countUp(); } } };
    };
    var chips = cats.map(function (c) {
      var on = st.form.cat === c.id;
      return { popCls: on ? 'selPop' : '', label: c.label, sub: c.sub, ini: ini(c), i1: c.i1, i2: c.i2, i2c: c.i2c, color: c.color, pressed: on ? 'true' : 'false', bg: on ? c.soft : 'rgba(255,255,255,0.04)', bd: on ? c.color : '#2c2c34',
        pick: function () { self.setState({ form: Object.assign({}, self.state.form, { cat: c.id }), step: 3 }); } };
    });
    var favs = st.favs.map(function (f, idx) {
      var c = cmap[f.cat];
      return { note: f.note, amountFmt: self.won(f.amount), color: c.color, ini: ini(c), i1: c.i1, i2: c.i2, i2c: c.i2c,
        add: function () { self.addExpense({ amount: f.amount, cat: f.cat, date: today, note: f.note, src: 'manual', via: 'Quick log' }, f.note + ' · ' + self.won(f.amount) + ' ✓'); },
        addPop: function () { self.finishAdd({ amount: f.amount, cat: f.cat, date: today, note: f.note }); },
        remove: function () { self.setState({ favs: self.state.favs.filter(function (_, j) { return j !== idx; }) }); } };
    });
    var sw = function (on) { return { bg: on ? '#34c759' : '#3c3c44', j: on ? 'flex-end' : 'flex-start' }; };
    var recurring = st.recurring.map(function (r) {
      var s = sw(r.on);
      return { name: r.name, day: r.day, color: cmap[r.cat].color, amountFmt: self.won(r.amount), pressed: r.on ? 'true' : 'false', toggleAria: r.name + (r.on ? ' on' : ' paused'), swBg: s.bg, swJ: s.j, cls: (r.on ? 'on' : '') + (st.pulse === 'r' + r.id ? ' pulse' : ''),
        toggle: function () { self.setState({ pulse: r.on ? null : 'r' + r.id, recurring: self.state.recurring.map(function (x) { return x.id === r.id ? Object.assign({}, x, { on: !x.on }) : x; }) }); } };
    });
    var defs = this.shortcutDefs();
    var shortcuts = defs.map(function (s) {
      var done = !!st.scDone[s.id];
      return { title: s.title, short: s.short, icon: s.icon, color: s.color, status: s.soon ? 'Coming soon' : done ? 'On' : 'Set up', statusColor: s.soon ? '#8e8e96' : done ? '#3dbe8b' : '#5b9bff', statusBg: s.soon ? 'rgba(255,255,255,0.06)' : done ? 'rgba(61,190,139,0.14)' : '#222b3f', open: function () { if (s.soon) self.showToast(s.title + ' is coming soon'); else self.setState({ sheet: 'shortcut', scId: s.id }); } };
    });
    var cur = defs.filter(function (s) { return s.id === st.scId; })[0] || defs[0];
    var sc = { title: cur.title, icon: cur.icon, color: cur.color, what: cur.what, trigger: cur.trigger, endpoint: cur.endpoint, note: cur.note, hasNote: !!cur.note, steps: cur.steps.map(function (t, i) { return { n: String(i + 1), text: t }; }) };
    var langs = [['en', 'English', 'EN', 'En', 'English'], ['ko', '한국어', 'KO', '한', 'Korean'], ['id', 'Bahasa Indonesia', 'ID', 'Id', 'Indonesian'], ['zh', '中文', 'ZH', '中', 'Chinese (Simplified)']].map(function (x) {
      var on = L === x[0];
      return { code: x[0], label: x[1], check: on ? '✓' : '', obBg: on ? '#232b36' : '#18181b', obBd: on ? '#3182F6' : '#2c2c34', pressed: on ? 'true' : 'false', tile: x[3], tileFs: 16, tileBg: on ? '#3182F6' : '#33333b', tileFg: '#FFFFFF', sub2: x[0] === 'en' ? x[4] : 'Coming soon', rowBg: on ? 'rgba(49,130,246,0.12)' : 'transparent', chkBg: on ? '#3182F6' : 'transparent', chkBd: on ? '#3182F6' : '#4a4a52', chkScale: on ? 1 : 0.9, chkOp: on ? 1 : 0, pick: function () { if (x[0] === 'en') self.setState({ lang: 'en' }); else self.showToast(x[1] + ' is coming soon'); } };
    });
    var fxs = this.fx();
    var curs = ['KRW', 'IDR', 'CNY', 'USD'].map(function (k) {
      var on = st.cur === k;
      return { code: k, sym: fxs[k].pre.trim(), aria: fxs[k].name, check: on ? '✓' : '', obBg: on ? '#13223f' : '#18181b', obBd: on ? '#3182F6' : '#2c2c34', pressed: on ? 'true' : 'false', label: k + ' · ' + fxs[k].pre.trim(), sub2: fxs[k].name + (k === 'KRW' ? '' : ' · ' + self.won(10000, k) + ' = ₩10,000'), tile: fxs[k].pre.trim(), tileFs: fxs[k].pre.trim().length > 1 ? 15 : 19, tileBg: on ? '#3182F6' : '#33333b', tileFg: '#FFFFFF', rowBg: on ? 'rgba(49,130,246,0.12)' : 'transparent', chkBg: on ? '#3182F6' : 'transparent', chkBd: on ? '#3182F6' : '#4a4a52', chkScale: on ? 1 : 0.9, chkOp: on ? 1 : 0, pick: function () { self.setState({ cur: k }); } };
    });

    var f = st.form, err = st.errors, red = '#f2675c';
    var keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', '⌫'].map(function (k) {
      return { label: k, aria: k === '⌫' ? 'Delete digit' : k,
        press: function () {
          var a = self.state.form.amount;
          if (k === '⌫') a = a.slice(0, -1);
          else { a = (a + k).replace(/^0+/, ''); if (a.length > 8) return; }
          var e2 = Object.assign({}, self.state.errors); delete e2.amount;
          self.setState({ form: Object.assign({}, self.state.form, { amount: a }), errors: e2, bump: self.state.bump + 1 });
        } };
    });
    var setDate = function (v) { var e2 = Object.assign({}, self.state.errors); delete e2.date; self.setState({ form: Object.assign({}, self.state.form, { date: v }), errors: e2 }); };
    var dateBtns = [[T.today, today], [T.yesterday, this.yesterday()]].map(function (x) {
      var on = f.date === x[1];
      return { label: x[0], pressed: on ? 'true' : 'false', bg: on ? '#232b36' : '#17171c', bd: on ? '#4D9BFF' : '#2c2c34', pick: function () { setDate(x[1]); } };
    });
    var amtNum = +f.amount || 0;
    var p = st.parsed, pc = p ? cmap[p.cat] : null;
    var sheetTitles = { add: st.editingId !== null ? T.editExpense : T.addExpense, paste: 'Card message', shortcut: 'Shortcut', install: T.a2hs, recur: 'New recurring', lang: T.languageLbl, cur: T.currencyLbl, profile: T.profile, logout: T.logOutQ, delete: T.deleteQ };
    var setR = function (k) { return function (ev) {
      var v = ev.target.value;
      if (k === 'amount') { var dg = v.replace(/[^\d]/g, ''); v = dg ? (+dg).toLocaleString('en-US') : ''; }
      if (k === 'day') v = v.replace(/[^\d]/g, '').slice(0, 2);
      var nf = Object.assign({}, self.state.rForm); nf[k] = v; self.setState({ rForm: nf, rErr: '' });
    }; };

    var qNum = +st.qAmt || 0;
    var quickDoneFn = function (rec) {
      var c = cmap[rec.cat], e = Object.assign({ id: self.nextId(), src: 'manual', via: 'Back Tap' }, rec);
      clearTimeout(self._q);
      self.setState({ expenses: self.state.expenses.concat([e]), quick: false, qAmt: '', qErr: '', qDone: self.won(rec.amount) + ' · ' + c.label, month: rec.date.slice(0, 7), lastAdded: e, lastDeleted: null });
      self._q = setTimeout(function () { self.setState({ qDone: null }); }, 2600);
    };
    var qKeys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', '⌫'].map(function (k) {
      return { label: k, aria: k === '⌫' ? 'Delete digit' : k, press: function () {
        var a = self.state.qAmt;
        if (k === '⌫') a = a.slice(0, -1); else { a = (a + k).replace(/^0+/, ''); if (a.length > 8) return; }
        self.setState({ qAmt: a, qErr: '' });
      } };
    });
    var qChips = cats.map(function (c) {
      var on = st.qCat === c.id;
      return { label: c.label, ini: ini(c), i1: c.i1, i2: c.i2, i2c: c.i2c, color: c.color, pressed: on ? 'true' : 'false', bg: on ? c.soft : 'transparent', bd: on ? c.color : '#3c3c44', pick: function () { self.setState({ qCat: c.id }); } };
    });
    var qFavs = st.favs.map(function (fv) { return { note: fv.note, amountFmt: self.won(fv.amount), add: function () { quickDoneFn({ amount: fv.amount, cat: fv.cat, date: today, note: fv.note }); } }; });
    var spentToday = isCurrent ? this.sum(list.filter(function (e) { return e.date === today; })) : 0;
    var allowToday = isCurrent ? Math.max(0, (budget - (total - spentToday)) / (dim - elapsed + 1)) : 0;
    var tRatio = allowToday ? spentToday / allowToday : (spentToday ? 2 : 0);
    var pkE = st.peek != null ? st.expenses.filter(function (x) { return x.id === st.peek; })[0] : null, pkV = { note: '', lbg: '', lfg: '', lt: '', lfsBig: 14, isText: true, isIcon: false, i1: '', i2: '', catLabel: '', dateFmt: '', via: '', amountPlain: '' };
    if (pkE) { var pr = mk(pkE); pkV = Object.assign({}, pr, { lfsBig: Math.round(pr.lfs * 1.3), dateFmt: this.dayLabel(pkE.date) }); }
    var monthAbbr = this.mAbbr(ym), prevAbbr = this.mAbbr(prevYm);
    var diffAmt = this.won(Math.abs(diff));

    return {
      quickOpen: st.quick, qKeys: qKeys, qChips: qChips, qFavs: qFavs, qAmtDisplay: this.won(qNum, 'KRW'), qAmtColor: qNum ? '#FFFFFF' : '#4a5562', qHasErr: !!st.qErr, qErr: st.qErr,
      qSubmit: qNum ? T.add + ' ' + this.won(qNum, 'KRW') : T.add, qDoneOn: !!st.qDone, qDone: st.qDone || '',
      openQuick: function () { self.setState({ sheet: 'add', step: 1, via: 'Back Tap', editingId: null, errors: {}, form: self.blankForm(self.state.form.cat) }); }, closeQuick: function () { self.setState({ quick: false }); },
      qSave: function () {
        var n = +self.state.qAmt || 0;
        if (!n) return self.setState({ qErr: 'Enter an amount above ₩0.' });
        if (n > 10000000) return self.setState({ qErr: 'Over ₩10,000,000 — check the amount.' });
        quickDoneFn({ amount: n, cat: self.state.qCat, date: today, note: cmap[self.state.qCat].label });
      },
      scIsBackTap: st.scId === 'backtap',
      wizOpen: st.sheet === 'add', step1: st.step === 1, step2: st.step === 2, step3: st.step === 3, wizCanBack: st.step > 1, wizNoBack: st.step === 1,
      wizTitle: st.editingId !== null ? T.editExpense : (st.via === 'Back Tap' ? T.quickAdd : T.addExpense),
      wizSub: st.via === 'Back Tap' && st.editingId === null ? T.backTapSub : this.fill(T.stepOf, { n: st.step }), wizStepAria: this.fill(T.stepOf, { n: st.step }),
      wizDots: [1, 2, 3].map(function (n) { return { w: n === st.step ? 18 : 6, c: n <= st.step ? '#3182F6' : '#3c3c44' }; }),
      wizBack: function () { self.setState({ step: Math.max(1, self.state.step - 1) }); },
      goStep1: function () { self.setState({ step: 1 }); }, goStep2: function () { self.setState({ step: 2 }); },
      wizNext: function () {
        var e = self.validate(self.state.form);
        if (e.amount) { self.setState({ errors: { amount: e.amount }, shake: self.state.shake + 1 }); return; }
        self.setState({ step: self.state.editingId !== null ? 3 : 2, errors: {} });
      },
      nextBg: (+st.form.amount || 0) > 0 ? '#3182F6' : '#3c3c44',
      selCat: { label: cmap[st.form.cat].label, color: cmap[st.form.cat].color, ini: ini(cmap[st.form.cat]), i1: cmap[st.form.cat].i1, i2: cmap[st.form.cat].i2, i2c: cmap[st.form.cat].i2c },
      showFavs: st.step === 1 && st.editingId === null,
      statusColor: sCol,
      statusLbl: { over: T.overBudget, hot: T.runningHot, ok: T.onTrack }[status],
      ofBudget: this.fill(T.ofB, { x: this.won(budget) }),
      
      
      periodLbl: '1 – ' + dim + ' ' + this.mAbbr(ym), 
      
      remFmt: this.won(Math.abs(left)), remWord: over ? 'over budget' : T.leftLbl, remColor: over ? '#f2675c' : '#ececef', daysLeft: daysLeft,
      
      openSearch: function () { self.setState({ tab: 'history', searchOpen: true, search: '', filter: 'all', day: null }); },
      
      basilHome: st.tab === 'home' && this.props.homeStyle !== 'classic', 
      todayOn: isCurrent && st.tab === 'home', barPct: Math.round(Math.min(1, used) * 100), paceMark: Math.min(99, Math.round(elapsed / dim * 100)),
      todayPct: Math.min(100, Math.round(tRatio * 100)), todayBar: tRatio > 1 ? '#f2675c' : tRatio > 0.8 ? '#f5b544' : 'linear-gradient(90deg, #3cc9b9, #3dbe8b)',
      todayColor: tRatio > 1 ? '#f2675c' : '#3dbe8b',
      todayLeft: tRatio > 1 ? this.fill(T.todayOver, { x: this.won(spentToday - allowToday) }) : this.fill(T.todayLeft, { x: this.won(allowToday - spentToday) }),
      todayOf: this.fill(T.todayOf, { x: this.won(spentToday), y: this.won(allowToday) }),
      obOn: st.ob, ob1: st.obStep === 1, obAcct: st.obStep === 2, obPrefs: st.obStep === 3, obBudget: st.obStep === 4, obCanSkip: st.obStep === 3,
      obSignup: st.obMode === 'signup', obLogin: st.obMode === 'login',
      obDots: [1, 2, 3, 4].map(function (n) { return { w: n === st.obStep ? 22 : 6, c: n <= st.obStep ? '#3182F6' : '#3c3c44' }; }), obStepAria: 'Step ' + st.obStep + ' of 4',
      obBtn: st.obStep === 1 ? T.getStarted : st.obStep === 2 ? (st.obMode === 'login' ? T.logIn : T.createBtn) : st.obStep === 3 ? T.cont : T.startUsing,
      obNext: function () {
        var x = self.state;
        if (x.obStep === 2) {
          var e = {}, okMail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(x.obEmail.trim());
          if (x.obMode === 'signup' && !x.obName.trim()) e.name = T.errName;
          if (!okMail) e.email = T.errEmail;
          if (x.obPw.length < 8) e.pw = T.errPw;
          if (Object.keys(e).length) { self.setState({ obErr: e }); return; }
          if (self._busy) return;
          self._busy = true;
          var email = x.obEmail.trim().toLowerCase();
          var fail = function (err) { self._busy = false; self.setState({ obErr: { pw: Cloud.errorText(err) } }); };
          if (x.obMode === 'login') {
            Cloud.logIn(email, x.obPw).then(function () {
              self._busy = false;
              self.setState({ ob: false, obStep: 1, loggedIn: true, tab: 'home', email: email, obPw: '', obErr: {} });
              self.showToast(T.logIn + ' ✓');
            }, fail);
            return;
          }
          Cloud.signUp(email, x.obPw).then(function () {
            self._busy = false;
            self.setState({ name: x.obName.trim().slice(0, 24), email: email, expenses: [], recurring: [], obStep: 3, obPw: '', obErr: {} });
          }, fail);
          return;
        }
        if (x.obStep < 4) self.setState({ obStep: x.obStep + 1 });
        else { self.setState({ ob: false, obStep: 1, loggedIn: true, tab: 'home' }); self.showToast('Welcome, ' + x.name); self.runPending(); }
      },
      obSkip: function () { self.setState({ obStep: 4 }); },
      toLogin: function () { self.setState({ obMode: 'login', obErr: {} }); }, toSignup: function () { self.setState({ obMode: 'signup', obErr: {} }); },
      toLoginFromIntro: function () { self.setState({ obStep: 2, obMode: 'login', obErr: {} }); },
      obName: st.obName, obEmail: st.obEmail, obPw: st.obPw,
      onObName: function (ev) { var e = Object.assign({}, self.state.obErr); delete e.name; self.setState({ obName: ev.target.value, obErr: e }); },
      onObEmail: function (ev) { var e = Object.assign({}, self.state.obErr); delete e.email; self.setState({ obEmail: ev.target.value, obErr: e }); },
      pwType: st.showPw ? 'text' : 'password', pwPressed: st.showPw ? 'true' : 'false', pwAria: 'Hold to show password', pwSlash: st.showPw ? 'M3 3l18 18' : 'M0 0',
      pwShow: function (ev) { if (ev && ev.preventDefault) ev.preventDefault(); self.setState({ showPw: true }); }, pwHide: function () { if (self.state.showPw) self.setState({ showPw: false }); },
      pwKeyDown: function (ev) { if (ev.key === ' ' || ev.key === 'Enter') { ev.preventDefault(); self.setState({ showPw: true }); } }, pwNoMenu: function (ev) { ev.preventDefault(); },
      pwBtnBg: st.showPw ? 'rgba(49,130,246,0.18)' : 'transparent', pwBtnFg: st.showPw ? '#4D9BFF' : '#8e8e96',
      onObPw: function (ev) { var e = Object.assign({}, self.state.obErr); delete e.pw; self.setState({ obPw: ev.target.value, obErr: e }); },
      eNameOn: !!st.obErr.name, eNameTxt: st.obErr.name || '', eNameInv: st.obErr.name ? 'true' : 'false', eNameBd: st.obErr.name ? '#f2675c' : '#2c2c34',
      eEmailOn: !!st.obErr.email, eEmailTxt: st.obErr.email || '', eEmailInv: st.obErr.email ? 'true' : 'false', eEmailBd: st.obErr.email ? '#f2675c' : '#2c2c34',
      ePwOn: !!st.obErr.pw, ePwTxt: st.obErr.pw || '', ePwInv: st.obErr.pw ? 'true' : 'false', ePwBd: st.obErr.pw ? '#f2675c' : '#2c2c34',
      userEmail: st.email, avatarIni: (st.name || '?').trim().charAt(0).toUpperCase(),
      openProfile: function () { var x = self.state; self.setState({ sheet: 'profile', pName: x.name, pEmail: x.email, pErr: {}, pAv: x.av, pCountry: x.country, pBirth: x.birth, pGender: x.gender, pJob: x.job }); },
      avBg: avLook(st.av, st.name).bg, avTxt: avLook(st.av, st.name).txt, avPhoto: st.av.k === 'p', avSrc: st.av.src || '',
      pAvBg: avLook(st.pAv || st.av, st.pName).bg, pAvTxt: avLook(st.pAv || st.av, st.pName).txt, pAvPhoto: (st.pAv || st.av).k === 'p', pAvSrc: (st.pAv || st.av).src || '',
      avOpts: AV_COL.map(function (c, i) { return { k: 'c', c: i }; }).concat(AV_EMO.map(function (e) { return { k: 'e', e: e, c: 0 }; })).map(function (o) {
        var cur = st.pAv || st.av, on = cur.k === o.k && (o.k === 'c' ? cur.c === o.c : cur.e === o.e);
        return { bg: o.k === 'c' ? AV_COL[o.c] : '#2c2c34', txt: o.k === 'c' ? avLook(o, st.pName).txt : o.e, label: o.k === 'c' ? 'Colour ' + (o.c + 1) : o.e, on: on ? 'true' : 'false',
          ring: on ? '0 0 0 2px #18181b, 0 0 0 4px #3182F6' : 'none', pick: function () { self.setState({ pAv: o }); } };
      }),
      onPhoto: function (ev) {
        var f = ev.target.files && ev.target.files[0]; if (!f) return;
        var rd = new FileReader();
        rd.onload = function () {
          var img = new Image();
          img.onload = function () {
            var c = document.createElement('canvas'), n = 240, sc = Math.max(n / img.width, n / img.height);
            c.width = n; c.height = n;
            c.getContext('2d').drawImage(img, (n - img.width * sc) / 2, (n - img.height * sc) / 2, img.width * sc, img.height * sc);
            self.setState({ pAv: { k: 'p', c: 0, src: c.toDataURL('image/jpeg', 0.85) } });
          };
          img.src = rd.result;
        };
        rd.readAsDataURL(f);
      },
      todayIso: this.today(), pL: PL, pBirth: st.pBirth, pBirthEmpty: !st.pBirth, pBirthColor: st.pBirth ? '#ececef' : 'transparent',
      onPBirth: function (ev) { self.setState({ pBirth: ev.target.value }); },
      onPCountry: function (ev) { self.setState({ pCountry: ev.target.value }); },
      onPJob: function (ev) { self.setState({ pJob: ev.target.value }); },
      countryOpts: COUNTRIES.map(function (c) { return { code: c[0], label: c[1] + '  ' + c[2 + li], on: st.pCountry === c[0] }; }),
      jobOpts: JOBS.map(function (j) { return { code: j[0], label: j[1 + li], on: st.pJob === j[0] }; }),
      genderOpts: GENDERS.map(function (g) { var on = st.pGender === g[0]; return { label: g[1 + li], on: on ? 'true' : 'false', bd: on ? '#3182F6' : '#2c2c34', bg: on ? 'rgba(49,130,246,0.16)' : '#18181b', fg: on ? '#ececef' : '#8e8e96', pick: function () { self.setState({ pGender: g[0] }); } }; }),
      userMeta: (function () {
        var c = COUNTRIES.filter(function (x) { return x[0] === st.country; })[0], j = JOBS.filter(function (x) { return x[0] === st.job; })[0], out = [];
        if (c) out.push(c[1] + ' ' + c[2 + li]);
        if (j && j[0] !== 'none') out.push(j[1 + li]);
        if (st.birth) { var b = new Date(st.birth), now = new Date(), a = now.getFullYear() - b.getFullYear() - ((now.getMonth() < b.getMonth() || (now.getMonth() === b.getMonth() && now.getDate() < b.getDate())) ? 1 : 0); if (a > 0 && a < 120) out.push(PL.age.replace('#', a)); }
        return out.join(' · ');
      })(),
      pName: st.pName, pEmail: st.pEmail,
      onPName: function (ev) { self.setState({ pName: ev.target.value, pErr: {} }); }, onPEmail: function (ev) { self.setState({ pEmail: ev.target.value, pErr: {} }); },
      pNameOn: !!st.pErr.name, pNameTxt: st.pErr.name || '', pNameInv: st.pErr.name ? 'true' : 'false', pNameBd: st.pErr.name ? '#f2675c' : '#2c2c34',
      pEmailOn: !!st.pErr.email, pEmailTxt: st.pErr.email || '', pEmailInv: st.pErr.email ? 'true' : 'false', pEmailBd: st.pErr.email ? '#f2675c' : '#2c2c34',
      saveProfile: function () {
        var x = self.state, e = {};
        if (!x.pName.trim()) e.name = T.errName;
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(x.pEmail.trim())) e.email = T.errEmail;
        if (Object.keys(e).length) { self.setState({ pErr: e }); return; }
        self.animClose({ name: x.pName.trim().slice(0, 24), email: x.pEmail.trim().toLowerCase(), av: x.pAv || x.av, country: x.pCountry, birth: x.pBirth, gender: x.pGender, job: x.pJob });
        self.showToast(T.save + ' ✓');
      },
      openLogout: function () { self.setState({ sheet: 'logout' }); }, openDelete: function () { self.setState({ sheet: 'delete' }); },
      sheetProfile: st.sheet === 'profile', sheetLogout: st.sheet === 'logout', sheetDelete: st.sheet === 'delete',
      doLogout: function () { Cloud.logOut(); self._synced = false; self._lastCloud = null; self._since = 0; self.setState({ expenses: [], recurring: [], sheet: null, loggedIn: false, ob: true, obStep: 2, obMode: 'login', obEmail: self.state.email, obPw: '', obErr: {} }); self.showToast(T.logOut + ' ✓'); },
      doDelete: function () {
        if (Cloud.user) {
          Cloud.removeAccount().then(function () { self._synced = false; self._lastCloud = null; }, function (err) {
            var again = ((err && err.code) || '').indexOf('requires-recent-login') >= 0;
            self.showToast(again ? 'Log out and log in again, then delete.' : Cloud.errorText(err));
          });
        }
        self.setState({ sheet: null, expenses: [], favs: [], recurring: [], limits: {}, name: '', email: '', pw: '', budget: 600000, loggedIn: false, ob: true, obStep: 1, obMode: 'signup', obName: '', obEmail: '', obPw: '', obErr: {}, lastAdded: null, lastDeleted: null });
        self.showToast(T.deleteAcc + ' ✓');
      },
      onName: function (ev) { self.setState({ name: ev.target.value.slice(0, 24) }); },
      showWelcome: function () { self.setState({ ob: true, obStep: 1 }); },
      budgetUp: function () { self.setState({ budget: Math.min(2000000, self.state.budget + 50000) }); }, budgetDown: function () { self.setState({ budget: Math.max(100000, self.state.budget - 50000) }); },
      perDayHint: this.fill(T.perDayHint, { x: this.won(budget / dim) }),
      limRows: cats.map(function (c) {
        var v = st.limits[c.id] || 0;
        var setL = function (nv) { var l = Object.assign({}, self.state.limits); if (nv > 0) l[c.id] = nv; else delete l[c.id]; self.setState({ limits: l }); };
        return { label: c.label, ini: ini(c), i1: c.i1, i2: c.i2, i2c: c.i2c, color: c.color, soft: c.soft, val: v ? self.won(v) : T.noLimit, valColor: v ? '#ececef' : '#6e6e76',
          inc: function () { setL(Math.min(5000000, (self.state.limits[c.id] || 0) + 10000)); }, dec: function () { setL(Math.max(0, (self.state.limits[c.id] || 0) - 10000)); } };
      }),
      sliderTrack: 'linear-gradient(90deg, #3182F6 ' + ((budget - 100000) / 19000).toFixed(2) + '%, #2c2c34 ' + ((budget - 100000) / 19000).toFixed(2) + '%)',
      noMenu: function (ev) { ev.preventDefault(); },
      peekOn: !!pkE, pk: pkV,
      pkT: 'none', pkOp: 1, pkSheetT: st.pkPhase === 'out' ? 'translateY(calc(100% + 30px))' : 'none',
      pkAmtColor: pkE && pkE.excluded ? '#6e6e76' : '#ececef', pkTotLabel: pkE && pkE.excluded ? T.includeTot : T.excludeTot, pkTotIcon: pkE && pkE.excluded ? 'M12 5v14M5 12h14' : 'M5 12h14',
      pkCat: function () { var x = pkE; self.setState({ peek: null, pkPhase: null, sheet: 'add', step: 2, via: x.via || 'Added in Spendly', editingId: x.id, errors: {}, form: { amount: String(x.amount), cat: x.cat, date: x.date, note: x.note } }); },
      pkTot: function () { var x = pkE; self.setState({ peek: null, pkPhase: null, expenses: self.state.expenses.map(function (y) { return y.id === x.id ? Object.assign({}, y, { excluded: !y.excluded }) : y; }) }); self.showToast((x.excluded ? T.includeTot : T.excludeTot) + ' ✓'); },
      shDown: function (ev) { self._sh = { y0: ev.clientY, el: ev.currentTarget, dy: 0 }; try { ev.currentTarget.setPointerCapture(ev.pointerId); } catch (e) {} ev.currentTarget.style.animation = 'none'; },
      shMove: function (ev) { var g = self._sh; if (!g) return; var k = g.el.getBoundingClientRect().width / 370, d = (ev.clientY - g.y0) / k; g.dy = d > 0 ? d : d * 0.2; g.el.style.transition = 'none'; g.el.style.transform = 'translateY(' + g.dy.toFixed(1) + 'px)'; },
      shUp: function () { var g = self._sh; self._sh = null; if (!g) return; g.el.style.transition = 'transform .35s cubic-bezier(.2,1.1,.3,1)'; if (g.dy > 70) { g.el.style.transition = 'transform .3s cubic-bezier(.32,.72,0,1)'; g.el.style.transform = 'translateY(calc(100% + 30px))'; self.setState({ pkPhase: 'out' }); setTimeout(function () { self.setState({ peek: null, pkPhase: null }); }, 320); } else g.el.style.transform = 'none'; },
      pkShadow: st.pkPhase === 'in' ? '0 24px 60px rgba(0,0,0,0.6)' : '0 0 0 rgba(0,0,0,0)', pkBgOp: st.pkPhase === 'out' ? 0 : 1,
      pkMenuOp: st.pkPhase === 'in' ? 1 : 0, pkMenuT: st.pkPhase === 'in' ? 'none' : 'scale(.5)',
      tDown: function (ev) { var el = ev.currentTarget; self._tg = { y0: ev.clientY, el: el, id: ev.pointerId, dy: 0 }; try { el.setPointerCapture(ev.pointerId); } catch (e) {} el.style.animation = 'none'; el.style.transition = 'transform .12s ease'; el.style.transform = 'scale(.97)'; },
      tMove: function (ev) { var g = self._tg; if (!g) return; var r = g.el.getBoundingClientRect(), k = r.width / 370, d = (ev.clientY - g.y0) / k; g.dy = d < 0 ? d : d * 0.25; g.el.style.transition = 'none'; g.el.style.transform = 'translateY(' + g.dy.toFixed(1) + 'px) scale(' + (0.97 - Math.min(0.07, Math.abs(g.dy) / 900)).toFixed(3) + ')'; g.el.style.opacity = String(Math.max(0.15, 1 + Math.min(0, g.dy) / 120)); },
      tUp: function () {
        var g = self._tg; self._tg = null; if (!g) return;
        g.el.style.transition = 'transform .38s cubic-bezier(.2,1.2,.35,1), opacity .3s ease';
        if (g.dy < -24) { g.el.style.transition = 'transform .34s cubic-bezier(.4,0,.2,1), opacity .28s ease'; g.el.style.transform = 'translateY(-150px) scale(.88)'; g.el.style.opacity = '0'; clearTimeout(self._t); setTimeout(function () { self.setState({ toast: null }); }, 260); }
        else { g.el.style.transition = 'transform .5s cubic-bezier(.2,1.4,.35,1), opacity .3s ease'; g.el.style.transform = 'none'; g.el.style.opacity = '1'; if (Math.abs(g.dy) < 3) return; clearTimeout(self._t); self._t = setTimeout(function () { self.setState({ toast: null }); }, 2500); }
      },
      closePeek: function () { if (self.state.pkPhase === 'out') return; self.setState({ pkPhase: 'out' }); setTimeout(function () { self.setState({ peek: null, pkPhase: null }); }, 340); },
      pkEdit: function () { var x = pkE; self.setState({ pkPhase: null, peek: null, sheet: 'add', step: 3, via: x.via || 'Added in Spendly', editingId: x.id, errors: {}, form: { amount: String(x.amount), cat: x.cat, date: x.date, note: x.note } }); },
      pkDup: function () { var x = pkE; self.setState({ pkPhase: null, peek: null }); self.addExpense({ amount: x.amount, cat: x.cat, date: today, note: x.note, src: x.src, via: x.via }, x.note + ' · ' + self.won(x.amount) + ' ✓'); },
      pkFav: function () { var x = pkE; self.setState({ pkPhase: null, peek: null, favs: self.state.favs.concat([{ note: x.note.slice(0, 16), amount: x.amount, cat: x.cat }]) }); self.showToast('☆ ' + x.note); },
      pkDel: function () { var x = pkE; self.setState({ pkPhase: null, peek: null, expenses: self.state.expenses.filter(function (y) { return y.id !== x.id; }), lastDeleted: x, lastAdded: null }); self.showToast('✕ ' + x.note + ' · ' + self.won(x.amount), true); },
      glowOp: st.tab === 'home' ? 1 : 0.45,
      lensX: { home: 0, history: 100, insights: 200, settings: 300 }[st.tab] || 0, lensAnim: st.flip ? 'lensA' : 'lensB',
      lensT: ({ home: 0, history: 100, insights: 200, settings: 300 }[st.tab] || 0) + '%', lensDragCls: '',
      navDown: function (ev) {
        var el = ev.currentTarget, r = el.getBoundingClientRect(), pad = 4 * r.width / 264;
        var start = { home: 0, history: 100, insights: 200, settings: 300 }[self.state.tab] || 0;
        self._nav = { el: el, lens: el.querySelector('.lens'), left: r.left + pad, w: r.width - 2 * pad, x0: ev.clientX, id: ev.pointerId, moved: false, cur: start, target: start, idx: -1 };
      },
      navMove: function (ev) {
        var n = self._nav; if (!n) return;
        if (!n.moved && Math.abs(ev.clientX - n.x0) < 6) return;
        if (!n.moved) {
          n.moved = true;
          try { n.el.setPointerCapture(n.id); } catch (e) {}
          if (n.lens) { n.lens.style.transition = 'scale .25s ease'; n.lens.style.animation = 'none'; n.lens.style.scale = '1.06 1'; }
          var last = 0;
          var step = function (now) {
            if (!self._nav || self._nav !== n) return;
            var dt = last ? Math.min(50, now - last) : 16.7; last = now;
            n.cur += (n.target - n.cur) * (1 - Math.pow(0.84, dt / 16.7));
            if (n.lens) n.lens.style.transform = 'translate3d(' + n.cur.toFixed(2) + '%,0,0)';
            n.raf = requestAnimationFrame(step);
          };
          n.raf = requestAnimationFrame(step);
        }
        n.target = Math.max(0, Math.min(300, ((ev.clientX - n.left) / n.w) * 400 - 50));
        var idx = Math.round(n.target / 100);
        if (idx !== n.idx) { n.idx = idx; self.setState({ dragIdx: idx }); }
      },
      navUp: function () {
        var n = self._nav; self._nav = null; if (!n || !n.moved) return;
        cancelAnimationFrame(n.raf);
        var idx = Math.max(0, Math.min(3, Math.round(n.target / 100))), id = ['home', 'history', 'insights', 'settings'][idx];
        if (n.lens) {
          n.lens.style.transition = 'transform .5s cubic-bezier(.3,1.12,.4,1), scale .35s ease';
          n.lens.style.transform = 'translateX(' + idx * 100 + '%)';
          n.lens.style.scale = '';
          setTimeout(function () { if (n.lens) { n.lens.style.transition = ''; n.lens.style.animation = ''; } }, 520);
        }
        self.setState({ dragIdx: null, tab: id, sheet: null, flip: id !== self.state.tab ? !self.state.flip : self.state.flip }); if (id === 'home') self.countUp();
      },
      navCancel: function () { var n = self._nav; self._nav = null; if (n) { cancelAnimationFrame(n.raf); if (n.lens) { n.lens.style.transition = ''; n.lens.style.transform = 'translateX(' + ({ home: 0, history: 100, insights: 200, settings: 300 }[self.state.tab] || 0) + '%)'; n.lens.style.scale = ''; n.lens.style.animation = ''; } } if (self.state.dragIdx != null) self.setState({ dragIdx: null }); },
      oFade: st.closing ? 'oFade' : '', oFadeQ: st.closing ? 'oFadeQ' : '', oDown: st.closing ? 'oDown' : '', oUp: st.closing ? 'oUp' : '', oDlg: st.closing ? 'oDlg' : '',
      t: T, userName: st.name, monthShort: this.mFull(ym), monthName: monthAbbr, monthAbbr: monthAbbr, prevAbbr: prevAbbr,
      isHome: st.tab === 'home', isHistory: st.tab === 'history', isInsights: st.tab === 'insights', isSettings: st.tab === 'settings',
      tabsL: [tabDef('home', T.home, 'M4 10.5 12 4l8 6.5V19a1.5 1.5 0 0 1-1.5 1.5h-3.5v-5h-6v5H5.5A1.5 1.5 0 0 1 4 19Z', true), tabDef('history', T.history, 'M5 5h14a1.5 1.5 0 0 1 1.5 1.5v12A1.5 1.5 0 0 1 19 20H5a1.5 1.5 0 0 1-1.5-1.5v-12A1.5 1.5 0 0 1 5 5ZM3.5 10h17M8.5 3v4M15.5 3v4', false)],
      tabsR: [tabDef('insights', T.analysis, 'M5 20V11M12 20V5M19 20v-7', false), tabDef('settings', T.settings, 'M4 7h16M4 12h16M4 17h16', false)],
      prevDisabled: ym <= this.firstMonth(), nextDisabled: ym >= today.slice(0, 7), prevOpacity: ym <= this.firstMonth() ? 0.35 : 1, nextOpacity: ym >= today.slice(0, 7) ? 0.35 : 1,
      prevMonth: function () { if (self.state.month > self.firstMonth()) { self.setState({ month: self.shift(self.state.month, -1), day: null }); if (self.state.tab === 'home') self.countUp(); } },
      nextMonth: function () { if (self.state.month < today.slice(0, 7)) { self.setState({ month: self.shift(self.state.month, 1), day: null }); if (self.state.tab === 'home') self.countUp(); } },
      
      
      
      
      budgetFmt: this.won(budget), budget: budget, 
      budgetAria: Math.round(used * 100) + '% of ' + this.won(budget),
      
      
      
      totalFmt: this.won(total), totalCount: this.won(total * (st.cu == null ? 1 : st.cu)), count: list.length,
      amtAnim: st.shake && st.errors.amount ? (st.shake % 2 ? 'shakeA' : 'shakeB') : (st.bump ? (st.bump % 2 ? 'bumpA' : 'bumpB') : ''),
      favs: favs, topCats: byCat.slice(0, 3), byCat: byCat, noData: list.length === 0, recent: list.slice(0, 4).map(mk),
      autoTitle: st.scDone.card ? 'Auto-logging is on' : 'Log payments for you',
      autoSub: st.scDone.card ? 'Your card-message Shortcut is on.' : 'Set up one iPhone Shortcut and every card approval text is logged automatically.',
      autoBtn: st.scDone.card ? 'Card messages' : 'Card messages',
      autoCta: st.scDone.card ? 'View' : 'Set up',
      openCardShortcut: function () { self.setState({ sheet: 'shortcut', scId: 'card' }); },
      goInsights: function () { self.setState({ tab: 'insights' }); }, goHistory: function () { self.setState({ tab: 'history', filter: 'all', day: null }); },
      searchOpen: st.searchOpen, searchPressed: st.searchOpen ? 'true' : 'false', toggleSearch: function () { self.setState({ searchOpen: !self.state.searchOpen, search: '' }); },
      search: st.search, onSearch: function (ev) { self.setState({ search: ev.target.value }); },
      srcTabs: srcTabs, srcTotalFmt: '−' + this.won(this.sum(srcList)),
      diffLead: T.moreLead, diffAmt: diff === 0 ? '' : diffAmt, diffTail: diff > 0 ? T.moreTail : diff < 0 ? T.lessTail : T.sameTail, diffColor: diff > 0 ? '#f2675c' : '#3dbe8b',
      segs: segs, catAria: byCat.map(function (c) { return c.label + ' ' + c.pct + '%'; }).join(', '),
      weeks: weeks, toggleCal: function () { self.setState({ calOpen: !self.state.calOpen }); },
      calChevron: st.calOpen ? 'M3 9l8-6 8 6' : 'M3 3l8 6 8-6', calToggleAria: st.calOpen ? 'Show one week' : 'Show whole month',
      hasCatFilter: st.filter !== 'all', catFilterLabel: st.filter !== 'all' ? cmap[st.filter].label : '', catFilterColor: st.filter !== 'all' ? cmap[st.filter].color : '#2c2c34',
      clearCat: function () { self.setState({ filter: 'all' }); },
      groups: groups, noResults: filtered.length === 0,
      prevPts: prevPts, curPts: curPts, prevArea: prevPts + ' 300,120 0,120', dotX: px(lastIdx), dotY: py(curCum[lastIdx] || 0),
      cumAria: 'Running total: ' + this.mAbbr(prevYm) + ' ' + this.won(prevCum[prevCum.length - 1] || 0) + ', ' + monthAbbr + ' so far ' + this.won(total),
      catRows: catRows, estFmt: this.won(est), estColor: est < 0 ? '#f2675c' : '#ececef',
      estRows: [{ sign: '+', bg: '#13223f', fg: '#4D9BFF', label: T.plusBudget, amountFmt: this.won(budget) }, { sign: '−', bg: '#162447', fg: '#4D9BFF', label: T.minusSpent, amountFmt: this.won(total) }, { sign: '−', bg: '#0f2b28', fg: '#3cc9b9', label: T.minusUpcoming, amountFmt: this.won(upcoming) }],
      trendS: trendS, budgetLineS: Math.round(budget / tMax * 100), dashNote: this.fill(T.dash, { b: this.won(budget) }),
      trendAria: trendMonths.map(function (m, i) { return self.mAbbr(m) + ' ' + self.won(totals[i]); }).join(', '),
      langs: langs, curs: curs, rateNote: T.rate, langName: { en: 'English', ko: '한국어', id: 'Bahasa Indonesia', zh: '中文' }[L], curName: fxs[st.cur].pre.trim() + ' ' + st.cur, openLang: function () { self.setState({ sheet: 'lang' }); }, openCur: function () { self.setState({ sheet: 'cur' }); }, sheetLang: st.sheet === 'lang', sheetCur: st.sheet === 'cur',
      shortcuts: shortcuts, sc: sc, scDoneLabel: st.scDone[cur.id] ? 'Turn off in Spendly' : 'I’ve set it up',
      toggleShortcutDone: function () { var d2 = Object.assign({}, self.state.scDone); d2[cur.id] = !d2[cur.id]; self.animClose({ scDone: d2 }); self.showToast(d2[cur.id] ? cur.title + ' — on' : cur.title + ' — off'); },
      installStatus: st.installed ? 'Done' : 'How to', installColor: st.installed ? '#3dbe8b' : '#5b9bff', installBg: st.installed ? 'rgba(61,190,139,0.14)' : '#222b3f',
      openInstall: function () { self.setState({ sheet: 'install' }); },
      installSteps: [{ n: '1', text: 'Open Spendly in Safari.' }, { n: '2', text: 'Tap the Share button.' }, { n: '3', text: 'Scroll and tap “Add to Home Screen”.' }, { n: '4', text: 'Tap Add. Open Spendly from its new icon.' }],
      installBtn: st.installed ? 'Done' : 'I’ve added it',
      markInstalled: function () { self.animClose({ installed: true }); self.showToast('Spendly is on your Home Screen'); },
      copyKey: function () { self.copyText(Cloud.user ? Cloud.shortcutUrl() : '', 'Shortcut URL copied'); },
      getShortcut: function () {
        if (!Cloud.user || !self.state.shortcutKey) return self.showToast('Log in first');
        var go = function () { window.location.href = SHORTCUT_LINK; };
        if (navigator.clipboard) navigator.clipboard.writeText(self.state.shortcutKey).then(go, go); else go();
      },
      copyBody: function () { self.copyText(Cloud.user ? self.state.shortcutKey : '', 'Shortcut key copied'); },
      budgetP: ((st.budget - 100000) / 19000).toFixed(3), budgetF: ((st.budget - 100000) / 1900000).toFixed(4),
      slDown: function (ev) {
        var el = ev.currentTarget, r = el.getBoundingClientRect();
        try { el.setPointerCapture(ev.pointerId); } catch (e) {}
        el.classList.add('on');
        self._slr = { el: el, left: r.left + 13 * r.width / el.offsetWidth, w: r.width - 26 * r.width / el.offsetWidth, v: self.state.budget };
        self.slSet(ev.clientX);
      },
      slMove: function (ev) { if (self._slr) self.slSet(ev.clientX); },
      slUp: function () {
        var d = self._slr; if (!d) return; self._slr = null;
        d.el.classList.remove('on');
        if (d.v !== self.state.budget) self.setState({ budget: d.v });
      },
      slKey: function (ev) {
        var k = ev.key, b = self.state.budget;
        var nb = k === 'ArrowRight' || k === 'ArrowUp' ? b + 50000 : k === 'ArrowLeft' || k === 'ArrowDown' ? b - 50000 : k === 'Home' ? 100000 : k === 'End' ? 2000000 : null;
        if (nb == null) return;
        ev.preventDefault();
        self.setState({ budget: Math.max(100000, Math.min(2000000, nb)) });
      },
      alertsPressed: st.alerts ? 'true' : 'false', alertsBg: sw(st.alerts).bg, alertsJ: sw(st.alerts).j, toggleAlerts: function () { self.setState({ alerts: !self.state.alerts, pulse: self.state.alerts ? null : 'alerts' }); }, alertsCls: (st.alerts ? 'on' : '') + (st.pulse === 'alerts' ? ' pulse' : ''),
      recurring: recurring, openRecur: function () { self.setState({ sheet: 'recur' }); },
      exportCsv: function () { self.exportCsv(); },
      hasSheet: !!st.sheet && st.sheet !== 'add' && st.sheet !== 'lang' && st.sheet !== 'cur', sheetTitle: sheetTitles[st.sheet] || '', sheetLeft: st.sheet === 'add' ? T.cancel : T.close,
      sheetAdd: st.sheet === 'add', sheetPaste: st.sheet === 'paste', sheetShortcut: st.sheet === 'shortcut', sheetInstall: st.sheet === 'install', sheetRecur: st.sheet === 'recur',
      closeSheet: function () { self.animClose({ step: 1, editingId: null, errors: {}, form: self.blankForm(self.state.form.cat) }); },
      openAdd: function () { self.setState({ sheet: 'add', step: 1, via: 'Added in Spendly', editingId: null, errors: {}, form: self.blankForm(self.state.form.cat) }); },
      editing: st.editingId !== null, notEditing: st.editingId === null, form: f, errors: err, chips: chips, keys: keys, dateBtns: dateBtns,
      amtDisplay: this.won(amtNum, 'KRW'), amtColor: amtNum ? '#ececef' : '#4a5562',
      convHint: st.cur !== 'KRW' && amtNum > 0, amtConv: this.won(amtNum),
      hasAmtErr: !!err.amount, hasDateErr: !!err.date, hasNoteErr: !!err.note,
      dateBd: err.date ? red : (f.date !== today && f.date !== this.yesterday() ? '#4D9BFF' : '#2c2c34'), noteBd: err.note ? red : '#2c2c34',
      onDate: function (ev) { setDate(ev.target.value); },
      onNote: function (ev) { var e2 = Object.assign({}, self.state.errors); delete e2.note; self.setState({ form: Object.assign({}, self.state.form, { note: ev.target.value }), errors: e2 }); },
      favDisabled: !(amtNum > 0), favOpacity: amtNum > 0 ? 1 : 0.4,
      saveFav: function () { var n = (f.note.trim() || cmap[f.cat].label).slice(0, 16); self.setState({ favs: self.state.favs.concat([{ note: n, amount: amtNum, cat: f.cat }]) }); self.showToast('☆ ' + n); },
      submitLabel: st.editingId !== null ? T.saveChanges : (amtNum ? T.add + ' ' + this.won(amtNum, 'KRW') : T.addExpense),
      save: function () {
        var cf = self.state.form, e = self.validate(cf);
        if (Object.keys(e).length) { self.setState({ errors: e }); return; }
        var c = cmap[cf.cat], rec = { amount: +cf.amount, cat: cf.cat, date: cf.date, note: cf.note.trim() || c.label };
        var id = self.state.editingId;
        if (id !== null) {
          self.animClose({ step: 1, editingId: null, errors: {}, form: self.blankForm(cf.cat), expenses: self.state.expenses.map(function (x) { return x.id === id ? Object.assign({}, x, rec) : x; }) });
          self.showToast(rec.note + ' · ' + self.won(rec.amount) + ' ✓');
        } else {
          self.finishAdd(rec);
        }
      },
      deleteEditing: function () {
        var id = self.state.editingId, e = self.state.expenses.filter(function (x) { return x.id === id; })[0];
        if (!e) return;
        self.animClose({ expenses: self.state.expenses.filter(function (x) { return x.id !== id; }), lastDeleted: e, lastAdded: null, editingId: null, form: self.blankForm(e.cat) });
        self.showToast('✕ ' + e.note + ' · ' + self.won(e.amount), true);
      },
      openPaste: function () { self.setState({ sheet: 'paste' }); },
      pasteText: st.pasteText, onPaste: function (ev) { self.setState({ pasteText: ev.target.value, pasteErr: '', parsed: null }); },
      samplePaste: function () { var s = '[Web발신]\n현대카드 승인\n이*수\n12,500원 일시불\n12/03 12:41\nGS25 우송대점\n누적1,234,560원'; self.setState({ pasteText: s, parsed: self.parseMessage(s), pasteErr: '' }); },
      readPaste: function () {
        var text = self.state.pasteText;
        if (!Cloud.user) { var r = self.parseMessage(text); return r.error ? self.setState({ pasteErr: r.error, parsed: null }) : self.setState({ parsed: r, pasteErr: '' }); }
        Cloud.parse(text).then(function (p) { self.setState({ parsed: p, pasteErr: '' }); }, function (err) { self.setState({ pasteErr: Cloud.errorText(err), parsed: null }); });
      },
      pasteErr: !!st.pasteErr, pasteErrText: st.pasteErr, hasParse: !!p,
      parsed: p ? { merchant: p.merchant, amountFmt: this.won(p.amount), color: pc.color, ini: ini(pc), i1: pc.i1, i2: pc.i2, i2c: pc.i2c, catLabel: pc.label, when: this.dayShort(p.date) + (p.time ? ' · ' + p.time : '') } : { merchant: '', amountFmt: '', color: '#8e8e96', ini: '', catLabel: '', when: '' },
      addParsed: function () { var r = self.state.parsed; if (!r) return; self.animClose({ parsed: null, pasteText: '' }); self.addExpense({ amount: r.amount, cat: r.cat, date: r.date, note: r.merchant, src: 'card', via: r.card + ' · from card message' }, r.merchant + ' · ' + self.won(r.amount) + ' ✓'); },
      loadParsed: function () { var r = self.state.parsed; if (!r) return; self.setState({ sheet: 'add', step: 3, via: r.card + ' · from card message', form: { amount: String(r.amount), cat: r.cat, date: r.date, note: r.merchant }, parsed: null, pasteText: '', errors: {} }); },
      rForm: st.rForm, onRName: setR('name'), onRAmt: setR('amount'), onRDay: setR('day'), rErr: !!st.rErr, rErrText: st.rErr,
      addRecur: function () {
        var rf = self.state.rForm, amt = +String(rf.amount).replace(/,/g, ''), day = +rf.day;
        if (!rf.name.trim()) return self.setState({ rErr: 'Give it a name.' });
        if (!(amt > 0) || amt > 10000000) return self.setState({ rErr: 'Amount must be ₩1 to ₩10,000,000.' });
        if (!(day >= 1 && day <= 28)) return self.setState({ rErr: 'Pick a day from 1 to 28 so it exists every month.' });
        var nid = self.state.recurring.reduce(function (a, x) { return Math.max(a, x.id); }, 0) + 1;
        self.animClose({ recurring: self.state.recurring.concat([{ id: nid, name: rf.name.trim().slice(0, 30), amount: amt, day: day, cat: 'bills', on: true }]), rForm: { name: '', amount: '', day: '' }, rErr: '' });
        self.showToast('↻ ' + rf.name.trim() + ' · day ' + day);
      },
      hasToast: !!st.toast, toast: st.toast || { msg: '', undo: false },
      undo: function () {
        var s2 = self.state;
        if (s2.lastAdded) { var a = s2.lastAdded; self.setState({ expenses: s2.expenses.filter(function (x) { return x.id !== a.id; }), lastAdded: null }); self.showToast('↩ ' + a.note); }
        else if (s2.lastDeleted) { var dd = s2.lastDeleted; self.setState({ expenses: s2.expenses.concat([dd]), lastDeleted: null }); self.showToast('↩ ' + dd.note); }
      }
    };
  }
}


// Start
// Screen size
var standalone = navigator.standalone || window.matchMedia('(display-mode: standalone)').matches;
document.documentElement.classList.add(standalone ? 'app-mode' : 'web-mode');

function fitScreen() {
  var app = document.getElementById('app');
  var full = window.innerHeight;
  if (!standalone) {
    var probe = document.createElement('div');
    probe.style.cssText = 'position:absolute;top:0;width:0;height:100lvh;visibility:hidden';
    document.body.appendChild(probe);
    full = Math.max(window.innerHeight, probe.offsetHeight);
    probe.remove();
  }
  app.style.height = full + 'px';
  document.documentElement.style.setProperty('--lift', (full - window.innerHeight) + 'px');
  var underBar = standalone && window.innerHeight >= screen.height - 2;
  var bar = underBar ? (screen.height >= 852 ? 59 : 47) : 0;
  document.documentElement.style.setProperty('--bar', bar + 'px');
}
fitScreen();
window.addEventListener('resize', fitScreen);
window.addEventListener('orientationchange', function () { setTimeout(fitScreen, 300); });

Screen.mount(Spendly, document.getElementById('app'));

if ('serviceWorker' in navigator) {
  window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js'); });
}
