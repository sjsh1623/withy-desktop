'use strict';

/* 잠금 화면 · 켜기 · 바꾸기 · 끄기. 숫자는 글쇠판으로만 받는다(글자 칸을 두지 않아서 자동 완성이 남지 않는다). */
/* global lock */
const LEN = 6;
const main = document.getElementById('m');
let s = null;           // 껍데기가 준 상태
let step = 'pin';       // pin | new | again | bio | done | forgot
let typed = '';
let first = '';
let bad = false;
let err = '';
let busy = false;
let autoAsked = false;
let next = false;         // 다음부터 Touch ID로 열기
let ticker = null;

const say = (ko, en) => (s.lang === 'ko' ? ko : en);

function begin(state) {
  const turned = !s || s.mode !== state.mode;
  s = state;
  if (turned) {
    step = s.mode === 'setup' || (s.mode === 'change' && s.asked) ? 'new' : 'pin';
    if (s.broken) step = 'forgot';
    typed = ''; first = ''; bad = false; err = ''; next = false;
    autoAsked = false;
  }
  draw();
  tryTouch(true);
}

/** Touch ID는 잠긴 창을 보고 있을 때 한 번만 저절로 묻는다. */
async function tryTouch(auto) {
  if (s.mode !== 'lock' || !s.touch || s.until > Date.now() || (auto && (autoAsked || !document.hasFocus()))) return;
  autoAsked = true;
  await lock.touch();
}

function el(tag, props, ...kids) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter(Boolean));
  return e;
}
const pill = (text, onclick) => el('button', { className: 'pill', textContent: text, onclick });
const button = (cls, text, onclick) => el('button', { className: cls, textContent: text, onclick });

function dots(n, isBad) {
  const d = el('div', { className: `dots${isBad ? ' bad' : ''}` });
  d.setAttribute('role', 'img');
  d.setAttribute('aria-label', say(`여섯 자리 중 ${n}자리 입력`, `${n} of 6 digits entered`));
  for (let i = 0; i < LEN; i += 1) d.append(el('i', { className: i < n ? 'on' : '' }));
  return d;
}

/** 비밀번호로만 열던 사람에게: 체크하고 비밀번호를 맞히면 Touch ID를 켠다. */
function offer() {
  const b = el('button', { className: 'offer', onclick: () => { next = !next; draw(); } }, el('i', { textContent: '✓' }), say('다음부터 Touch ID로 열기', 'Use Touch ID next time'));
  b.setAttribute('role', 'checkbox');
  b.setAttribute('aria-checked', String(next));
  return b;
}

function draw() {
  clearTimeout(ticker);
  document.documentElement.toggleAttribute('data-light', ['bio', 'done', 'forgot'].includes(step));   // 누르는 화면은 늘 어둡고, 고르는 화면은 희다
  document.documentElement.lang = s.lang;
  const h = text => { const e = el('h1', { textContent: text }); e.setAttribute('aria-live', 'polite'); return e; };
  const left = Math.ceil((s.until - Date.now()) / 1000);

  if (step === 'forgot') {
    main.replaceChildren(
      h(say('다시 로그인하면 새로 정할 수 있어요', 'Log in again to set a new passcode')),
      el('p', { textContent: say('적어 둔 기록과 사진은 그대로 있어요', 'Your records and photos stay as they are') }),
      el('div', { className: 'btns' },
        button('main', busy ? say('로그아웃하는 중', 'Logging out') : say('다시 로그인', 'Log in again'), async () => { if (busy) return; busy = true; draw(); try { await lock.forgot(); } finally { busy = false; } }),
        !s.broken && button('plain', say('취소', 'Cancel'), () => { step = 'pin'; draw(); })),
    );
    return;
  }
  if (step === 'bio') {
    main.replaceChildren(
      h(say('다음부터는 Touch ID로 열까요?', 'Open with Touch ID from now on?')),
      el('p', { textContent: err || say('지문을 못 알아볼 때만 비밀번호를 물어요', 'We’ll ask for the passcode only if that fails') }),
      el('div', { className: 'btns' },
        button('main', say('Touch ID 사용', 'Use Touch ID'), async () => { err = await lock.bio() ? '' : say('Touch ID를 확인하지 못했어요. 다시 시도해 주세요', 'We couldn’t confirm Touch ID. Please try again'); if (!err) step = 'done'; draw(); }),
        button('plain', say('비밀번호만 사용', 'Passcode only'), () => { err = ''; step = 'done'; draw(); })),
    );
    return;
  }
  if (step === 'done') {
    main.replaceChildren(
      h(s.mode === 'change' ? say('비밀번호를 바꿨어요', 'Passcode changed') : say('앱 잠금을 켰어요', 'App lock is on')),
      s.mode === 'setup' && el('p', { textContent: say('이 기기에 뜨는 알림에서도 금액과 이름을 가릴게요', 'We’ll also hide amounts and names in notifications on this device') }),
      el('div', { className: 'btns' }, button('main', say('확인', 'Done'), () => lock.close())),
    );
    main.querySelector('.main').focus();
    return;
  }

  const waiting = step === 'pin' && left > 0;
  let title; let note = err; let calm = false;
  if (step === 'new') title = say('새로운 비밀번호 여섯 자리를 입력해 주세요', 'Enter a new 6-digit passcode');
  else if (step === 'again') title = say('비밀번호를 한 번 더 입력해 주세요', 'Enter your passcode again');
  else {
    title = s.mode === 'lock' ? say('위디를 열려면 비밀번호를 입력해 주세요', 'Enter your passcode to open Withy') : say('지금 쓰는 비밀번호를 입력해 주세요', 'Enter your current passcode');
    if (bad) title = say('비밀번호가 달라요. 다시 입력해 주세요', 'Wrong passcode. Please try again');
    const toOut = s.logoutAt - s.tries;
    const toWait = 5 - s.tries;
    if (waiting) {
      title = left >= 60 ? say(`${Math.ceil(left / 60)}분 뒤에 다시 입력할 수 있어요`, `Try again in ${Math.ceil(left / 60)} min`) : say(`${left}초 뒤에 다시 입력할 수 있어요`, `Try again in ${left} sec`);
      note = say(`비밀번호를 ${s.tries}번 틀렸어요`, `${s.tries} wrong attempts`);
      calm = true;
      ticker = setTimeout(draw, 500);
    } else if (s.tries && toOut <= 2) note = say(`${toOut}번 더 틀리면 로그아웃돼요`, `You’ll be logged out after ${toOut} more`);
    else if (s.tries && toWait > 0 && toWait <= 2) note = say(`${toWait}번 더 틀리면 ${s.firstWait}초 기다려야 해요`, `${toWait} more and you’ll wait ${s.firstWait} seconds`);
    else if (s.mode === 'lock' && s.touch && !s.tries) { note = say('Touch ID에 손가락을 대도 열려요', 'You can also use Touch ID'); calm = true; }
  }
  main.replaceChildren(...[
    h(title),
    dots(waiting ? 0 : typed.length, bad && !waiting),
    el('div', { className: `note${calm ? ' calm' : ''}`, textContent: note }),
    s.mode === 'lock' && s.canTouch && !s.touch && !waiting && offer(),
    el('div', { className: 'pills' },
      s.mode === 'lock' && s.touch && !waiting && pill('Touch ID', () => tryTouch(false)),
      s.mode === 'lock' ? pill(say('비밀번호를 잊었어요', 'Forgot passcode'), () => { step = 'forgot'; typed = ''; draw(); }) : pill(say('취소', 'Cancel'), () => lock.close())),
  ].filter(Boolean));
}

async function full(pin) {
  if (step === 'pin') {
    const r = await lock.pin(pin, next);
    typed = '';
    if (!r || r.out) return;
    if (r.ok) { if (s.mode === 'change') { s = r.state; step = 'new'; } bad = false; } else { bad = true; typed = pin; s = r.state; }
  } else if (step === 'new') {
    typed = '';
    if (await lock.weak(pin)) err = say('남이 맞히기 쉬운 번호예요. 다른 번호로 정해 주세요', 'Too easy to guess. Choose another');
    else { first = pin; step = 'again'; }
  } else if (step === 'again') {
    typed = '';
    if (first !== pin) { first = ''; step = 'new'; err = say('두 번호가 달라요. 처음부터 다시 입력해 주세요', 'They didn’t match. Start again'); } else if ((await lock.create(pin)).ok) { first = ''; step = s.mode === 'setup' && s.canTouch ? 'bio' : 'done'; }
  }
  draw();
}

async function press(k) {
  if (busy || !['pin', 'new', 'again'].includes(step) || (step === 'pin' && s.until > Date.now())) return;
  err = '';
  if (bad) { bad = false; typed = ''; if (k === 'del') { draw(); return; } }
  typed = k === 'del' ? typed.slice(0, -1) : (typed + k).slice(0, LEN);
  draw();
  if (typed.length < LEN) return;
  busy = true;
  try {
    await new Promise(r => { setTimeout(r, 120); });   // 여섯 번째 점이 찬 것을 보여 준다
    await full(typed);
  } catch {
    typed = '';                                        // 횟수를 못 적으면 열어 주지 않는다
    draw();
  } finally { busy = false; }
}

addEventListener('keydown', e => {
  if (!s || e.metaKey || e.ctrlKey || e.altKey) return;
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(e.code);   // 한글 자판에서도, 숫자판에서도
  if (digit && !e.shiftKey) { e.preventDefault(); void press(digit[1]); } else if (e.key === 'Backspace') { e.preventDefault(); void press('del'); } else if (e.key === 'Escape' && s.mode !== 'lock' && step !== 'bio' && step !== 'done') void lock.close();
  else if (e.key === 'Escape' && step === 'forgot' && !s.broken) { step = 'pin'; draw(); }
});
addEventListener('focus', () => { if (s) void tryTouch(true); });
lock.onState(begin);
void lock.state().then(x => { if (x) begin(x); });
