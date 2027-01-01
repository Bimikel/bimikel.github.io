// Shared behavior for every page: analytics, visit counter, dark mode, nav highlighting.
// Loaded in <head> so the theme is set before the page paints (no light-mode flash).

// ---- Visitor tracking (Google Analytics) ----
// Lives here so every page that loads script.js is counted.
// Skipped on localhost so your own testing doesn't inflate the numbers.
(function () {
    const GA_ID = 'G-DQSFRR6M8D';
    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) || location.protocol === 'file:') return;

    const tag = document.createElement('script');
    tag.async = true;
    tag.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
    document.head.appendChild(tag);

    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { dataLayer.push(arguments); };
    gtag('js', new Date());
    gtag('config', GA_ID);
})();

// ---- Visit counter (shown on the home page) ----
// Talks to the Cloudflare Worker in counter/. Paste its URL here after deploying,
// e.g. 'https://site-counter.yourname.workers.dev'. Empty = counter stays hidden.
const COUNTER_URL = 'https://site-counter.bimikel.workers.dev';

document.addEventListener('DOMContentLoaded', function () {
    const el = document.getElementById('visitCount');
    const box = document.getElementById('visitBox') || el;
    if (!el || !COUNTER_URL) return;

    // Count one "visit" per browser per 30 minutes, so refreshing or
    // clicking around the site doesn't inflate the number.
    const WINDOW_MS = 30 * 60 * 1000;
    let last = 0;
    try { last = Number(localStorage.getItem('visitCountedAt')) || 0; } catch (e) {}
    const isNewVisit = Date.now() - last > WINDOW_MS;

    // Testing on your own computer only reads the count, unless you're
    // also running the Worker locally (npx wrangler dev).
    const isLocal = function (host) { return /^(localhost|127\.0\.0\.1)$/.test(host); };
    const testingLocally = isLocal(location.hostname) && !isLocal(new URL(COUNTER_URL).hostname);
    const shouldCount = isNewVisit && !testingLocally;

    fetch(COUNTER_URL + (shouldCount ? '/hit' : '/count'), {
        method: shouldCount ? 'POST' : 'GET',
        signal: AbortSignal.timeout(4000),
    })
        .then(function (res) { return res.ok ? res.json() : Promise.reject(res.status); })
        .then(function (data) {
            if (shouldCount) {
                try { localStorage.setItem('visitCountedAt', String(Date.now())); } catch (e) {}
            }
            const n = data.views;
            el.textContent = '👀 ' + n.toLocaleString('en-US') + (n === 1 ? ' visit' : ' visits');
            box.hidden = false;
        })
        .catch(function () {
            // Blocked or offline: leave the counter hidden rather than show something broken.
        });
});

(function () {
    const root = document.documentElement;

    // Fade from one look to the other: day to night, or night to dusk. Browsers without
    // view transitions, and visitors who prefer less motion, get an instant change.
    let fading = null;
    function fadeTo(change) {
        if (!document.startViewTransition || document.hidden ||
            matchMedia('(prefers-reduced-motion: reduce)').matches) return change();
        root.classList.add('is-changing-light');
        const vt = fading = document.startViewTransition(change);
        vt.ready.catch(function () {});     // skipped, for example by a second quick press
        vt.finished.finally(function () {
            if (fading === vt) root.classList.remove('is-changing-light');
        });
    }

    // ---- Theme ----

    // localStorage can throw (private windows, blocked storage), so wrap it.
    function savedTheme() {
        try {
            const t = localStorage.getItem('theme');
            return t === 'light' || t === 'dark' ? t : null;
        } catch (e) {
            return null;
        }
    }

    // Follow the visitor's device setting, light or dark; a theme they picked here wins.
    const deviceDark = matchMedia('(prefers-color-scheme: dark)');
    const deviceTheme = function () { return deviceDark.matches ? 'dark' : 'light'; };
    root.setAttribute('data-theme', savedTheme() || deviceTheme());

    // Devices can switch at sunset, so follow along while the page is open.
    deviceDark.addEventListener('change', function () {
        if (!savedTheme()) showTheme(deviceTheme());
    });

    // ---- Sky ----
    // From 5 to 8pm on the visitor's clock the night sky is dusk. Rechecked every
    // minute, so it changes while the page is open.
    function setSky() {
        const hour = new Date().getHours();
        const sky = hour >= 17 && hour < 20 ? 'dusk' : 'night';
        const before = root.getAttribute('data-sky');
        if (sky === before) return;
        const change = function () { root.setAttribute('data-sky', sky); };
        if (before) fadeTo(change); else change();
    }
    setSky();
    setInterval(setSky, 60 * 1000);

    // Tell screen readers whether dark mode is on (the sun/moon icon is visual only).
    function syncToggleState() {
        const toggle = document.getElementById('themeToggle');
        if (toggle) toggle.setAttribute('aria-pressed', String(root.getAttribute('data-theme') === 'dark'));
    }

    function showTheme(theme) {
        fadeTo(function () {
            root.setAttribute('data-theme', theme);
            syncToggleState();
        });
    }

    function toggleTheme() {
        const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
        showTheme(next);
        try { localStorage.setItem('theme', next); } catch (e) {}
    }

    // Fetch the other mode's drawings once the page has settled, so the city is ready
    // to fade in the moment the button is pressed.
    const here = document.currentScript.src;
    window.addEventListener('load', function () {
        const day = root.getAttribute('data-theme') === 'dark' ? '-day' : '';
        ['skyline', 'skyline-more'].forEach(function (name) {
            new Image().src = new URL(name + day + '.svg', here).href;
        });
    });

    // ---- Navigation ----

    // Which top-level section a path belongs to. Checks path segments
    // (not just the start) so it also works when opened from a local folder.
    const SECTIONS = ['resume', 'projects', 'courses', 'favorites', 'blog', 'availability'];
    function sectionOf(path) {
        const parts = path.split('/');
        return SECTIONS.find(function (s) { return parts.includes(s); }) || 'home';
    }

    // ---- Moving between pages ----
    // style.css has the animation. This marks the page being left, tells the new page which
    // way to slide, and picks the word that glides between the home menu and the side menu.
    const pathOf = function (entry) { return entry && entry.url ? new URL(entry.url).pathname : null; };

    // Going between home and a section: name that section's word on the page being shown.
    // Both pages give their word the same name, so the browser moves one into the other.
    function markWord(here, there) {
        document.querySelectorAll('.is-gliding').forEach(function (el) { el.classList.remove('is-gliding'); });
        if (here === null || there === null) return;
        const from = sectionOf(here), to = sectionOf(there);
        if ((from === 'home') === (to === 'home')) return;
        const section = from === 'home' ? to : from;
        document.querySelectorAll('.menu-link, .navis a').forEach(function (link) {
            if (sectionOf(link.pathname) === section) (link.querySelector('.menu-name') || link).classList.add('is-gliding');
        });
    }

    window.addEventListener('pageswap', function (e) {
        if (!e.viewTransition) return;
        root.classList.add('is-leaving');
        if (e.activation) markWord(location.pathname, pathOf(e.activation.entry));
    });
    // Also runs when the Back button restores a page from memory, so old marks are cleared here.
    window.addEventListener('pagereveal', function (e) {
        root.classList.remove('is-leaving');
        markWord(null, null);
        const nav = window.navigation && navigation.activation;
        if (!e.viewTransition || !nav || !nav.from) return;
        markWord(location.pathname, pathOf(nav.from));
        e.viewTransition.finished.finally(function () { markWord(null, null); });
        if (!e.viewTransition.types) return;
        const goingBack = nav.navigationType === 'traverse'
            ? nav.entry.index < nav.from.index
            : sectionOf(location.pathname) === 'home';
        e.viewTransition.types.add(goingBack ? 'back' : 'forward');
        if (sectionOf(location.pathname) === 'home') e.viewTransition.types.add('home');
    });

    // "/resume/index.html", "/resume/" and "/resume" all mean the same page.
    function normalize(path) {
        return path.replace(/index\.html$/, '').replace(/\/$/, '');
    }

    document.addEventListener('DOMContentLoaded', function () {
        // Keep the footer year current, so it doesn't need editing every January.
        const footer = document.getElementById('copyright2');
        if (footer) footer.textContent = footer.textContent.replace(/\d{4}/, String(new Date().getFullYear()));

        const toggle = document.getElementById('themeToggle');
        if (toggle) toggle.addEventListener('click', toggleTheme);
        syncToggleState();

        const currentSection = sectionOf(location.pathname);
        const currentPage = normalize(location.pathname);

        document.querySelectorAll('.navis a').forEach(function (link) {
            // link.pathname is the fully resolved path, so "../resume" and "/resume" both work.
            const isCurrent = sectionOf(link.pathname) === currentSection;
            link.classList.toggle('active', isCurrent);
            if (isCurrent) link.setAttribute('aria-current', 'page');

            // Clicking the link for the page you're already on scrolls to the top
            // instead of reloading. (Blog stays a real link on a blog post page.)
            link.addEventListener('click', function (e) {
                if (normalize(link.pathname) === currentPage) {
                    e.preventDefault();
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                }
            });
        });
    });
})();

// ---- Home page menu ----
// The cursor and preview show only while the mouse is on a menu word, or while
// an option is selected with the keyboard (Tab or the up/down arrow keys).
document.addEventListener('DOMContentLoaded', function () {
    const menu = document.getElementById('menu');
    if (!menu) return;

    const links = Array.from(menu.querySelectorAll('.menu-link'));
    // Decorative, so it's added here rather than in the HTML.
    const cursor = document.createElement('li');
    cursor.className = 'menu-cursor';
    cursor.setAttribute('aria-hidden', 'true');
    menu.appendChild(cursor);
    let current = -1; // -1 = nothing selected

    function select(i) {
        const wasHidden = current === -1;
        current = i;
        links.forEach(function (link, n) {
            link.parentElement.classList.toggle('is-current', n === i);
        });
        menu.classList.toggle('has-current', i !== -1);
        if (i === -1) return;

        const name = links[i].querySelector('.menu-name');
        const y = name.getBoundingClientRect().top - menu.getBoundingClientRect().top + name.offsetHeight / 2;
        // Slide between options, but appear in place when coming from hidden.
        if (wasHidden) cursor.style.transition = 'none';
        cursor.style.transform = 'translateY(' + y + 'px)';
        if (wasHidden) {
            cursor.getBoundingClientRect(); // apply the position before turning sliding back on
            cursor.style.transition = '';
        }
    }

    // Fall back to the option selected with the keyboard, if there is one.
    function selectFocused() {
        select(links.findIndex(function (link) { return link.matches(':focus-visible'); }));
    }

    links.forEach(function (link, i) {
        const name = link.querySelector('.menu-name');
        name.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') select(i); });
        name.addEventListener('pointerleave', selectFocused);
        link.addEventListener('focus', selectFocused);
        link.addEventListener('blur', function () { select(-1); });
    });

    document.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        const inMenu = menu.contains(document.activeElement);
        // Leave the arrow keys alone when they're needed to scroll the page.
        const scrolls = document.documentElement.scrollHeight > window.innerHeight + 1;
        if (!inMenu && (scrolls || document.activeElement !== document.body)) return;
        e.preventDefault();
        // With nothing selected, down starts at the top and up starts at the bottom.
        let next = e.key === 'ArrowDown' ? current + 1 : (current === -1 ? links.length : current) - 1;
        next = (next + links.length) % links.length;
        links[next].focus({ focusVisible: true });
    });

    menu.classList.add('is-ready');
    window.addEventListener('resize', function () { select(current); });
});

// ---- Living city ----
// Cabs, a ferry and flickering windows over the skyline drawing. Purely decorative, so
// it's added here rather than in the HTML. style.css moves everything, and hides it for
// visitors who ask for reduced motion.
document.addEventListener('DOMContentLoaded', function () {
    const home = document.querySelector('.title-screen');
    const place = home || (document.querySelector('.site-footer') && document.body);
    if (!place) return;

    const cab = '<svg class="city-cab" viewBox="0 0 24 11">' +
        '<path fill="#ffc21f" d="M1 9V5.5l5-.8L9 1h8l3 3.7 3 .8V9z"/><path fill="#1b2350" d="M7.5 4.6 9.7 2h2.8v2.6zM13.5 2h3l2 2.6h-5z"/>' +
        '<path fill="#fff6d0" d="M10.5 0h4v1h-4zM0 5.5h2v2H0z"/><path fill="#ff4657" d="M22 5.5h2v2h-2z"/><circle cx="6" cy="9" r="2" fill="#05071d"/><circle cx="18" cy="9" r="2" fill="#05071d"/></svg>';
    const ferry = '<svg class="city-ferry" viewBox="0 0 134 44">' +
        '<path fill="#e8702a" d="M4 24h126l-7 12H11zM14 11h106v13H14z"/><path fill="#f4b183" d="M12 9h110v2.5H12zM2 22.5h130V25H2z"/><path fill="#e8702a" d="M36 2h16v7H36zM82 2h16v7H82z"/>' +
        '<path stroke="#fff0b8" stroke-width="5" stroke-dasharray="6 3" d="M18 17.5h99"/><path stroke="#ffc04a" stroke-width="1.5" opacity=".6" d="M14 38.5h106M26 42h80"/></svg>';
    // The top of the Empire State Building, in one pair of colors.
    const crown = function (tiers, spire) {
        return '<svg class="city-crown" viewBox="0 0 56 108"><path fill="' + tiers + '" d="M4 106V80h7V66h7V54h20v12h7v14h7v26z"/>' +
            '<path stroke="#070b2a" stroke-opacity=".35" stroke-width="1.6" d="M12 106V74M20 106V60M28 106V58M36 106V60M44 106V74"/>' +
            '<path fill="' + spire + '" d="M20 54l3-34h10l3 34z"/></svg>';
    };
    // Everything that fades in and out, as x, y pairs in the drawing's own units.
    const fades = {
        // lit windows that go dark for a while, and dark ones that light up
        'goes-dark': [
            1537.5, 574,  1579.5, 592,  1551.5, 518,  1579.5, 482,  1551.5, 554,  1565.5, 482,  1593.5, 592,  1551.5, 482,
            1579.5, 610,  1737.5, 546,  1765.5, 456,  1779.5, 624,  1765.5, 546,  1737.5, 624,  1751.5, 420,  1751.5, 546,
            1751.5, 570,  1751.5, 438,  1793.5, 570,  1751.5, 510,  1765.5, 624,  1779.5, 474,  1765.5, 420,  1765.5, 528,
            1779.5, 420,  1779.5, 570,  1779.5, 510,  1765.5, 570,  1839.5, 564,  1867.5, 600,  1895.5, 474,  1853.5, 600,
            1867.5, 546,  1853.5, 440,  1867.5, 492,  1853.5, 510,  1839.5, 528,  1337.5, 576,  1351.5, 576,  1365.5, 522,
            1323.5, 504,  1323.5, 576,  1500.5, 608,  1486.5, 590,  2307.5, 608,  2307.5, 572,  2307.5, 554,  2353.5, 514,
            2353.5, 550,  2353.5, 604,  2353.5, 568,  2113.5, 504,  1986.5, 614,  2099.5, 594,  2099.5, 522,  1972.5, 542,
            2052.5, 476,  1958.5, 614,  2024.5, 476,  2038.5, 422,  1930.5, 578,  2024.5, 422,
            1972.5, 560,  2038.5, 458,  757.5, 602,  682.5, 665,  696.5, 539,  682.5, 629,  654.5, 683,  626.5, 647,
            876, 753,  626.5, 629,  947.5, 658,  448.5, 553,  876, 591,  682.5, 755,  904, 555,  545.5, 556,  434.5, 733,
            820.5, 599,  448.5, 697,  601.5, 592,
        ],
        'lights-up': [
            1551.5, 536,  1579.5, 554,  1551.5, 500,  1565.5, 518,  1551.5, 574,  1593.5, 610,  1765.5, 510,  1779.5, 528,  1793.5, 606,  1737.5, 588,  1765.5, 438,  1751.5, 528,
            1765.5, 606,  1779.5, 456,  1867.5, 564,  1881.5, 492,  1881.5, 600,  1867.5, 510,  1853.5, 582,  1881.5, 528,  1365.5, 558,  1351.5, 612,  1351.5, 540,  1351.5, 522,
            2038.5, 476,  2052.5, 458,  2038.5, 494,  2038.5, 584,  2155.5, 612,  2052.5, 620,  2052.5, 422,  1944.5, 560,  1944.5, 578,  1972.5, 524,  2052.5, 602,  476.5, 661,
            545.5, 628,  743.5, 584,  890, 645,  696.5, 701,  696.5, 737,  559.5, 610,  601.5, 754,  834.5, 743,  654.5, 647,  682.5, 611,  654.5, 719,  654.5, 575,
            545.5, 682,
        ],
        // the same for the bigger windows of the brownstones
        'house goes-dark': [
            1304, 723,  1304, 767,  1404, 776,  1404, 710,  1456, 754,  1440, 754,  1540, 760,  1540, 716,  1698, 748,
        ],
        'house lights-up': [
            1288, 745,  1388, 754,  1388, 710,  1456, 732,  1440, 776,  1540, 738,  1682, 770,  1666, 726,
        ],
        // reflections on the water
        shimmer: [
            1420, 806,  1500, 828,  1560, 812,  1625, 846,  1690, 818,  1735, 836,  1775, 808,  1830, 852,  1880, 822,
            1950, 842,  2010, 810,  2075, 830,  2150, 850,  2215, 814,  2290, 838,  2345, 818,  1000, 812,  820, 834,  640, 816,
        ],
    };
    // Different lengths and starting points, so no two things fade together.
    const fade = function (kind, x, y, n) { return fadeAt(kind, x / 24 + '%', y / 9 + '%', n); };
    const fadeAt = function (kind, left, top, n) {
        return '<i class="city-fade ' + kind + '" style="left:' + left + ';top:' + top + ';animation-duration:' +
            (22 + (n * 7) % 19) + 's;animation-delay:-' + (n * 11) % 41 + 's"></i>';
    };
    let fadeHtml = '';
    Object.keys(fades).forEach(function (kind) {
        for (let n = 0; n < fades[kind].length; n += 2) fadeHtml += fade(kind, fades[kind][n], fades[kind][n + 1], n / 2);
    });
    // A slow glow around the landmarks: One World Trade, Chrysler, Empire State, bridge, torch.
    const glows = ['trade', 'chrysler', 'empire', 'bridge', 'torch'].map(function (name) {
        return '<i class="city-glow ' + name + '"></i>';
    }).join('');

    const life = document.createElement('div');
    life.className = 'city-life';
    life.setAttribute('aria-hidden', 'true');
    life.innerHTML = '<div class="city-frame">' +
        fadeHtml + glows +
        crown('#9fd0ff', '#4f8dff') + crown('#b9f0c6', '#35b56a') + crown('#dcc2ff', '#9a5cf0') +
        '<div class="city-road">' + cab + cab + cab + '</div>' + ferry + '</div>';
    place.appendChild(life);

    // The windows under the photo. Their number depends on the window size, so they're
    // rebuilt when it changes. About half of them fade, picked by a fixed scatter.
    const tower = document.querySelector('.tower-windows');
    if (!tower) return;
    let size = '';
    function fillTower() {
        const cols = Math.ceil(tower.clientWidth / 17), rows = Math.ceil(tower.clientHeight / 17);
        if (size === cols + 'x' + rows) return;
        size = cols + 'x' + rows;
        const kinds = ['goes-dark', 'turns-warm', 'goes-dark', 'goes-dark', 'turns-violet', 'goes-dark', 'turns-warm'];
        let html = '';
        for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
                const n = (c * 37 + r * 71 + c * r * 13) % 101;
                if (n < 50) html += fadeAt('floor ' + kinds[n % 7], c * 17 + 'px', r * 17 + 'px', n);
            }
        }
        tower.innerHTML = html;
    }
    fillTower();
    let timer;
    window.addEventListener('resize', function () { clearTimeout(timer); timer = setTimeout(fillTower, 200); });
});
