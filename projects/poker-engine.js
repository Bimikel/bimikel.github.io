// Poker odds: a JavaScript port of the Python equity engine in my poker project.
// Same approach: cards are integers 0-51, seven cards are scored in a single pass,
// and the opponent's range is expanded into card pairs once, not once per deal.
// Runs in a page, a Web Worker or Node. Sets globalThis.PokerEngine.

(function () {
    const RANKS = '23456789TJQKA';
    const SUITS = 'cdhs';
    const ACE = 12;

    // 100,000 deals would put 95% of results within 0.3 points of the true odds;
    // 200,000 makes that about 0.2, so asking twice gives nearly the same answer.
    const DEFAULT_DEALS = 200000;

    // ---- Cards ----
    // rank * 4 + suit, where rank 0 is a deuce and 12 is an ace.

    function cardToInt(card) {
        const text = typeof card === 'string' ? card.trim() : '';
        const rank = RANKS.indexOf(text.charAt(0).toUpperCase());
        const suit = SUITS.indexOf(text.charAt(1).toLowerCase());
        if (text.length !== 2 || rank < 0 || suit < 0) {
            throw new Error('Cards need a rank and a suit, like As or Td.');
        }
        return rank * 4 + suit;
    }

    // ---- Scoring ----
    // A set of ranks is a 13-bit mask, so questions about it become table lookups.

    const STRAIGHT_HIGH = new Int8Array(1 << 13);   // top rank of the best straight, or -1
    const TOP_FIVE = new Int32Array(1 << 13);       // five highest ranks, 4 bits each
    const RANK_COUNT = new Uint8Array(1 << 13);

    for (let mask = 0; mask < 1 << 13; mask++) {
        // Ace, 2, 3, 4, 5 is a five-high straight, so it is only the fallback.
        const wheel = 1 << ACE | 0b1111;
        STRAIGHT_HIGH[mask] = (mask & wheel) === wheel ? 3 : -1;
        for (let high = 4; high <= ACE; high++) {
            const run = 0b11111 << (high - 4);
            if ((mask & run) === run) STRAIGHT_HIGH[mask] = high;
        }
        for (let rank = ACE; rank >= 0; rank--) {
            if (!(mask >> rank & 1)) continue;
            if (RANK_COUNT[mask] < 5) TOP_FIVE[mask] |= rank << (16 - 4 * RANK_COUNT[mask]);
            RANK_COUNT[mask]++;
        }
    }

    function highest(mask) { return 31 - Math.clz32(mask); }

    const suitMasks = new Int32Array(4);    // reused, so scoring allocates nothing

    // Score 5 to 7 integer cards. Higher is better and equal is a tie. The layout is the
    // Python engine's: category << 20 (1 high card ... 9 straight flush), then up to five
    // tie-break ranks of 4 bits each, most important first.
    function score(cards) {
        // Ranks seen at least once, twice, three times and four times.
        let ranks = 0, pairs = 0, trips = 0, quads = 0;
        suitMasks.fill(0);
        for (let i = 0; i < cards.length; i++) {
            const bit = 1 << (cards[i] >> 2);
            quads |= trips & bit;
            trips |= pairs & bit;
            pairs |= ranks & bit;
            ranks |= bit;
            suitMasks[cards[i] & 3] |= bit;
        }

        // Seven cards have room for only one flush.
        let flush = 0;
        for (let s = 0; s < 4; s++) if (RANK_COUNT[suitMasks[s]] >= 5) flush = suitMasks[s];

        if (flush && STRAIGHT_HIGH[flush] >= 0) return 9 << 20 | STRAIGHT_HIGH[flush] << 16;

        if (quads) {
            const four = highest(quads);
            return 8 << 20 | four << 16 | highest(ranks & ~(1 << four)) << 12;
        }

        const three = trips ? highest(trips) : -1;
        if (trips) {
            const rest = pairs & ~(1 << three);     // a second set of trips counts as the pair
            if (rest) return 7 << 20 | three << 16 | highest(rest) << 12;
        }

        if (flush) return 6 << 20 | TOP_FIVE[flush];
        if (STRAIGHT_HIGH[ranks] >= 0) return 5 << 20 | STRAIGHT_HIGH[ranks] << 16;

        // Below, shifting TOP_FIVE by 4 makes room for the matched rank, and the
        // mask drops the kickers that don't fit in a five-card hand.
        if (trips) return 4 << 20 | three << 16 | TOP_FIVE[ranks & ~(1 << three)] >> 4 & 0xff00;

        if (pairs) {
            const high = highest(pairs);
            const others = ranks & ~(1 << high);
            const secondPair = pairs & ~(1 << high);
            if (!secondPair) return 2 << 20 | high << 16 | TOP_FIVE[others] >> 4 & 0xfff0;
            const low = highest(secondPair);
            return 3 << 20 | high << 16 | low << 12 | highest(others & ~(1 << low)) << 8;
        }

        return 1 << 20 | TOP_FIVE[ranks];
    }

    // ---- Ranges ----

    // Turn '22+, A2s+, A5o+, KQ' into a list of [card, card] integer pairs, each once.
    // 'any' means all 1,326 starting hands.
    function parseRange(text) {
        if (typeof text !== 'string') throw new Error('The range should be text, like 22+, A2s+, KQ.');
        text = text.trim().toUpperCase();
        if (text === 'ANY') text = '22+,' + Array.from(RANKS.slice(1), function (r) {
            return r + '2S+,' + r + '2O+';
        }).join();

        // Collect hand types in a set first, so 'AK, AKs' doesn't count AKs twice.
        const types = new Set();
        for (const part of text.split(',')) {
            const hand = part.trim();
            if (!hand) continue;
            const match = /^([2-9TJQKA])([2-9TJQKA])(SU?|O)?(\+)?$/.exec(hand);
            if (!match) throw new Error('“' + hand.slice(0, 12) + '” is not a hand I can read. Try something like 22+, A2s+, KQ.');

            const a = RANKS.indexOf(match[1]), b = RANKS.indexOf(match[2]);
            const high = Math.max(a, b), low = Math.min(a, b);
            const suffix = match[3] ? match[3].charAt(0) : '';
            const plus = Boolean(match[4]);

            if (high === low) {
                if (suffix) throw new Error('A pair can’t be suited or offsuit, so write ' + match[1] + match[2] + '.');
                for (let r = high; r <= (plus ? ACE : high); r++) types.add(r + ' ' + r + ' ');
                continue;
            }
            if (plus && !suffix) {
                const name = RANKS[high] + RANKS[low];
                throw new Error('Write ' + name + '+ as ' + name + 's+, ' + name + 'o+.');
            }
            // Plus raises the low card and stops below the high one: A2s+ is A2s to AKs.
            for (let r = low; r <= (plus ? high - 1 : low); r++) {
                for (const kind of suffix || 'SO') types.add(high + ' ' + r + ' ' + kind);
            }
        }

        const combos = [];
        for (const type of types) {
            const [high, low, kind] = type.split(' ');
            for (let s1 = 0; s1 < 4; s1++) {
                for (let s2 = 0; s2 < 4; s2++) {
                    const wanted = kind === 'S' ? s1 === s2 : kind === 'O' ? s1 !== s2 : s1 < s2;
                    if (wanted) combos.push([high * 4 + s1, low * 4 + s2]);
                }
            }
        }
        return combos;
    }

    // ---- Odds ----

    // Chance that `hand` wins, ties or loses against one opponent holding a hand from
    // `range`. Cards are strings like 'As'. Bad input throws an Error with a plain sentence.
    function odds({ hand, board = [], range = 'any', deals = DEFAULT_DEALS, rng = Math.random }) {
        if (!Array.isArray(hand) || hand.length !== 2) throw new Error('Your hand needs exactly 2 cards.');
        if (!Array.isArray(board) || ![0, 3, 4, 5].includes(board.length)) {
            throw new Error('The board needs 0, 3, 4 or 5 cards.');
        }
        if (!Number.isSafeInteger(deals) || deals < 1) throw new Error('The number of deals must be a whole number above 0.');

        const hero = hand.map(cardToInt);
        const known = board.map(cardToInt);
        const dead = new Set(hero.concat(known));
        if (dead.size !== hero.length + known.length) throw new Error('The same card is used twice.');

        const combos = parseRange(range).filter(function (c) { return !dead.has(c[0]) && !dead.has(c[1]); });
        if (!combos.length) throw new Error('No hand in that range is possible with these cards.');

        const live = [];
        for (let c = 0; c < 52; c++) if (!dead.has(c)) live.push(c);

        // Seven cards each: two hole cards, then the same board.
        const ours = hero.concat(known);
        const theirs = [0, 0].concat(known);
        const next = ours.length;               // where the first undealt board card goes
        let win = 0, tie = 0, total = 0;

        function compare(ourScore, combo) {
            theirs[0] = combo[0];
            theirs[1] = combo[1];
            const theirScore = score(theirs);
            if (ourScore > theirScore) win++;
            else if (ourScore === theirScore) tie++;
            total++;
        }

        // From the flop on there are at most about a million outcomes, so try them all.
        // Going board by board means our own hand is scored once per board.
        function enumerate(slot, from) {
            if (slot === 7) {
                const ourScore = score(ours);
                for (const combo of combos) {
                    let clash = false;
                    for (let i = next; i < 7; i++) if (combo[0] === ours[i] || combo[1] === ours[i]) clash = true;
                    if (!clash) compare(ourScore, combo);
                }
                return;
            }
            for (let i = from; i < live.length; i++) {
                ours[slot] = theirs[slot] = live[i];
                enumerate(slot + 1, i + 1);
            }
        }

        // Before the flop there are billions, so sample: pick a hand for the opponent, then
        // shuffle just enough of the deck to fill the board, skipping the opponent's cards.
        function sample() {
            const combo = combos[Math.floor(rng() * combos.length)];
            for (let slot = next, i = 0; slot < 7; i++) {
                const j = i + Math.floor(rng() * (live.length - i));
                const card = live[j];
                live[j] = live[i];
                live[i] = card;
                if (card !== combo[0] && card !== combo[1]) ours[slot] = theirs[slot++] = card;
            }
            compare(score(ours), combo);
        }

        const exact = known.length > 0;
        if (exact) enumerate(next, 0);
        else for (let i = 0; i < deals; i++) sample();

        return { win: win / total, tie: tie / total, lose: (total - win - tie) / total, deals: total, exact: exact };
    }

    globalThis.PokerEngine = { cardToInt, score, parseRange, odds };
})();
