// Runs the poker engine off the main thread, so the page never stutters while it counts.
// In:  { id, hand: ['As', 'Kh'], board: [0, 3, 4 or 5 cards], range: 'any' or '22+, A2s+' }
// Out: { id, win, tie, lose, deals, exact, ms }, or { id, error } if the input is bad.

importScripts('poker-engine.js');

onmessage = function (event) {
    const request = event.data || {};
    const start = performance.now();
    try {
        const result = PokerEngine.odds({ hand: request.hand, board: request.board, range: request.range });
        postMessage({ id: request.id, ...result, ms: performance.now() - start });
    } catch (error) {
        postMessage({ id: request.id, error: error.message });
    }
};
