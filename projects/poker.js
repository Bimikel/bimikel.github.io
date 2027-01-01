// The poker odds tool on the Projects page. It replaces the example in #pokerTool with
// cards you can change. poker-worker.js does the math, off the main thread, and only
// loads once someone changes something.
(function () {
    const box = document.getElementById('pokerTool');
    if (!box || !window.Worker || !window.HTMLDialogElement) return;

    const WORKER = new URL('poker-worker.js', document.currentScript.src);
    const RANKS = 'AKQJT98765432'.split('');
    const SUITS = ['s', 'h', 'd', 'c'];
    const RANK_NAMES = { A: 'Ace', K: 'King', Q: 'Queen', J: 'Jack', T: 'Ten', 9: 'Nine', 8: 'Eight', 7: 'Seven', 6: 'Six', 5: 'Five', 4: 'Four', 3: 'Three', 2: 'Two' };
    const SUIT_NAMES = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' };
    const SYMBOLS = { s: '♠', h: '♥', d: '♦', c: '♣' };
    const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth'];
    const OPPONENTS = [
        ['any', 'Any two cards'],
        ['22+, A2s+, A5o+, KQ', 'Pairs, most aces, K-Q'],
        ['TT+, AQs+, AKo', 'Big pairs and top aces'],
    ];
    const EXAMPLE = { hand: ['As', 'Ks'], board: ['Js', '7s', '2d'], range: OPPONENTS[1][0] };
    // The engine's answer for the example, so the page can show it without running anything.
    const EXAMPLE_ODDS = { win: 0.68257, tie: 0.04037, lose: 0.27706, deals: 180180, exact: true };

    const nameOf = function (card) { return RANK_NAMES[card[0]] + ' of ' + SUIT_NAMES[card[1]]; };
    const faceOf = function (card) { return (card[0] === 'T' ? '10' : card[0]) + '<br>' + SYMBOLS[card[1]]; };
    const isRed = function (card) { return card[1] === 'h' || card[1] === 'd'; };

    const state = { hand: EXAMPLE.hand.slice(), board: EXAMPLE.board.slice() };

    // ---- Page ----

    const slots = function (kind, count) {
        let html = '';
        for (let i = 0; i < count; i++) html += '<button type="button" class="poker-card" data-kind="' + kind + '" data-slot="' + i + '"></button>';
        return html;
    };
    box.innerHTML =
        '<p id="pokerHand">Your hand</p>' +
        '<div class="poker-slots" role="group" aria-labelledby="pokerHand">' + slots('hand', 2) + '</div>' +
        '<p id="pokerBoard">The board</p>' +
        '<div class="poker-slots" role="group" aria-labelledby="pokerBoard">' + slots('board', 5) + '</div>' +
        '<label class="poker-field">Your opponent plays<select>' +
        OPPONENTS.map(function (o) { return '<option value="' + o[0] + '">' + o[1] + '</option>'; }).join('') +
        '</select></label>' +
        '<div class="poker-result" role="status"><p class="poker-odds"></p>' +
        '<div class="poker-bar" aria-hidden="true"></div><p class="poker-detail"></p></div>' +
        '<div class="poker-actions">' +
        '<button type="button" class="poker-button is-main">Deal a random hand</button>' +
        '<button type="button" class="poker-button">Clear the board</button></div>';

    const cards = Array.from(box.querySelectorAll('.poker-card'));
    const select = box.querySelector('select');
    const result = box.querySelector('.poker-result');
    const odds = box.querySelector('.poker-odds');
    const bar = box.querySelector('.poker-bar');
    const detail = box.querySelector('.poker-detail');
    const buttons = box.querySelectorAll('.poker-button');
    const caption = document.getElementById('pokerCaption');
    if (caption) caption.textContent = 'Pick any card to change it. This is my engine, rewritten to run in your browser.';

    function drawCards() {
        cards.forEach(function (button) {
            const kind = button.dataset.kind, i = Number(button.dataset.slot);
            const card = state[kind][i];
            const place = kind === 'hand' ? 'your ' + ORDINALS[i] + ' card' : ORDINALS[i] + ' board card';
            button.className = 'poker-card' + (card ? (isRed(card) ? ' is-red' : '') : ' is-empty');
            button.innerHTML = '<span aria-hidden="true">' + (card ? faceOf(card) : '+') + '</span>';
            button.setAttribute('aria-label', card ? nameOf(card) + ', change ' + place : 'Add a ' + ORDINALS[state.board.length] + ' board card');
        });
        buttons[1].disabled = !state.board.length;
    }

    // ---- Odds ----

    function show(headline, text, win, tie) {
        result.classList.remove('is-stale');
        odds.textContent = headline;
        detail.textContent = text;
        bar.style.setProperty('--win', win * 100 + '%');
        bar.style.setProperty('--tie', (win + tie) * 100 + '%');
    }

    // Whole percentages that always add up to 100: round down, then give the spare
    // points to the parts that lost the most.
    function wholePercents(parts) {
        const whole = parts.map(function (p) { return Math.floor(p * 100); });
        const spare = 100 - whole.reduce(function (a, b) { return a + b; });
        parts.map(function (p, i) { return [p * 100 - whole[i], i]; })
            .sort(function (a, b) { return b[0] - a[0]; })
            .slice(0, spare).forEach(function (x) { whole[x[1]]++; });
        return whole;
    }

    // Never call something 0% or 100% unless it is.
    function percent(part, n) {
        if (n === 0 && part > 0) return 'less than 1%';
        if (n === 100 && part < 1) return 'more than 99%';
        return n + '%';
    }

    function showOdds(r) {
        const whole = wholePercents([r.win, r.tie, r.lose]);
        const win = percent(r.win, whole[0]), about = r.exact || /than/.test(win) ? '' : 'about ';
        const deals = r.deals.toLocaleString('en-US');
        show('You win ' + about + win + ' of the time',
            'You tie ' + percent(r.tie, whole[1]) + ' and lose ' + percent(r.lose, whole[2]) + '. ' +
            (r.exact ? 'Exact, from all ' + deals + ' possible deals.' : 'Estimated from ' + deals + ' random deals.'),
            r.win, r.tie);
    }

    function showExample(note) {
        state.hand = EXAMPLE.hand.slice();
        state.board = EXAMPLE.board.slice();
        select.value = EXAMPLE.range;
        drawCards();
        showOdds(EXAMPLE_ODDS);
        if (note) detail.textContent = note;
    }

    let worker = null, latest = 0, slow, stuck;

    function fail() {
        clearTimeout(slow);
        clearTimeout(stuck);
        latest++;
        if (worker) worker.terminate();
        worker = null;
        showExample('Sorry, the odds couldn’t be worked out just now, so this is the example again.');
    }

    function update() {
        drawCards();
        clearTimeout(slow);
        clearTimeout(stuck);
        const id = ++latest;        // older answers no longer count
        const missing = 3 - state.board.length;
        if (state.board.length && missing > 0) {
            show('Add ' + missing + ' more board card' + (missing > 1 ? 's' : ''), 'The board starts with three cards. You can also clear it.', 0, 0);
            return;
        }
        result.classList.add('is-stale');
        slow = setTimeout(function () { show('Working it out…', '', 0, 0); }, 300);
        stuck = setTimeout(fail, 15000);
        try {
            if (!worker) {
                worker = new Worker(WORKER);
                worker.onerror = fail;
                worker.onmessage = function (e) {
                    if (e.data.id !== latest) return;
                    if (e.data.error) return fail();
                    clearTimeout(slow);
                    clearTimeout(stuck);
                    showOdds(e.data);
                };
            }
            worker.postMessage({ id: id, hand: state.hand, board: state.board, range: select.value });
        } catch (e) {
            fail();
        }
    }

    // ---- Picking a card ----

    const picker = document.createElement('dialog');
    picker.className = 'poker-picker';
    picker.setAttribute('aria-labelledby', 'pokerPick');
    picker.innerHTML = '<h3 id="pokerPick" aria-live="polite"></h3>' + SUITS.map(function (s) {
        return '<div class="poker-suit" role="group" aria-label="' + SUIT_NAMES[s] + '">' + RANKS.map(function (r) {
            const card = r + s;
            return '<button type="button" class="poker-pick' + (isRed(card) ? ' is-red' : '') + '" data-card="' + card + '" tabindex="-1">' +
                '<span aria-hidden="true">' + faceOf(card) + '</span></button>';
        }).join('') + '</div>';
    }).join('') +
        '<div class="poker-actions"><button type="button" class="poker-button">Remove this card</button>' +
        '<button type="button" class="poker-button">Close</button></div>';
    document.body.appendChild(picker);

    const title = picker.querySelector('h3');
    const picks = Array.from(picker.querySelectorAll('.poker-pick'));
    const removeButton = picker.querySelectorAll('.poker-button')[0];
    const closeButton = picker.querySelectorAll('.poker-button')[1];
    let target = null;      // the slot being filled

    // One card at a time is reachable with Tab; the arrow keys move between them.
    function focusPick(button) {
        picks.forEach(function (p) { p.tabIndex = p === button ? 0 : -1; });
        button.focus();
    }

    function aim(kind, slot) {
        const i = Math.min(slot, state[kind].length);       // the board fills from the left
        const current = state[kind][i];
        const used = state.hand.concat(state.board);
        target = { kind: kind, slot: i };
        title.textContent = 'Choose ' + (kind === 'hand' ? 'your ' + ORDINALS[i] + ' card' : 'the ' + ORDINALS[i] + ' board card');
        picks.forEach(function (p) {
            const card = p.dataset.card, taken = used.includes(card) && card !== current;
            p.setAttribute('aria-disabled', String(taken));
            p.setAttribute('aria-label', nameOf(card) + (taken ? ', already used' : ''));
            if (card === current) p.setAttribute('aria-current', 'true'); else p.removeAttribute('aria-current');
        });
        removeButton.hidden = !(kind === 'board' && current);
        focusPick(picks.find(function (p) { return p.dataset.card === current; }) ||
            picks.find(function (p) { return p.getAttribute('aria-disabled') === 'false'; }));
    }

    function closePicker() {
        const at = target;
        picker.close();
        cards.find(function (b) { return b.dataset.kind === at.kind && Number(b.dataset.slot) === at.slot; }).focus();
    }

    box.addEventListener('click', function (e) {
        const button = e.target.closest('.poker-card');
        if (!button) return;
        picker.showModal();
        aim(button.dataset.kind, Number(button.dataset.slot));
    });

    picker.addEventListener('click', function (e) {
        if (e.target === picker) {      // the backdrop, or the picker's own edge
            const r = picker.getBoundingClientRect();
            if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closePicker();
            return;
        }
        const pick = e.target.closest('.poker-pick');
        if (!pick || pick.getAttribute('aria-disabled') === 'true') return;
        const changed = state[target.kind][target.slot] !== pick.dataset.card;
        state[target.kind][target.slot] = pick.dataset.card;
        if (changed) update();
        // The first three board cards come together, so go straight on to the next one.
        if (target.kind === 'board' && state.board.length < 3) aim('board', state.board.length);
        else closePicker();
    });

    picker.addEventListener('keydown', function (e) {
        const at = picks.indexOf(document.activeElement);
        const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -13, ArrowDown: 13 }[e.key];
        if (at < 0 || !step) return;
        e.preventDefault();
        if (picks[at + step]) focusPick(picks[at + step]);
    });

    picker.addEventListener('cancel', function (e) { e.preventDefault(); closePicker(); });
    closeButton.addEventListener('click', closePicker);
    removeButton.addEventListener('click', function () {
        state.board.splice(target.slot, 1);
        update();
        closePicker();
    });

    // ---- The rest of the controls ----

    select.addEventListener('change', update);
    buttons[0].addEventListener('click', function () {
        const deck = [];
        SUITS.forEach(function (s) { RANKS.forEach(function (r) { deck.push(r + s); }); });
        const dealt = [];
        while (dealt.length < 5) dealt.push(deck.splice(Math.floor(Math.random() * deck.length), 1)[0]);
        state.hand = dealt.slice(0, 2);
        state.board = dealt.slice(2);
        update();
    });
    buttons[1].addEventListener('click', function () {
        state.board = [];
        update();
        cards[2].focus();       // this button is now off, so don't leave focus on it
    });

    showExample();
})();
